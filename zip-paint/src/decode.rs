//! Decoding raster image files into RGBA canvases.
//!
//! PNG, JPEG and ICO files are read. The decoder is total: a malformed or
//! unsupported file returns `None`, so a page paints no image instead of
//! failing. The pixels stay 8-bit sRGB with straight alpha, the format of
//! [`RgbaImage`].

use crate::RgbaImage;

mod avif;
mod gif;
mod png_animation;
pub use avif::{AvifAnimation, decode_avif_animation};
use avif::{decode_avif, is_avif};
use gif::decode_gif;
pub use gif::{GifAnimation, decode_gif_animation};
pub use png_animation::{ApngAnimation, decode_apng_animation};
use png_animation::{decode_apng, is_apng};

/// Decodes one image file into an RGBA canvas.
///
/// The format is read from the bytes: PNG by its signature, JPEG by its
/// marker, and ICO by its directory header. An unsupported or malformed file
/// returns `None`.
#[must_use]
pub fn decode_image(data: &[u8]) -> Option<RgbaImage> {
    if data.starts_with(b"\x89PNG\r\n\x1a\n") {
        if is_apng(data) {
            decode_apng(data).or_else(|| decode_png(data))
        } else {
            decode_png(data)
        }
    } else if data.starts_with(&[0xff, 0xd8]) {
        decode_jpeg(data)
    } else if data.len() >= 6 && data[0] == 0 && data[1] == 0 && data[2] == 1 && data[3] == 0 {
        decode_ico(data)
    } else if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
        decode_gif(data)
    } else if is_avif(data) {
        decode_avif(data)
    } else {
        None
    }
}

/// Decodes one PNG file.
///
/// A complete file takes the normal path. An interlaced file whose image
/// data stops early still yields the pixels of the passes it received, so a
/// progressive image shows its partial content. A `cICP` chunk is applied to
/// the pixels afterwards.
fn decode_png(data: &[u8]) -> Option<RgbaImage> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(data));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let cicp = reader.info().coding_independent_code_points;
    let interlaced = reader.info().interlaced;
    let mut buffer = vec![0; reader.output_buffer_size()];
    let mut decoded = match reader.next_frame(&mut buffer) {
        Ok(info) => {
            let bytes = buffer.get(..info.buffer_size())?;
            rgba_from_packed(
                info.width,
                info.height,
                info.color_type,
                info.line_size,
                bytes,
            )
            .map(|pixels| (info.width, info.height, pixels))
        }
        Err(_) => None,
    };
    if decoded.is_none() && interlaced {
        decoded = decode_png_partial(data);
    }
    let (width, height, mut pixels) = decoded?;
    if let Some(cicp) = cicp {
        png_animation::apply_cicp(cicp, &mut pixels);
    }
    RgbaImage::from_pixels(width, height, pixels)
}

/// Decodes the passes that an interlaced PNG received before its image data
/// stops.
///
/// The rows the `png` reader returns before the error are the received passes
/// in Adam7 order, already expanded and stripped to 8-bit samples. Missing
/// pixels stay transparent black. Returns `None` when the file is not
/// interlaced, no row is received, or the image is too large.
fn decode_png_partial(data: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    /// Upper bound on the pixels of one partial image.
    const MAX_PIXELS: u64 = 67_108_864;
    let mut decoder = png::Decoder::new(std::io::Cursor::new(data));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let (width, height) = {
        let info = reader.info();
        if !info.interlaced {
            return None;
        }
        (info.width, info.height)
    };
    if width == 0 || height == 0 || u64::from(width).saturating_mul(u64::from(height)) > MAX_PIXELS
    {
        return None;
    }
    let (color_type, _) = reader.output_color_type();
    let mut pixels = vec![0_u8; usize::try_from(u64::from(width) * u64::from(height) * 4).ok()?];
    let plan = adam7_rows(width, height);
    let mut plan = plan.into_iter();
    let mut decoded_rows = 0_usize;
    while let Ok(Some(row)) = reader.next_interlaced_row() {
        let Some((y, x0, step, row_width)) = plan.next() else {
            break;
        };
        let Some(rgba) = rgba_from_packed(row_width, 1, color_type, row.data().len(), row.data())
        else {
            break;
        };
        for column in 0..row_width {
            let x = x0 + column * step;
            if x >= width || y >= height {
                continue;
            }
            let source = column as usize * 4;
            let target = (y as usize * width as usize + x as usize) * 4;
            pixels[target..target + 4].copy_from_slice(&rgba[source..source + 4]);
        }
        decoded_rows += 1;
    }
    if decoded_rows == 0 {
        return None;
    }
    Some((width, height, pixels))
}

