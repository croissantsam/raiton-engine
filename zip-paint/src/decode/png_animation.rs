//! APNG (animated PNG) decoding into frames composed at a page time.
//!
//! The `png` crate parses the `acTL`, `fcTL` and `fdAT` chunks and returns
//! each frame as a raw subframe. This module reads the frame controls itself,
//! composes the subframes with the blend and dispose ops of the PNG Third
//! Edition, and selects the frame shown at a page time.

use crate::RgbaImage;
use png::{Decoder, Transformations};

use super::rgba_from_packed;

/// The largest number of frames one APNG file may hold.
const MAX_FRAMES: usize = 1024;

/// The largest canvas, in pixels, that an APNG file may claim.
const MAX_CANVAS_PIXELS: u64 = 16_777_216;

/// The largest total of decoded frame pixels, in pixels, of one APNG file.
const MAX_FRAME_PIXELS: u64 = 67_108_864;

/// The control of one animation frame, read from its `fcTL` chunk.
struct FrameControl {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    delay_ms: u64,
    dispose: u8,
    blend: u8,
}

/// A decoded APNG file: the canvas size, the source bytes and the controls.
pub struct ApngAnimation {
    width: u32,
    height: u32,
    data: Vec<u8>,
    frames: Vec<FrameControl>,
    /// Whether the default image is the first animation frame (`fcTL` before
    /// `IDAT`), instead of an image outside the animation.
    default_is_frame: bool,
    num_plays: u32,
}

impl ApngAnimation {
    /// Returns the canvas width in pixels.
    #[must_use]
    pub fn width(&self) -> u32 {
        self.width
    }

    /// Returns the canvas height in pixels.
    #[must_use]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Paints the frame shown at `milliseconds` of page time.
    ///
    /// The canvas starts transparent black. A frame replaces its rectangle
    /// (`blend_op = SOURCE`) or blends over it (`blend_op = OVER`); then its
    /// dispose op keeps the canvas, clears the rectangle or restores the
    /// canvas before the frame. A non-looping animation holds its last frame
    /// after the last play. A malformed file returns `None`.
    #[must_use]
    pub fn frame_at(&self, milliseconds: u64) -> Option<RgbaImage> {
        if self.frames.is_empty() {
            return None;
        }
        let target = self.frame_index(milliseconds)?;
        let canvas_width = usize::try_from(self.width).ok()?;
        let canvas_height = usize::try_from(self.height).ok()?;
        let length = canvas_width.checked_mul(canvas_height)?.checked_mul(4)?;
        let mut canvas = vec![0_u8; length];

        let mut decoder = Decoder::new(std::io::Cursor::new(self.data.as_slice()));
        decoder.set_transformations(Transformations::EXPAND | Transformations::STRIP_16);
        let mut reader = decoder.read_info().ok()?;
        reader.info().animation_control()?;
        let cicp = reader.info().coding_independent_code_points;
        let mut buffer = vec![0_u8; length];
        let mut saved: Option<Vec<u8>> = None;
        let mut skip_default = !self.default_is_frame;
        let mut index = 0_usize;
        loop {
            let output = reader.next_frame(&mut buffer).ok()?;
            if skip_default {
                skip_default = false;
                continue;
            }
            let control = self.frames.get(index)?;
            if output.width != control.width || output.height != control.height {
                return None;
            }
            let bytes = buffer.get(..output.buffer_size())?;
            let mut frame = rgba_from_packed(
                output.width,
                output.height,
                output.color_type,
                output.line_size,
                bytes,
            )?;
            if let Some(cicp) = cicp {
                apply_cicp(cicp, &mut frame);
            }
            if control.dispose == 2 {
                saved = Some(canvas.clone());
            }
            compose(&mut canvas, canvas_width, canvas_height, control, &frame)?;
            if index == target {
                return RgbaImage::from_pixels(self.width, self.height, canvas);
            }
            match control.dispose {
                1 => clear_rect(&mut canvas, canvas_width, canvas_height, control),
                2 => canvas = saved.take()?,
                _ => {}
            }
            index += 1;
        }
    }

