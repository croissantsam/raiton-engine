//! Moving a laid-out subtree: the offset of a relative box and the shift.

use crate::{BlockBox, Offsets, TextRun};

/// The shift of a `position: relative` box.
///
/// `top` wins over `bottom`, and `left` over `right`, as CSS resolves the pair.
/// A negative offset is a shift to the other side.
pub(crate) fn relative_delta(offsets: &Offsets) -> (f32, f32) {
    let x = match (offsets.left, offsets.right) {
        (Some(left), _) => left,
        (None, Some(right)) => -right,
        (None, None) => 0.0,
    };
    let y = match (offsets.top, offsets.bottom) {
        (Some(top), _) => top,
        (None, Some(bottom)) => -bottom,
        (None, None) => 0.0,
    };
    (x, y)
}

/// Moves a run of boxes by the same shift.
pub(crate) fn shift(boxes: &mut [BlockBox], dx: f32, dy: f32) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    for block in boxes {
        block.x += dx;
        block.y += dy;
        if let Some(layer) = block.background_image.as_mut() {
            shift_layer(layer, dx, dy);
        }
        if let Some(layer) = block.background_image2.as_mut() {
            shift_layer(layer, dx, dy);
        }
        if let Some(layer) = block.content_image.as_mut() {
            shift_layer(layer, dx, dy);
        }
    }
}

/// Moves one image layer by a shift.
fn shift_layer(layer: &mut crate::ImageLayer, dx: f32, dy: f32) {
    layer.x += dx;
    layer.y += dy;
    layer.clip[0] += dx;
    layer.clip[1] += dy;
    layer.clip[2] += dx;
    layer.clip[3] += dy;
    layer.frame[0] += dx;
    layer.frame[1] += dy;
    layer.frame[2] += dx;
    layer.frame[3] += dy;
}

/// Moves a run of text runs by the same shift, so text follows its box.
pub(crate) fn shift_runs(runs: &mut [TextRun], dx: f32, dy: f32) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    for run in runs {
        run.x += dx;
        run.y += dy;
        if let Some(clip) = run.clip.as_mut() {
            clip[0] += dx;
            clip[1] += dy;
            clip[2] += dx;
            clip[3] += dy;
        }
    }
}

/// Meets the clip rectangle of every run with `clip`.
pub(crate) fn clip_runs(runs: &mut [TextRun], clip: [f32; 4]) {
    for run in runs {
        run.clip = Some(match run.clip {
            Some(inner) => [
                inner[0].max(clip[0]),
                inner[1].max(clip[1]),
                inner[2].min(clip[2]),
                inner[3].min(clip[3]),
            ],
            None => clip,
        });
    }
}
