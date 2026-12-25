//! Painting of the text runs of a page, with the `clip-path` of every box
//! that holds them.

use super::box_layers::paint_background;
use crate::RgbaImage;
use crate::asset;
use crate::clip;
use crate::rect::Rect;
use crate::text;
use zip_layout::{BlockBox, FontSet, TextRun};

/// Paints the background of each `background-clip: text` box under the glyphs
/// of the runs it holds.
///
/// The background paints into a temporary canvas, then only the pixels of the
/// runs inside the box copy onto the page. That keeps gradients in the box
/// geometry and clips each line to its glyphs.
pub(crate) fn paint_clip_text(
    image: &mut RgbaImage,
    runs: &[TextRun],
    boxes: &[BlockBox],
    root: Option<BlockBox>,
    assets: &asset::Assets<'_>,
) {
    let mut clip_boxes = Vec::new();
    if let Some(root) = root
        && root.background_clip_text
    {
        clip_boxes.push(root);
    }
    clip_boxes.extend(
        boxes
            .iter()
            .copied()
            .filter(|block| block.background_clip_text),
    );
    for block in clip_boxes {
        if block.background.is_none()
            && block.gradient.is_none()
            && block.gradient2.is_none()
            && block.background_image.is_none()
            && block.background_image2.is_none()
        {
            continue;
        }
        let holds_run = |run: &TextRun| {
            let x = run.x + run.width / 2.0;
            let y = run.y + run.height / 2.0;
            x >= block.x
                && y >= block.y
                && x <= block.x + block.width
                && y <= block.y + block.height
        };
        if !runs.iter().any(&holds_run) {
            continue;
        }
        let Some(mut layer_image) = RgbaImage::new(image.width(), image.height()) else {
            continue;
        };
        let frame = Rect::of_box(&block);
        paint_background(
            &mut layer_image,
            &block,
            frame,
            frame.radii(block.border_radii, block.border_radius),
            assets,
        );
        for run in runs.iter().filter(|run| holds_run(run)) {
            let area = Rect {
                x: run.x.round() as i32,
                y: run.y.round() as i32,
                width: run.width.max(0.0).round() as u32,
                height: run.height.max(0.0).round() as u32,
            }
            .clip(run.clip)
            .clip(block.clip);
            if area.is_empty() {
                continue;
            }
            for y in area.y..area.y + area.height as i32 {
                for x in area.x..area.x + area.width as i32 {
                    if x < 0 || y < 0 {
                        continue;
                    }
                    let offset = ((y as u32 * layer_image.width() + x as u32) * 4) as usize;
                    let Some(pixel) = layer_image.pixels().get(offset..offset + 4) else {
                        continue;
                    };
                    if pixel[3] == 0 {
                        continue;
                    }
                    image.set_pixel(x as u32, y as u32, [pixel[0], pixel[1], pixel[2], pixel[3]]);
                }
            }
        }
    }
}

/// Paints text runs, with the `clip-path` of every box that holds them.
pub(super) fn paint_text(
    image: &mut RgbaImage,
    runs: &[TextRun],
    boxes: &[BlockBox],
    root: Option<BlockBox>,
    fonts: &FontSet,
) {
    // A `clip-path` of a box masks its text too. Save the pixels of each masked
    // box that holds a run before the text paints, then put back what the shape
    // rejects.
    let mut text_masks = Vec::new();
    let mut masked_boxes: Vec<BlockBox> = Vec::new();
    if let Some(root) = root {
        masked_boxes.push(root);
    }
    masked_boxes.extend_from_slice(boxes);
    for block in &masked_boxes {
        if block.clip_path.is_none() || block.transform.is_some() {
            continue;
        }
        let area = Rect::of_box(block).clip(block.clip);
        if area.is_empty() {
            continue;
        }
        let centre = |run: &TextRun| {
            let x = run.x + run.width / 2.0;
            let y = run.y + run.height / 2.0;
            x >= block.x
                && y >= block.y
                && x <= block.x + block.width
                && y <= block.y + block.height
        };
        if !runs.iter().any(centre) {
            continue;
        }
        let Some(polygon) = clip::Polygon::of(block) else {
            continue;
        };
        let saved = clip::save(image, area);
        text_masks.push((area, polygon, saved));
    }
    text::paint(image, runs, fonts);
    for (area, polygon, saved) in &text_masks {
        clip::restore(image, *area, polygon, saved);
    }
}
