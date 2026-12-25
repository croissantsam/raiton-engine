//! The outline of a box.
//!
//! An outline is a frame outside the border box. It takes no room in layout, so
//! it may cross the edge of the canvas, and the painter clips it there. The
//! frame is drawn with the pattern of a border: a solid band, a dash or a dot,
//! in the style of the outline.

use crate::RgbaImage;
use crate::border;
use crate::rect::{self, Rect};
use zip_layout::{BorderStyle, CornerShape, Outline};

/// Paints the outline of one box, outside its border box.
///
/// A zero width, a style of `none`, a transparent color, or a box with no pixel
/// paints nothing. The `offset` moves the frame away from the box; a negative
/// one paints over the box, as CSS allows.
pub(crate) fn paint(image: &mut RgbaImage, frame: Rect, outline: &Outline) {
    let width = if outline.width.is_finite() && outline.width > 0.0 {
        (outline.width.floor() as u32).max(1)
    } else {
        0
    };
    if width == 0 || outline.color[3] == 0 {
        return;
    }
    let Some(outer) = outer(frame, outline.offset, width) else {
        return;
    };
    border::frame(image, outer, width, outline.color, outline.style);
}

/// Paints the outline of a box with rounded or shaped corners.
///
/// The outline follows the border radius of the box, grown by the offset and
/// the outline width. Only a solid outline uses the shaped path.
pub(crate) fn paint_shaped(
    image: &mut RgbaImage,
    frame: Rect,
    outline: &Outline,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
) {
    if outline.style != BorderStyle::Solid {
        paint(image, frame, outline);
        return;
    }
    let width = if outline.width.is_finite() && outline.width > 0.0 {
        (outline.width.floor() as u32).max(1)
    } else {
        0
    };
    if width == 0 || outline.color[3] == 0 {
        return;
    }
    let flat = radii
        .iter()
        .all(|corner| corner[0] <= 0.0 || corner[1] <= 0.0);
    if flat && shape == CornerShape::Round {
        paint(image, frame, outline);
        return;
    }
    let Some(outer_rect) = outer(frame, outline.offset, width) else {
        return;
    };
    let offset = if outline.offset.is_finite() {
        outline.offset
    } else {
        0.0
    };
    let grow = (offset + width as f32).max(0.0);
    let outer_radii = radii.map(|corner| [corner[0] + grow, corner[1] + grow]);
    let left = i64::from(outer_rect.x).max(0);
    let top = i64::from(outer_rect.y).max(0);
    let right =
        (i64::from(outer_rect.x) + i64::from(outer_rect.width)).min(i64::from(image.width()));
    let bottom =
        (i64::from(outer_rect.y) + i64::from(outer_rect.height)).min(i64::from(image.height()));
    for row in top..bottom {
        for column in left..right {
            let outside =
                crate::corner::inside_radii(outer_rect, outer_radii, shape, 0.0, column, row);
            let inside = crate::corner::inside_radii(
                outer_rect,
                outer_radii,
                shape,
                width as f32,
                column,
                row,
            );
            if !outside || inside {
                continue;
            }
            let (Ok(x), Ok(y)) = (u32::try_from(column), u32::try_from(row)) else {
                continue;
            };
            rect::set(image, x, y, outline.color);
        }
    }
}

/// Returns the rectangle a frame of `width` pixels outside the box, `offset`
/// pixels away, occupies.
///
/// The rectangle may leave the canvas; every band of the frame is clipped to
/// the image when it paints. Returns `None` when a side of the frame has no
/// pixel.
fn outer(frame: Rect, offset: f32, width: u32) -> Option<Rect> {
    let offset = if offset.is_finite() {
        offset.round() as i64
    } else {
        0
    };
    let grow = offset.checked_add(i64::from(width))?;
    let band = i64::from(width);
    let frame_x = i64::from(frame.x);
    let frame_y = i64::from(frame.y);
    let frame_w = i64::from(frame.width);
    let frame_h = i64::from(frame.height);
    let mut left = frame_x.checked_sub(grow)?;
    let mut top = frame_y.checked_sub(grow)?;
    let mut horizontal = frame_w.checked_add(grow.checked_mul(2)?)?;
    let mut vertical = frame_h.checked_add(grow.checked_mul(2)?)?;
    let minimum = band.checked_mul(2)?;
    if horizontal < minimum {
        left = frame_x + frame_w / 2 - band;
        horizontal = minimum;
    }
    if vertical < minimum {
        top = frame_y + frame_h / 2 - band;
        vertical = minimum;
    }
    let x = i32::try_from(left).ok()?;
    let y = i32::try_from(top).ok()?;
    let width = u32::try_from(horizontal).ok()?;
    let height = u32::try_from(vertical).ok()?;
    Some(Rect {
        x,
        y,
        width,
        height,
    })
}