/// Lists the pixels of each Adam7 row, in pass order: the destination row, the
/// first column, the column step and the pixel count of the row.
fn adam7_rows(width: u32, height: u32) -> Vec<(u32, u32, u32, u32)> {
    let w = f64::from(width);
    let h = f64::from(height);
    let passes: [(f64, f64, u32, u32, u32, u32); 7] = [
        (w / 8.0, h / 8.0, 0, 0, 8, 8),
        ((w - 4.0) / 8.0, h / 8.0, 4, 0, 8, 8),
        (w / 4.0, (h - 4.0) / 8.0, 0, 4, 4, 8),
        ((w - 2.0) / 4.0, h / 4.0, 2, 0, 4, 4),
        (w / 2.0, (h - 2.0) / 4.0, 0, 2, 2, 4),
        ((w - 1.0) / 2.0, h / 2.0, 1, 0, 2, 2),
        (w, (h - 1.0) / 2.0, 0, 1, 1, 2),
    ];
    let mut rows = Vec::new();
    for (across, down, x0, y0, step_x, step_y) in passes {
        let line_width = across.ceil() as u32;
        let lines = down.ceil() as u32;
        if line_width == 0 {
            continue;
        }
        for line in 0..lines {
            rows.push((y0 + line * step_y, x0, step_x, line_width));
        }
    }
    rows
}

/// Converts packed PNG output rows to straight-alpha RGBA pixels.
///
/// `line_size` is the byte length of one output row. The color type is the
/// one of the transformed output: after `EXPAND` and `STRIP_16` it is RGB,
/// RGBA, grayscale or grayscale with alpha, with 8-bit samples.
fn rgba_from_packed(
    width: u32,
    height: u32,
    color_type: png::ColorType,
    line_size: usize,
    bytes: &[u8],
) -> Option<Vec<u8>> {
    let width = width as usize;
    let height = height as usize;
    let channels = match color_type {
        png::ColorType::Rgba => 4,
        png::ColorType::Rgb => 3,
        png::ColorType::Grayscale => 1,
        png::ColorType::GrayscaleAlpha => 2,
        png::ColorType::Indexed => return None,
    };
    let row_bytes = width.checked_mul(channels)?;
    if line_size < row_bytes {
        return None;
    }
    let mut pixels = Vec::with_capacity(width.checked_mul(height)?.checked_mul(4)?);
    for row in 0..height {
        let start = row.checked_mul(line_size)?;
        let line = bytes.get(start..start.checked_add(row_bytes)?)?;
        match color_type {
            png::ColorType::Rgba => pixels.extend_from_slice(line),
            png::ColorType::Rgb => {
                for pixel in line.chunks_exact(3) {
                    pixels.extend_from_slice(pixel);
                    pixels.push(255);
                }
            }
            png::ColorType::Grayscale => {
                for value in line {
                    pixels.extend_from_slice(&[*value, *value, *value, 255]);
                }
            }
            png::ColorType::GrayscaleAlpha => {
                for pixel in line.chunks_exact(2) {
                    pixels.extend_from_slice(&[pixel[0], pixel[0], pixel[0], pixel[1]]);
                }
            }
            png::ColorType::Indexed => return None,
        }
    }
    Some(pixels)
}

/// Decodes one JPEG file into RGBA pixels.
fn decode_jpeg(data: &[u8]) -> Option<RgbaImage> {
    use zune_jpeg::JpegDecoder;
    use zune_jpeg::zune_core::bytestream::ZCursor;
    use zune_jpeg::zune_core::colorspace::ColorSpace;
    use zune_jpeg::zune_core::options::DecoderOptions;

    let options = DecoderOptions::default().jpeg_set_out_colorspace(ColorSpace::RGBA);
    let mut decoder = JpegDecoder::new_with_options(ZCursor::new(data), options);
    let pixels = decoder.decode().ok()?;
    let info = decoder.info()?;
    RgbaImage::from_pixels(u32::from(info.width), u32::from(info.height), pixels)
}

/// Reads one little-endian `u16` at `offset`.
fn u16_at(data: &[u8], offset: usize) -> Option<u16> {
    let bytes = data.get(offset..offset + 2)?;
    Some(u16::from_le_bytes([bytes[0], bytes[1]]))
}