    /// Returns the index of the frame shown at one page time.
    fn frame_index(&self, milliseconds: u64) -> Option<usize> {
        let last = self.frames.len().checked_sub(1)?;
        let total: u64 = self.frames.iter().map(|frame| frame.delay_ms).sum();
        let time = if total == 0 {
            0
        } else if self.num_plays == 0 {
            milliseconds % total
        } else {
            let plays = total.saturating_mul(u64::from(self.num_plays));
            if milliseconds >= plays {
                return Some(last);
            }
            milliseconds % total
        };
        let mut cursor = 0_u64;
        for (index, frame) in self.frames.iter().enumerate() {
            if time < cursor.saturating_add(frame.delay_ms) {
                return Some(index);
            }
            cursor = cursor.saturating_add(frame.delay_ms);
        }
        Some(last)
    }
}

/// Reports whether `data` holds a PNG file with an `acTL` chunk before `IDAT`.
pub(super) fn is_apng(data: &[u8]) -> bool {
    if !data.starts_with(b"\x89PNG\r\n\x1a\n") {
        return false;
    }
    let mut offset = 8_usize;
    while offset + 12 <= data.len() {
        let Some(length) = read_u32_be(data, offset) else {
            return false;
        };
        let Some(kind) = data.get(offset + 4..offset + 8) else {
            return false;
        };
        if kind == b"acTL" {
            return true;
        }
        if kind == b"IDAT" || kind == b"IEND" {
            return false;
        }
        let Some(next) = offset
            .checked_add(12)
            .and_then(|value| value.checked_add(length as usize))
        else {
            return false;
        };
        if next <= offset {
            return false;
        }
        offset = next;
    }
    false
}

/// Decodes the first displayed frame of one APNG file.
pub(super) fn decode_apng(data: &[u8]) -> Option<RgbaImage> {
    decode_apng_animation(data)?.frame_at(0)
}

/// Decodes one APNG file into its canvas size and frame controls.
///
/// The chunk stream must hold `acTL` before `IDAT`; a `fcTL` may come before
/// `acTL`, as one pinned case has it. A malformed, oversized or unsupported
/// file returns `None`, so the caller can fall back to the default PNG image.
#[must_use]
pub fn decode_apng_animation(data: &[u8]) -> Option<ApngAnimation> {
    if !data.starts_with(b"\x89PNG\r\n\x1a\n") {
        return None;
    }
    let mut offset = 8_usize;
    let mut width = 0_u32;
    let mut height = 0_u32;
    let mut seen_header = false;
    let mut controls = Vec::new();
    let mut animation: Option<(u32, u32)> = None;
    let mut default_is_frame = false;
    let mut saw_idat = false;
    let mut saw_end = false;
    while offset + 12 <= data.len() {
        let length = read_u32_be(data, offset)?;
        let kind = data.get(offset + 4..offset + 8)?;
        let body_start = offset.checked_add(8)?;
        let length_usize = usize::try_from(length).ok()?;
        let body_end = body_start.checked_add(length_usize)?;
        let body = data.get(body_start..body_end)?;
        let next = body_end.checked_add(4)?;
        if next > data.len() {
            return None;
        }
        match kind {
            b"IHDR" => {
                if seen_header || body.len() < 8 {
                    return None;
                }
                width = read_u32_be(body, 0)?;
                height = read_u32_be(body, 4)?;
                seen_header = true;
            }
            b"acTL" => {
                if animation.is_some() || saw_idat || body.len() < 8 {
                    return None;
                }
                let frames = read_u32_be(body, 0)?;
                let plays = read_u32_be(body, 4)?;
                animation = Some((frames, plays));
            }
            b"fcTL" => {
                if body.len() < 26 || controls.len() >= MAX_FRAMES {
                    return None;
                }
                let control = read_control(body)?;
                if !saw_idat && controls.is_empty() {
                    default_is_frame = true;
                }
                controls.push(control);
            }
            b"IDAT" => saw_idat = true,
            b"IEND" => {
                saw_end = true;
                break;
            }
            _ => {}
        }
        offset = next;
    }
    if !seen_header || !saw_end || width == 0 || height == 0 {
        return None;
    }
    let (declared_frames, num_plays) = animation?;
    if usize::try_from(declared_frames).ok()? != controls.len() || controls.is_empty() {
        return None;
    }
    let canvas_pixels = u64::from(width).checked_mul(u64::from(height))?;
    if canvas_pixels > MAX_CANVAS_PIXELS {
        return None;
    }
    let mut frame_pixels = 0_u64;
    for control in &controls {
        if control.width == 0 || control.height == 0 {
            return None;
        }
        let right = u64::from(control.x).checked_add(u64::from(control.width))?;
        let bottom = u64::from(control.y).checked_add(u64::from(control.height))?;
        if right > u64::from(width) || bottom > u64::from(height) {
            return None;
        }
        let pixels = u64::from(control.width).checked_mul(u64::from(control.height))?;
        frame_pixels = frame_pixels.checked_add(pixels)?;
        if frame_pixels > MAX_FRAME_PIXELS {
            return None;
        }
    }
    Some(ApngAnimation {
        width,
        height,
        data: data.to_vec(),
        frames: controls,
        default_is_frame,
        num_plays,
    })
}

