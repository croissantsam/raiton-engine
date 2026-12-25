//! Cropping an SVG image to a media fragment region.

use super::Crop;
use zip_paint::RgbaImage;

/// Crops one rendered image to a valid spatial region.
///
/// The selected region keeps the intrinsic size of the whole image in CSS, so
/// the cropped pixels stretch back to the full intrinsic dimensions.
pub(super) fn crop_image(
    image: &RgbaImage,
    crop: &Crop,
    intrinsic_width: u32,
    intrinsic_height: u32,
    target_width: u32,
    target_height: u32,
) -> RgbaImage {
    let width = image.width() as f32;
    let height = image.height() as f32;
    let (left, top, right, bottom) = match crop {
        Crop::Percent([x, y, w, h]) => (
            x / 100.0 * width,
            y / 100.0 * height,
            (x + w) / 100.0 * width,
            (y + h) / 100.0 * height,
        ),
        Crop::Pixel([x, y, w, h]) => {
            if *x >= width || *y >= height {
                return image.clone();
            }
            (*x, *y, (*x + *w).min(width), (*y + *h).min(height))
        }
    };
    let left = left.round().clamp(0.0, width) as u32;
    let top = top.round().clamp(0.0, height) as u32;
    let right = right.round().clamp(left as f32, width) as u32;
    let bottom = bottom.round().clamp(top as f32, height) as u32;
    if right <= left || bottom <= top {
        return image.clone();
    }
    let crop_width = right - left;
    let crop_height = bottom - top;
    let Some(cropped) = image.crop(left, top, crop_width, crop_height) else {
        return image.clone();
    };
    let _ = (intrinsic_width, intrinsic_height);
    if crop_width == target_width && crop_height == target_height {
        cropped
    } else {
        cropped
            .scaled_nearest(target_width, target_height)
            .unwrap_or(cropped)
    }
}
