//! GIF decoding into frames composed at a page time.

use super::u16_at;
use crate::RgbaImage;

/// The largest number of frames one GIF file may hold.
const MAX_FRAMES: usize = 1024;

/// The largest logical screen, in pixels, that a GIF may claim.
const MAX_SCREEN_PIXELS: u64 = 16_777_216;

/// The largest total of decoded frame pixels, in pixels, of one GIF.
const MAX_FRAME_PIXELS: u64 = 67_108_864;

/// One frame of a GIF animation, with its pixels in display row order.
struct Frame {
    left: usize,
    top: usize,
    width: usize,
    height: usize,
    delay_ms: u64,
    disposal: u8,
    transparent: Option<u8>,
    palette: Vec<u8>,
    indices: Vec<u8>,
}

/// The graphic control of the next image block.
struct GifControl {
    disposal: u8,
    transparent: Option<u8>,
    delay_ms: u64,
}

/// A decoded GIF file: the logical screen and the frames that paint on it.
pub struct GifAnimation {
    width: u32,
    height: u32,
    frames: Vec<Frame>,
    loop_count: Option<u32>,
}

impl GifAnimation {
    /// Returns the logical screen width in pixels.
    #[must_use]
    pub fn width(&self) -> u32 {
        self.width
    }

    /// Returns the logical screen height in pixels.
    #[must_use]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Paints the frame shown at `milliseconds` of page time.
    ///
    /// The logical screen starts transparent. Each frame paints over the
    /// canvas left by the previous frame, then clears its rectangle or restores
    /// the canvas before it, as its disposal method says. A non-looping
    /// animation holds its last frame after the end. A malformed frame returns
    /// `None`.
    #[must_use]
    pub fn frame_at(&self, milliseconds: u64) -> Option<RgbaImage> {
        if self.frames.is_empty() {
            return None;
        }
        let screen_width = usize::try_from(self.width).ok()?;
        let screen_height = usize::try_from(self.height).ok()?;
        let length = usize::try_from(
            u64::from(self.width)
                .checked_mul(u64::from(self.height))?
                .checked_mul(4)?,
        )
        .ok()?;
        let total: u64 = self.frames.iter().map(|frame| frame.delay_ms).sum();
        let time = self.effective_time(milliseconds, total);
        let mut target = self.frames.len() - 1;
        let mut cursor = 0_u64;
        for (index, frame) in self.frames.iter().enumerate() {
            if time < cursor.saturating_add(frame.delay_ms) {
                target = index;
                break;
            }
            cursor = cursor.saturating_add(frame.delay_ms);
        }
        let mut canvas = vec![0_u8; length];
        let mut saved: Option<Vec<u8>> = None;
        for (index, frame) in self.frames.iter().enumerate() {
            if frame.disposal == 3 {
                saved = Some(canvas.clone());
            }
            draw_frame(&mut canvas, screen_width, screen_height, frame)?;
            if index == target {
                return RgbaImage::from_pixels(self.width, self.height, canvas);
            }
            match frame.disposal {
                2 => clear_frame(&mut canvas, screen_width, screen_height, frame),
                3 => {
                    if let Some(previous) = saved.take() {
                        canvas = previous;
                    }
                }
                _ => {}
            }
        }
        RgbaImage::from_pixels(self.width, self.height, canvas)
    }

    /// Returns the time inside one play that selects the frame of a page time.
    fn effective_time(&self, milliseconds: u64, total: u64) -> u64 {
        if total == 0 {
            return 0;
        }
        match self.loop_count {
            Some(0) => milliseconds % total,
            Some(count) => {
                let plays = total.saturating_mul(u64::from(count).saturating_add(1));
                if milliseconds >= plays {
                    plays.saturating_sub(1)
                } else {
                    milliseconds % total
                }
            }
            None => milliseconds.min(total.saturating_sub(1)),
        }
    }
}

/// Decodes the first frame of one GIF file into an RGBA canvas.
pub(super) fn decode_gif(data: &[u8]) -> Option<RgbaImage> {
    decode_gif_animation(data)?.frame_at(0)
}