/// Reads one `fcTL` chunk body into a frame control.
fn read_control(body: &[u8]) -> Option<FrameControl> {
    let width = read_u32_be(body, 4)?;
    let height = read_u32_be(body, 8)?;
    let x = read_u32_be(body, 12)?;
    let y = read_u32_be(body, 16)?;
    let delay_num = u16::from_be_bytes([*body.get(20)?, *body.get(21)?]);
    let delay_den = u16::from_be_bytes([*body.get(22)?, *body.get(23)?]);
    let dispose = *body.get(24)?;
    let blend = *body.get(25)?;
    if dispose > 2 || blend > 1 {
        return None;
    }
    let denominator = if delay_den == 0 { 100 } else { delay_den };
    let delay_ms = u64::from(delay_num)
        .checked_mul(1000)?
        .checked_div(u64::from(denominator))?;
    Some(FrameControl {
        x,
        y,
        width,
        height,
        delay_ms,
        dispose,
        blend,
    })
}

/// Reports whether a cICP record declares Display P3 with the sRGB transfer
/// function and full-range RGB samples.
///
/// That is the one colour space a pinned case converts from: the frame is
/// Display P3, the canvas is sRGB.
/// Applies the `cICP` colour space of a PNG to decoded pixels in place.
///
/// Only Display P3 with the sRGB transfer function is converted, to sRGB.
pub(super) fn apply_cicp(cicp: png::CodingIndependentCodePoints, pixels: &mut [u8]) {
    if is_display_p3(cicp) {
        p3_to_srgb(pixels);
    }
}

fn is_display_p3(cicp: png::CodingIndependentCodePoints) -> bool {
    cicp.color_primaries == 12
        && cicp.transfer_function == 13
        && cicp.matrix_coefficients == 0
        && cicp.is_video_full_range_image
}

/// Converts Display P3 pixels to sRGB in place.
///
/// The samples are linearized with the sRGB transfer function, multiplied by
/// the Display P3 to sRGB linear matrix, encoded again and rounded to 8 bits.
/// Channels outside the sRGB gamut clip to 0 or 255. The alpha byte is
/// unchanged.
fn p3_to_srgb(pixels: &mut [u8]) {
    // Linear Display P3 to linear sRGB, from the chromaticities of the two
    // spaces (D65 white point).
    const MATRIX: [[f64; 3]; 3] = [
        [1.224_940, -0.224_940, 0.0],
        [-0.042_057, 1.042_057, 0.0],
        [-0.019_638, -0.078_636, 1.098_274],
    ];
    for pixel in pixels.chunks_exact_mut(4) {
        let linear = [
            srgb_linear(pixel[0]),
            srgb_linear(pixel[1]),
            srgb_linear(pixel[2]),
        ];
        for channel in 0..3 {
            let value = MATRIX[channel][0] * linear[0]
                + MATRIX[channel][1] * linear[1]
                + MATRIX[channel][2] * linear[2];
            pixel[channel] = srgb_encode(value);
        }
    }
}

/// Converts one 8-bit sRGB sample to linear light.
fn srgb_linear(value: u8) -> f64 {
    let value = f64::from(value) / 255.0;
    if value <= 0.040_45 {
        value / 12.92
    } else {
        ((value + 0.055) / 1.055).powf(2.4)
    }
}

