//! Painting of SVG `<image>` elements.

use super::super::Walker;
use super::super::length::Matrix;
use super::super::values::{mix_blend_mode, property};
use super::clip_polygon;
use crate::types::{SvgImage, SvgShape};
use std::collections::HashMap;

impl Walker<'_> {
    /// Emits one `<image>` element with its destination rectangle.
    pub(super) fn image(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let hidden = style.get("visibility").is_some_and(|value| {
            let value = value.trim();
            value.eq_ignore_ascii_case("hidden") || value.eq_ignore_ascii_case("collapse")
        });
        if hidden {
            return;
        }
        let Some(url) = style
            .get("href")
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
            .map(str::to_owned)
        else {
            return;
        };
        let x = property(style, "x", self.view_width, font).unwrap_or(0.0);
        let y = property(style, "y", self.view_height, font).unwrap_or(0.0);
        let mut width =
            property(style, "width", self.view_width, font).filter(|value| *value >= 0.0);
        let mut height =
            property(style, "height", self.view_height, font).filter(|value| *value >= 0.0);
        let size = self.image_sizes.get(&url);
        let ratio = size
            .and_then(|size| size.ratio)
            .filter(|ratio| *ratio > 0.0);
        match (width, height) {
            (Some(w), None) => {
                height = ratio.map(|ratio| w / ratio).or_else(|| {
                    size.filter(|size| size.width > 0 && size.height > 0)
                        .map(|size| w * size.height as f32 / size.width as f32)
                });
            }
            (None, Some(h)) => {
                width = ratio.map(|ratio| h * ratio).or_else(|| {
                    size.filter(|size| size.width > 0 && size.height > 0)
                        .map(|size| h * size.width as f32 / size.height as f32)
                });
            }
            (None, None) => {
                if let Some(size) = size {
                    width = Some(size.width as f32);
                    height = Some(size.height as f32);
                }
            }
            _ => {}
        }
        let (Some(width), Some(height)) = (
            width.filter(|value| *value > 0.0),
            height.filter(|value| *value > 0.0),
        ) else {
            return;
        };
        let mut corners = vec![
            [x, y],
            [x + width, y],
            [x + width, y + height],
            [x, y + height],
        ];
        if let Some(outline) = &self.clip_outline {
            corners = clip_polygon(&corners, outline);
            if corners.len() < 3 {
                return;
            }
        }
        let mut min = [f32::INFINITY, f32::INFINITY];
        let mut max = [f32::NEG_INFINITY, f32::NEG_INFINITY];
        for point in &corners {
            min[0] = min[0].min(point[0]);
            min[1] = min[1].min(point[1]);
            max[0] = max[0].max(point[0]);
            max[1] = max[1].max(point[1]);
        }
        if max[0] <= min[0] || max[1] <= min[1] {
            return;
        }
        let corners = [
            [min[0], min[1]],
            [max[0], min[1]],
            [max[0], max[1]],
            [min[0], max[1]],
        ]
        .map(|point| matrix.apply(point));
        let preserve = style
            .get("preserveaspectratio")
            .map(|value| value.trim().to_owned())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "xMidYMid meet".to_owned());
        self.shapes.push(SvgShape {
            image: Some(SvgImage {
                url,
                corners,
                preserve,
            }),
            clip: self.clip,
            blend_mode: mix_blend_mode(style),
            ..SvgShape::default()
        });
    }
}
