//! AVIF decoding into a still image and a timed image sequence.
//!
//! The container (ISOBMFF/HEIF), the AV1 bitstream and the color conversion
//! come from the pure-Rust `heifer` crate, built for AVIF only. The decoder is
//! total: a malformed, oversized or unsupported file returns `None`, so a page
//! paints no image instead of failing.
//!
//! An `avis` file carries a timed image sequence (`moov` track of AV1
//! samples). Its frames are decoded on demand at the page time the host asks
//! for; each sample is a complete image, so there is no disposal to compose.
//! The caps are 4,096 frames, a 16,777,216 pixel image and one decoder thread.

use super::RgbaImage;

/// The largest number of frames one AVIF sequence may hold.
const MAX_FRAMES: usize = 4096;

/// The largest image, in pixels, that one AVIF file may claim.
const MAX_PIXELS: u64 = 16_777_216;

/// Returns the decoder options: one thread and the pixel bound.
fn options() -> heifer::Options {
    heifer::Options::new()
        .with_max_threads(1)
        .with_max_pixels(MAX_PIXELS)
}

/// Reports whether `data` starts with an AVIF `ftyp` box.
///
/// The major brand or one compatible brand is `avif` (still) or `avis`
/// (sequence).
#[must_use]
pub fn is_avif(data: &[u8]) -> bool {
    let header = data.get(..8);
    let Some(header) = header else {
        return false;
    };
    if &header[4..8] != b"ftyp" {
        return false;
    }
    let size = u32::from_be_bytes([header[0], header[1], header[2], header[3]]) as usize;
    let end = size.min(data.len());
    if end < 16 {
        return false;
    }
    let Some(body) = data.get(8..end) else {
        return false;
    };
    body.chunks(4)
        .skip(1)
        .any(|brand| brand == b"avif" || brand == b"avis")
}

/// A decoded AVIF image sequence: its size and the end time of each frame.
pub struct AvifAnimation {
    data: Vec<u8>,
    width: u32,
    height: u32,
    /// End time of each frame in milliseconds, from the start of the file.
    ends_ms: Vec<u64>,
    total_ms: u64,
    loops_forever: bool,
}

impl AvifAnimation {
    /// Returns the display width in pixels.
    #[must_use]
    pub fn width(&self) -> u32 {
        self.width
    }

    /// Returns the display height in pixels.
    #[must_use]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Decodes the frame shown at `milliseconds` of page time.
    ///
    /// A sequence that repeats forever wraps at its total duration; one that
    /// plays once holds its last frame after the end. A time before the first
    /// frame shows the first frame. A malformed sample returns `None`.
    #[must_use]
    pub fn frame_at(&self, milliseconds: u64) -> Option<RgbaImage> {
        if self.ends_ms.is_empty() || self.total_ms == 0 {
            return None;
        }
        let time = if self.loops_forever {
            milliseconds % self.total_ms
        } else {
            milliseconds.min(self.total_ms.saturating_sub(1))
        };
        let index = self
            .ends_ms
            .iter()
            .position(|&end| time < end)
            .unwrap_or(self.ends_ms.len() - 1);
        let frame =
            heifer::decode_sequence_frame_with_options(&self.data, index, &options()).ok()?;
        if frame.width != self.width || frame.height != self.height {
            return None;
        }
        RgbaImage::from_pixels(frame.width, frame.height, frame.to_rgba8())
    }
}

/// Decodes the first frame of one AVIF file into an RGBA canvas.
pub(super) fn decode_avif(data: &[u8]) -> Option<RgbaImage> {
    if let Some(animation) = decode_avif_animation(data) {
        return animation.frame_at(0);
    }
    decode_avif_still(data)
}

/// Decodes the primary image of one still AVIF file into an RGBA canvas.
fn decode_avif_still(data: &[u8]) -> Option<RgbaImage> {
    let image = heifer::decode_srgb_rgba8(data, &options()).ok()?;
    let pixels = u64::from(image.width).checked_mul(u64::from(image.height))?;
    if pixels == 0 || pixels > MAX_PIXELS {
        return None;
    }
    RgbaImage::from_pixels(image.width, image.height, image.data)
}

/// Reads the main image sequence of one AVIF file, when it has one.
///
/// Returns `None` for a file without a sequence, for a file over a cap, and
/// for a malformed file. Each frame duration is rounded to whole milliseconds
/// with a floor of 1 ms, so a zero-duration sample stays selectable.
#[must_use]
pub fn decode_avif_animation(data: &[u8]) -> Option<AvifAnimation> {
    if !is_avif(data) {
        return None;
    }
    let info = heifer::read_sequence(data).ok()??;
    let width = info.width;
    let height = info.height;
    if width == 0 || height == 0 {
        return None;
    }
    let pixels = u64::from(width).checked_mul(u64::from(height))?;
    if pixels > MAX_PIXELS {
        return None;
    }
    if info.frames.is_empty() || info.frames.len() > MAX_FRAMES {
        return None;
    }
    let mut total_ms = duration_ms(info.start_delay);
    let mut ends_ms = Vec::with_capacity(info.frames.len());
    for frame in &info.frames {
        let duration = duration_ms(frame.duration).max(1);
        total_ms = total_ms.checked_add(duration)?;
        ends_ms.push(total_ms);
    }
    if total_ms == 0 {
        return None;
    }
    Some(AvifAnimation {
        data: data.to_vec(),
        width,
        height,
        ends_ms,
        total_ms,
        loops_forever: info.repeats_forever,
    })
}

/// Converts a duration in seconds to whole milliseconds, bounded to `u64`.
fn duration_ms(seconds: f64) -> u64 {
    if !seconds.is_finite() || seconds <= 0.0 {
        return 0;
    }
    let milliseconds = seconds * 1000.0;
    if milliseconds >= u64::MAX as f64 {
        u64::MAX
    } else {
        milliseconds.round() as u64
    }
}