/// Converts one linear-light sample to an 8-bit sRGB value, clamped.
fn srgb_encode(value: f64) -> u8 {
    let value = value.clamp(0.0, 1.0);
    let encoded = if value <= 0.003_130_8 {
        value * 12.92
    } else {
        1.055 * value.powf(1.0 / 2.4) - 0.055
    };
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    {
        (encoded * 255.0).round().clamp(0.0, 255.0) as u8
    }
}

/// Reads one big-endian `u32` at `offset`.
fn read_u32_be(data: &[u8], offset: usize) -> Option<u32> {
    let bytes = data.get(offset..offset + 4)?;
    Some(u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

/// Paints one decoded subframe onto the canvas.
fn compose(
    canvas: &mut [u8],
    canvas_width: usize,
    canvas_height: usize,
    control: &FrameControl,
    frame: &[u8],
) -> Option<()> {
    let frame_width = usize::try_from(control.width).ok()?;
    let frame_height = usize::try_from(control.height).ok()?;
    let left = usize::try_from(control.x).ok()?;
    let top = usize::try_from(control.y).ok()?;
    for row in 0..frame_height {
        let y = top.checked_add(row)?;
        if y >= canvas_height {
            continue;
        }
        for column in 0..frame_width {
            let x = left.checked_add(column)?;
            if x >= canvas_width {
                continue;
            }
            let source_at = row
                .checked_mul(frame_width)?
                .checked_add(column)?
                .checked_mul(4)?;
            let source = frame.get(source_at..source_at + 4)?;
            let target_at = y
                .checked_mul(canvas_width)?
                .checked_add(x)?
                .checked_mul(4)?;
            let target = canvas.get_mut(target_at..target_at + 4)?;
            if control.blend == 1 {
                blend_over(target, source);
            } else {
                target.copy_from_slice(source);
            }
        }
    }
    Some(())
}

/// Composites one straight-alpha source pixel over a destination pixel.
///
/// The PNG Third Edition alpha rule: the output alpha is
/// `alpha_s + alpha_d * (255 - alpha_s) / 255`, and the output color is the
/// alpha-weighted mix divided by the output alpha, rounded to the nearest
/// integer.
fn blend_over(destination: &mut [u8], source: &[u8]) {
    let source_alpha = u32::from(source[3]);
    if source_alpha == 255 {
        destination.copy_from_slice(source);
        return;
    }
    if source_alpha == 0 {
        return;
    }
    let destination_alpha = u32::from(destination[3]);
    let transparent = 255 - source_alpha;
    let weight = destination_alpha * transparent;
    let alpha_scale = source_alpha * 255 + weight;
    let output_alpha = (alpha_scale + 127) / 255;
    if output_alpha == 0 {
        destination.copy_from_slice(&[0, 0, 0, 0]);
        return;
    }
    let half = alpha_scale / 2;
    for channel in 0..3 {
        let foreground = u32::from(source[channel]) * source_alpha * 255;
        let background = u32::from(destination[channel]) * weight;
        let value = (foreground + background + half) / alpha_scale;
        destination[channel] = u8::try_from(value.min(255)).unwrap_or(255);
    }
    destination[3] = u8::try_from(output_alpha.min(255)).unwrap_or(255);
}

/// Clears the rectangle of one frame to transparent black.
fn clear_rect(
    canvas: &mut [u8],
    canvas_width: usize,
    canvas_height: usize,
    control: &FrameControl,
) {
    let Some(frame_width) = usize::try_from(control.width).ok() else {
        return;
    };
    let Some(frame_height) = usize::try_from(control.height).ok() else {
        return;
    };
    let Some(left) = usize::try_from(control.x).ok() else {
        return;
    };
    let Some(top) = usize::try_from(control.y).ok() else {
        return;
    };
    for row in 0..frame_height {
        let Some(y) = top.checked_add(row) else {
            return;
        };
        if y >= canvas_height {
            continue;
        }
        for column in 0..frame_width {
            let Some(x) = left.checked_add(column) else {
                return;
            };
            if x >= canvas_width {
                continue;
            }
            let Some(start) = y
                .checked_mul(canvas_width)
                .and_then(|value| value.checked_add(x))
                .and_then(|value| value.checked_mul(4))
            else {
                return;
            };
            if let Some(pixel) = canvas.get_mut(start..start + 4) {
                pixel.copy_from_slice(&[0, 0, 0, 0]);
            }
        }
    }
}