/// Reads one little-endian `u32` at `offset`.
fn u32_at(data: &[u8], offset: usize) -> Option<u32> {
    let bytes = data.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

/// Decodes one ICO file, choosing the largest entry that this reader supports.
fn decode_ico(data: &[u8]) -> Option<RgbaImage> {
    let count = usize::from(u16_at(data, 4)?);
    let mut best: Option<(u32, usize, usize)> = None;
    for index in 0..count {
        let offset = 6 + index * 16;
        let width = u32::from(data.get(offset).copied()?.max(1));
        let width = if data.get(offset).copied()? == 0 {
            256
        } else {
            width
        };
        let height = u32::from(data.get(offset + 1).copied()?.max(1));
        let height = if data.get(offset + 1).copied()? == 0 {
            256
        } else {
            height
        };
        let size = u32_at(data, offset + 8)? as usize;
        let start = u32_at(data, offset + 12)? as usize;
        let area = width.saturating_mul(height);
        if best.is_none_or(|(best_area, _, _)| area > best_area) {
            best = Some((area, start, size));
        }
    }
    let (_, start, size) = best?;
    let entry = data.get(start..start.checked_add(size)?)?;
    if entry.starts_with(b"\x89PNG\r\n\x1a\n") {
        return decode_png(entry);
    }
    decode_ico_bmp(data.get(start..)?)
}

/// Decodes the BMP payload of an ICO directory entry.
fn decode_ico_bmp(data: &[u8]) -> Option<RgbaImage> {
    let header = u32_at(data, 0)?;
    if header < 40 {
        return None;
    }
    let width = i32::try_from(u32_at(data, 4)?).ok()?;
    let raw_height = i32::try_from(u32_at(data, 8)?).ok()?;
    let height = raw_height.abs() / 2;
    if width <= 0 || height <= 0 {
        return None;
    }
    let bpp = u32_at(data, 14)?;
    let compression = u32_at(data, 16)?;
    if compression != 0 && compression != 3 {
        return None;
    }
    let width = width as u32;
    let height = height as u32;
    let palette_offset = 14 + usize::try_from(header).ok()?;
    let palette_entries = if bpp <= 8 { 1usize << bpp } else { 0 };
    let palette_bytes = palette_entries.checked_mul(4)?;
    let mut pixel_offset = palette_offset.checked_add(palette_bytes)?;
    // A bitfields header carries three color masks after the 40 byte header.
    if compression == 3 && header == 40 {
        pixel_offset = pixel_offset.checked_add(12)?;
    }
    let stride = ((width as usize)
        .checked_mul(bpp as usize)?
        .checked_add(31)?
        / 32)
        * 4;
    let needed = stride
        .checked_mul(height as usize)?
        .checked_add(pixel_offset)?;
    if data.len() < needed {
        return None;
    }
    let palette = data
        .get(palette_offset..palette_offset + palette_bytes)
        .unwrap_or(&[]);
    let mut pixels = vec![0_u8; (width as usize) * (height as usize) * 4];
    let mut any_alpha = false;
    for row in 0..height as usize {
        let source_row = (height as usize) - 1 - row;
        let line = &data[pixel_offset + source_row * stride..];
        for column in 0..width as usize {
            let rgba = match bpp {
                32 => {
                    let offset = column * 4;
                    let [blue, green, red, alpha] = [
                        line[offset],
                        line[offset + 1],
                        line[offset + 2],
                        line[offset + 3],
                    ];
                    if alpha != 0 {
                        any_alpha = true;
                    }
                    [red, green, blue, alpha]
                }
                24 => {
                    let offset = column * 3;
                    [line[offset + 2], line[offset + 1], line[offset], 255]
                }
                8 | 4 | 1 => {
                    let per_byte = 8 / bpp as usize;
                    let byte = line[column / per_byte];
                    let shift = 8 - bpp as usize * (column % per_byte + 1);
                    let index = usize::from((byte >> shift) & ((1 << bpp) - 1) as u8);
                    let entry = palette.get(index * 4..index * 4 + 4)?;
                    [entry[2], entry[1], entry[0], 255]
                }
                _ => return None,
            };
            let target = (row * width as usize + column) * 4;
            pixels[target..target + 4].copy_from_slice(&rgba);
        }
    }
    if bpp == 32 && !any_alpha {
        for pixel in pixels.chunks_exact_mut(4) {
            pixel[3] = 255;
        }
    }
    RgbaImage::from_pixels(width, height, pixels)
}
