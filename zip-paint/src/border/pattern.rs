//! Dashed and dotted border patterns along each side of a frame.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use zip_layout::CornerShape;

/// The style shared by every side of a dashed or dotted frame.
#[derive(Clone, Copy)]
struct PatternStyle {
    /// The dash unit in pixels, from the border width.
    unit: u32,
    /// True for dashes, false for dots.
    dashes: bool,
    /// The straight-alpha color.
    color: [u8; 4],
    /// The corner radius that clips the frame.
    radius: f32,
    /// The corner shape that clips the frame.
    shape: CornerShape,
}

/// One side of a dashed or dotted frame to paint.
struct SideRun {
    /// The band to paint.
    area: Rect,
    /// The first pixel of the run along the band.
    start: i32,
    /// The length of the run along the band, in pixels.
    length: u32,
    /// True when the run follows the horizontal axis.
    horizontal: bool,
}

/// Paints a dashed or dotted frame.
///
/// The pattern runs along each side in units of the border width: a dash is
/// three units of paint and one of gap, a dot is one unit of paint and one of
/// gap. It starts at the first corner of its side, which keeps two renders of
/// the same box identical.
pub(super) fn pattern(
    image: &mut RgbaImage,
    frame: Rect,
    width: u32,
    color: [u8; 4],
    radius: f32,
    shape: CornerShape,
    dashes: bool,
) {
    let style = PatternStyle {
        unit: width,
        dashes,
        color,
        radius,
        shape,
    };
    let band = width.min(frame.height);
    let top = Rect {
        height: band,
        ..frame
    };
    let bottom = Rect {
        y: frame.y + (frame.height - band) as i32,
        height: band,
        ..frame
    };
    run(
        image,
        frame,
        SideRun {
            area: top,
            start: frame.x,
            length: frame.width,
            horizontal: true,
        },
        style,
    );
    run(
        image,
        frame,
        SideRun {
            area: bottom,
            start: frame.x,
            length: frame.width,
            horizontal: true,
        },
        style,
    );

    let middle = frame.height.saturating_sub(band.saturating_mul(2));
    if middle == 0 {
        return;
    }
    let side = width.min(frame.width);
    let left = Rect {
        x: frame.x,
        y: frame.y + band as i32,
        width: side,
        height: middle,
    };
    let right = Rect {
        x: frame.x + (frame.width - side) as i32,
        y: frame.y + band as i32,
        width: side,
        height: middle,
    };
    run(
        image,
        frame,
        SideRun {
            area: left,
            start: frame.y + band as i32,
            length: middle,
            horizontal: false,
        },
        style,
    );
    run(
        image,
        frame,
        SideRun {
            area: right,
            start: frame.y + band as i32,
            length: middle,
            horizontal: false,
        },
        style,
    );
}

/// Paints the pattern of one side along its length.
///
/// `area` is the band to paint, `start` and `length` are the run along that
/// band, and `horizontal` tells which axis the run follows.
fn run(image: &mut RgbaImage, frame: Rect, side: SideRun, style: PatternStyle) {
    let SideRun {
        area,
        start,
        length,
        horizontal,
    } = side;
    let unit = style.unit.max(1);
    let painted = if style.dashes {
        unit.saturating_mul(3).min(length)
    } else {
        unit.min(length)
    };
    let period = if style.dashes {
        unit.saturating_mul(4)
    } else {
        unit.saturating_mul(2)
    };
    let mut offset: u32 = 0;
    while offset < length {
        let segment = painted.min(length - offset);
        let part = if horizontal {
            Rect {
                x: start + offset as i32,
                width: segment,
                ..area
            }
        } else {
            Rect {
                y: start + offset as i32,
                height: segment,
                ..area
            }
        };
        rect::fill_shaped(image, frame, part, style.color, style.radius, style.shape);
        offset += period.max(1);
    }
}