/// Decodes one GIF file into its logical screen and its frames.
///
/// The graphic control extension applies to the next image block only; a frame
/// without one has no transparent index and no disposal override. A delay of 0
/// or 1 centiseconds is 100 ms, which is the HTML rendering rule. A malformed
/// or oversized file returns `None`.
#[must_use]
pub fn decode_gif_animation(data: &[u8]) -> Option<GifAnimation> {
    if data.len() < 13 {
        return None;
    }
    let screen_width = usize::from(u16_at(data, 6)?);
    let screen_height = usize::from(u16_at(data, 8)?);
    if screen_width == 0 || screen_height == 0 {
        return None;
    }
    let screen_pixels = u64::try_from(screen_width)
        .ok()?
        .checked_mul(u64::try_from(screen_height).ok()?)?;
    if screen_pixels > MAX_SCREEN_PIXELS {
        return None;
    }
    let packed = *data.get(10)?;
    let mut offset = 13;
    let mut global = Vec::new();
    if packed & 0x80 != 0 {
        let entries = 1usize << (usize::from(packed & 0x07) + 1);
        global = read_palette(data, &mut offset, entries)?;
    }
    let mut pending: Option<GifControl> = None;
    let mut loop_count = None;
    let mut frames = Vec::new();
    let mut frame_pixels = 0_u64;
    loop {
        let block = *data.get(offset)?;
        offset += 1;
        match block {
            0x3B => break,
            0x21 => {
                let label = *data.get(offset)?;
                offset += 1;
                match label {
                    0xF9 => pending = Some(read_control(data, &mut offset)?),
                    0xFF => {
                        if let Some(count) = read_application(data, &mut offset)? {
                            loop_count = Some(count);
                        }
                    }
                    _ => skip_sub_blocks(data, &mut offset)?,
                }
            }
            0x2C => {
                if frames.len() >= MAX_FRAMES {
                    return None;
                }
                let frame = read_frame(data, &mut offset, &global, pending.take())?;
                let pixels = (frame.width as u64).checked_mul(frame.height as u64)?;
                frame_pixels = frame_pixels.checked_add(pixels)?;
                if frame_pixels > MAX_FRAME_PIXELS {
                    return None;
                }
                frames.push(frame);
            }
            _ => return None,
        }
    }
    if frames.is_empty() {
        return None;
    }
    Some(GifAnimation {
        width: u32::try_from(screen_width).ok()?,
        height: u32::try_from(screen_height).ok()?,
        frames,
        loop_count,
    })
}

/// Reads one graphic control extension and moves `offset` past it.
fn read_control(data: &[u8], offset: &mut usize) -> Option<GifControl> {
    let size = usize::from(*data.get(*offset)?);
    if size < 4 {
        return None;
    }
    let flags = *data.get(*offset + 1)?;
    let delay_cs = u16_at(data, *offset + 2)?;
    let transparent = if flags & 0x01 != 0 {
        Some(*data.get(*offset + 4)?)
    } else {
        None
    };
    let disposal = (flags >> 2) & 0x07;
    *offset += 1 + size;
    skip_sub_blocks(data, offset)?;
    let delay_ms = if delay_cs <= 1 {
        100
    } else {
        u64::from(delay_cs) * 10
    };
    Some(GifControl {
        disposal,
        transparent,
        delay_ms,
    })
}

/// Reads one application extension and returns its loop count, when it has one.
fn read_application(data: &[u8], offset: &mut usize) -> Option<Option<u32>> {
    let mut identifier: Option<&[u8]> = None;
    let mut loop_count = None;
    loop {
        let size = usize::from(*data.get(*offset)?);
        *offset += 1;
        if size == 0 {
            break;
        }
        let chunk = data.get(*offset..*offset + size)?;
        *offset += size;
        if identifier.is_none() {
            identifier = Some(chunk);
            continue;
        }
        if identifier == Some(b"NETSCAPE2.0".as_slice()) && chunk.len() >= 3 && chunk[0] == 0x01 {
            loop_count = Some(u32::from(u16::from_le_bytes([chunk[1], chunk[2]])));
        }
    }
    Some(loop_count)
}

/// Reads one image block and moves `offset` past it.
fn read_frame(
    data: &[u8],
    offset: &mut usize,
    global: &[u8],
    control: Option<GifControl>,
) -> Option<Frame> {
    let left = usize::from(u16_at(data, *offset)?);
    let top = usize::from(u16_at(data, *offset + 2)?);
    let width = usize::from(u16_at(data, *offset + 4)?);
    let height = usize::from(u16_at(data, *offset + 6)?);
    let flags = *data.get(*offset + 8)?;
    *offset += 9;
    let mut palette = global.to_vec();
    if flags & 0x80 != 0 {
        let entries = 1usize << (usize::from(flags & 0x07) + 1);
        palette = read_palette(data, offset, entries)?;
    }
    let interlaced = flags & 0x40 != 0;
    let min_code = usize::from(*data.get(*offset)?);
    *offset += 1;
    let mut lzw = Vec::new();
    loop {
        let size = usize::from(*data.get(*offset)?);
        *offset += 1;
        if size == 0 {
            break;
        }
        let chunk = data.get(*offset..*offset + size)?;
        lzw.extend_from_slice(chunk);
        *offset += size;
    }
    if width == 0 || height == 0 || !(2..=11).contains(&min_code) {
        return None;
    }
    let pixels = width.checked_mul(height)?;
    if pixels as u64 > MAX_SCREEN_PIXELS {
        return None;
    }
    let indices = gif_lzw(&lzw, min_code, pixels)?;
    if indices.len() < pixels {
        return None;
    }
    let rows = gif_rows(height, interlaced);
    let mut ordered = vec![0_u8; pixels];
    for (row, source_row) in rows.iter().enumerate() {
        let source = source_row.checked_mul(width)?;
        let target = row.checked_mul(width)?;
        let line = indices.get(source..source + width)?;
        ordered
            .get_mut(target..target + width)?
            .copy_from_slice(line);
    }
    let (disposal, transparent, delay_ms) = match control {
        Some(control) => (control.disposal, control.transparent, control.delay_ms),
        None => (0, None, 100),
    };
    Some(Frame {
        left,
        top,
        width,
        height,
        delay_ms,
        disposal,
        transparent,
        palette,
        indices: ordered,
    })
}

