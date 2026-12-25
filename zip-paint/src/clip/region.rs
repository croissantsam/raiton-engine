//! The canvas region a mask must save and restore.

use crate::rect::Rect;
use zip_layout::{BlockBox, Clip, FilterOp};

/// Returns the canvas rectangle a mask must save and restore.
///
/// A `clip-path` clips every layer of its element, including a shadow, an
/// outline and a shape that reaches past the border box (`margin-box` or a
/// negative `inset`). This region covers the box and each of those reaches, so
/// the restore step can put their rejected pixels back.
pub(crate) fn region(block: &BlockBox, frame: Rect) -> Rect {
    let mut left = i64::from(frame.x);
    let mut top = i64::from(frame.y);
    let mut right = left + i64::from(frame.width);
    let mut bottom = top + i64::from(frame.height);
    if let Some(shadow) = block.shadow {
        let whole = |value: f32| {
            if value.is_finite() {
                value.round() as i64
            } else {
                0
            }
        };
        let spread = whole(shadow.spread);
        let pad = spread + whole(shadow.blur.max(0.0) / 2.0).max(0);
        let x = i64::from(frame.x) + whole(shadow.x);
        let y = i64::from(frame.y) + whole(shadow.y);
        let width = i64::from(frame.width) + 2 * spread;
        let height = i64::from(frame.height) + 2 * spread;
        left = left.min(x - spread - pad);
        top = top.min(y - spread - pad);
        right = right.max(x + width.max(0) + spread + pad);
        bottom = bottom.max(y + height.max(0) + spread + pad);
    }
    if let Some(outline) = block.outline {
        let whole = |value: f32| {
            if value.is_finite() {
                value.round() as i64
            } else {
                0
            }
        };
        let reach = whole(outline.offset).abs() + whole(outline.width.max(0.0)).max(0);
        left -= reach;
        top -= reach;
        right += reach;
        bottom += reach;
    }
    if let Some(clip) = block.clip_path {
        let origin_x = i64::from(frame.x);
        let origin_y = i64::from(frame.y);
        match clip {
            Clip::Inset {
                left: l,
                top: t,
                right: r,
                bottom: b,
                ..
            } => {
                if l < 0.0 {
                    left = left.min(origin_x + l.round() as i64);
                }
                if t < 0.0 {
                    top = top.min(origin_y + t.round() as i64);
                }
                if r < 0.0 {
                    right = right.max(origin_x + i64::from(frame.width) - r.round() as i64);
                }
                if b < 0.0 {
                    bottom = bottom.max(origin_y + i64::from(frame.height) - b.round() as i64);
                }
            }
            Clip::Circle { center, radius } => {
                let r = if radius.is_finite() {
                    radius.max(0.0)
                } else {
                    0.0
                };
                let cx = origin_x + center[0].round() as i64;
                let cy = origin_y + center[1].round() as i64;
                left = left.min(cx - r.ceil() as i64);
                top = top.min(cy - r.ceil() as i64);
                right = right.max(cx + r.ceil() as i64);
                bottom = bottom.max(cy + r.ceil() as i64);
            }
            Clip::Ellipse { center, radii } => {
                let rx = if radii[0].is_finite() {
                    radii[0].max(0.0)
                } else {
                    0.0
                };
                let ry = if radii[1].is_finite() {
                    radii[1].max(0.0)
                } else {
                    0.0
                };
                let cx = origin_x + center[0].round() as i64;
                let cy = origin_y + center[1].round() as i64;
                left = left.min(cx - rx.ceil() as i64);
                top = top.min(cy - ry.ceil() as i64);
                right = right.max(cx + rx.ceil() as i64);
                bottom = bottom.max(cy + ry.ceil() as i64);
            }
            Clip::Polygon { points, count } => {
                let count = count.min(points.len());
                for point in points.iter().take(count) {
                    let x = origin_x + point[0].round() as i64;
                    let y = origin_y + point[1].round() as i64;
                    left = left.min(x);
                    top = top.min(y);
                    right = right.max(x);
                    bottom = bottom.max(y);
                }
            }
        }
    }
    for op in &block.filter {
        match *op {
            FilterOp::Blur(sigma) => {
                let pad = crate::filter::spread(sigma) as i64;
                left -= pad;
                top -= pad;
                right += pad;
                bottom += pad;
            }
            FilterOp::DropShadow {
                x,
                y,
                blur: sigma,
                color,
            } => {
                let pad = crate::filter::spread(sigma) as i64;
                let dx = if x.is_finite() { x.round() as i64 } else { 0 };
                let dy = if y.is_finite() { y.round() as i64 } else { 0 };
                let shadow_left = i64::from(frame.x) + dx.min(0) - pad;
                let shadow_top = i64::from(frame.y) + dy.min(0) - pad;
                let shadow_right = i64::from(frame.x) + i64::from(frame.width) + dx.max(0) + pad;
                let shadow_bottom = i64::from(frame.y) + i64::from(frame.height) + dy.max(0) + pad;
                if color[3] > 0 {
                    left = left.min(shadow_left);
                    top = top.min(shadow_top);
                    right = right.max(shadow_right);
                    bottom = bottom.max(shadow_bottom);
                }
            }
            _ => {}
        }
    }
    Rect {
        x: i32::try_from(left).unwrap_or(i32::MIN),
        y: i32::try_from(top).unwrap_or(i32::MIN),
        width: u32::try_from((right - left).max(0)).unwrap_or(u32::MAX),
        height: u32::try_from((bottom - top).max(0)).unwrap_or(u32::MAX),
    }
}