/// Paints one frame onto the composed canvas.
fn draw_frame(
    canvas: &mut [u8],
    screen_width: usize,
    screen_height: usize,
    frame: &Frame,
) -> Option<()> {
    for row in 0..frame.height {
        let y = frame.top + row;
        if y >= screen_height {
            continue;
        }
        for column in 0..frame.width {
            let x = frame.left + column;
            if x >= screen_width {
                continue;
            }
            let index = usize::from(*frame.indices.get(row * frame.width + column)?);
            if frame.transparent == Some(index as u8) {
                continue;
            }
            let entry = frame.palette.get(index * 4..index * 4 + 4)?;
            let target = (y * screen_width + x) * 4;
            canvas.get_mut(target..target + 4)?.copy_from_slice(entry);
        }
    }
    Some(())
}

/// Clears the rectangle of one frame to the transparent background.
fn clear_frame(canvas: &mut [u8], screen_width: usize, screen_height: usize, frame: &Frame) {
    let clear = [0_u8, 0, 0, 0];
    for row in 0..frame.height {
        let y = frame.top + row;
        if y >= screen_height {
            continue;
        }
        for column in 0..frame.width {
            let x = frame.left + column;
            if x >= screen_width {
                continue;
            }
            let target = (y * screen_width + x) * 4;
            if let Some(pixel) = canvas.get_mut(target..target + 4) {
                pixel.copy_from_slice(&clear);
            }
        }
    }
}

/// Reads one RGB palette as RGBA entries and moves `offset` past it.
fn read_palette(data: &[u8], offset: &mut usize, entries: usize) -> Option<Vec<u8>> {
    let bytes = data.get(*offset..*offset + entries * 3)?;
    *offset += entries * 3;
    let mut palette = Vec::with_capacity(entries * 4);
    for entry in bytes.chunks_exact(3) {
        palette.extend_from_slice(&[entry[0], entry[1], entry[2], 255]);
    }
    Some(palette)
}

/// Moves `offset` past a chain of GIF sub-blocks.
fn skip_sub_blocks(data: &[u8], offset: &mut usize) -> Option<()> {
    loop {
        let size = usize::from(*data.get(*offset)?);
        *offset += 1;
        if size == 0 {
            return Some(());
        }
        *offset += size;
        if *offset > data.len() {
            return None;
        }
    }
}

/// Returns the source rows of a frame in the order they are stored.
fn gif_rows(height: usize, interlaced: bool) -> Vec<usize> {
    if !interlaced {
        return (0..height).collect();
    }
    let mut rows = Vec::with_capacity(height);
    for (start, step) in [(0, 8), (4, 8), (2, 4), (1, 2)] {
        let mut row = start;
        while row < height {
            rows.push(row);
            row += step;
        }
    }
    rows
}

/// Decodes the LZW stream of one GIF frame into color indices.
fn gif_lzw(data: &[u8], min_code: usize, pixels: usize) -> Option<Vec<u8>> {
    let clear = 1usize << min_code;
    let end = clear + 1;
    let mut table: Vec<Vec<u8>> = Vec::with_capacity(4096);
    let reset = |table: &mut Vec<Vec<u8>>| {
        table.clear();
        for index in 0..clear {
            table.push(vec![index as u8]);
        }
        table.push(Vec::new());
        table.push(Vec::new());
    };
    reset(&mut table);
    let mut code_size = min_code + 1;
    let mut next = clear + 2;
    let mut previous: Option<Vec<u8>> = None;
    let mut out = Vec::with_capacity(pixels);
    let mut bits = 0_usize;
    let mut buffer = 0_u32;
    let mut position = 0_usize;
    while out.len() < pixels {
        while bits < code_size {
            let byte = *data.get(position)?;
            position += 1;
            buffer |= u32::from(byte) << bits;
            bits += 8;
        }
        let code = (buffer & ((1_u32 << code_size) - 1)) as usize;
        buffer >>= code_size;
        bits -= code_size;
        if code == clear {
            reset(&mut table);
            code_size = min_code + 1;
            next = clear + 2;
            previous = None;
            continue;
        }
        if code == end {
            break;
        }
        let entry = if code < table.len() {
            table[code].clone()
        } else if code == next {
            let mut entry = previous.clone()?;
            entry.push(*entry.first()?);
            entry
        } else {
            return None;
        };
        out.extend_from_slice(&entry);
        if let Some(previous) = previous.take() {
            if next < 4096 {
                let mut added = previous;
                added.push(*entry.first()?);
                table.push(added);
                next += 1;
                if next == usize::from(1_u16 << code_size) && code_size < 12 {
                    code_size += 1;
                }
            }
        }
        previous = Some(entry);
    }
    out.truncate(pixels);
    Some(out)
}
