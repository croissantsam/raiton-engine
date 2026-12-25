//! Scaling of a laid-out page to device pixels.
//!
//! Layout works in CSS pixels. A host with a device pixel ratio calls
//! [`Layout::scale`] on the result and paints into a canvas of the same ratio,
//! so every length, glyph size, border and blur grows by the ratio while the
//! line breaks and box positions stay the ones computed in CSS pixels.

use super::box_model::{
    Background, BlockBox, BoxShadow, Clip, FilterOp, ImageLayer, Outline, Rule, Transform,
};
use super::layout::{Layout, SvgShape};
use super::text::{Decoration, InlinePaint, TextRun};

/// Multiplies a length by a scale factor.
fn length(value: &mut f32, factor: f32) {
    *value *= factor;
}

/// Multiplies a rectangle `[left, top, right, bottom]` by a scale factor.
fn edges(value: &mut Option<[f32; 4]>, factor: f32) {
    if let Some(edges) = value {
        for edge in edges {
            *edge *= factor;
        }
    }
}

impl Layout {
    /// Scales every box, text run, rule and SVG shape to device pixels.
    ///
    /// A factor of one leaves the layout unchanged. The painter then draws a
    /// canvas whose width and height are the viewport multiplied by `factor`.
    pub fn scale(&mut self, factor: f32) {
        if !factor.is_finite() || factor <= 0.0 || factor == 1.0 {
            return;
        }
        if let Some(root) = self.root.as_mut() {
            root.scale(factor);
        }
        if let Some(body) = self.body.as_mut() {
            body.scale(factor);
        }
        for block in &mut self.children {
            block.scale(factor);
        }
        for run in &mut self.text {
            run.scale(factor);
        }
        for rule in &mut self.rules {
            rule.scale(factor);
        }
        for shape in &mut self.svg {
            shape.scale(factor);
        }
    }
}

impl BlockBox {
    fn scale(&mut self, factor: f32) {
        for value in [
            &mut self.x,
            &mut self.y,
            &mut self.width,
            &mut self.height,
            &mut self.border_width,
            &mut self.border_radius,
        ] {
            length(value, factor);
        }
        for radius in &mut self.border_radii {
            for value in radius {
                length(value, factor);
            }
        }
        for op in self
            .filter
            .iter_mut()
            .chain(self.backdrop_filter.iter_mut())
        {
            *op = scaled_filter(*op, factor);
        }
        if let Some(clip) = self.clip_path.as_mut() {
            clip.scale(factor);
        }
        if let Some(layer) = self.layer.as_mut() {
            layer.scale(factor);
        }
        if let Some(layer) = self.layer2.as_mut() {
            layer.scale(factor);
        }
        if let Some(shadow) = self.shadow.as_mut() {
            shadow.scale(factor);
        }
        if let Some(outline) = self.outline.as_mut() {
            outline.scale(factor);
        }
        edges(&mut self.clip, factor);
        edges(&mut self.overflow_clip, factor);
        for side in [
            &mut self.border_left,
            &mut self.border_right,
            &mut self.border_top,
            &mut self.border_bottom,
        ] {
            if let Some((width, _)) = side.as_mut() {
                length(width, factor);
            }
        }
        for image in [
            &mut self.background_image,
            &mut self.background_image2,
            &mut self.content_image,
        ] {
            if let Some(image) = image.as_mut() {
                image.scale(factor);
            }
        }
        if let Some(transform) = self.transform.as_mut() {
            transform.scale(factor);
        }
    }
}

/// Scales the lengths of one filter function.
fn scaled_filter(op: FilterOp, factor: f32) -> FilterOp {
    match op {
        FilterOp::Blur(radius) => FilterOp::Blur(radius * factor),
        FilterOp::DropShadow { x, y, blur, color } => FilterOp::DropShadow {
            x: x * factor,
            y: y * factor,
            blur: blur * factor,
            color,
        },
        other => other,
    }
}

impl Clip {
    fn scale(&mut self, factor: f32) {
        match self {
            Self::Polygon { points, .. } => {
                for point in points.iter_mut() {
                    for value in point {
                        *value *= factor;
                    }
                }
            }
            Self::Circle { center, radius } => {
                for value in center.iter_mut() {
                    *value *= factor;
                }
                *radius *= factor;
            }
            Self::Ellipse { center, radii } => {
                for value in center.iter_mut().chain(radii.iter_mut()) {
                    *value *= factor;
                }
            }
            Self::Inset {
                left,
                top,
                right,
                bottom,
                radius,
            } => {
                for value in [left, top, right, bottom, radius] {
                    *value *= factor;
                }
            }
        }
    }
}

impl Background {
    fn scale(&mut self, factor: f32) {
        for value in [&mut self.x, &mut self.y, &mut self.width, &mut self.height] {
            length(value, factor);
        }
        for edge in &mut self.clip {
            *edge *= factor;
        }
    }
}

impl ImageLayer {
    fn scale(&mut self, factor: f32) {
        for value in [&mut self.x, &mut self.y, &mut self.width, &mut self.height] {
            length(value, factor);
        }
        for value in self.clip.iter_mut().chain(self.frame.iter_mut()) {
            *value *= factor;
        }
        length(&mut self.radius, factor);
    }
}

impl BoxShadow {
    fn scale(&mut self, factor: f32) {
        for value in [&mut self.x, &mut self.y, &mut self.blur, &mut self.spread] {
            length(value, factor);
        }
    }
}

impl Outline {
    fn scale(&mut self, factor: f32) {
        length(&mut self.width, factor);
        length(&mut self.offset, factor);
    }
}

impl Transform {
    fn scale(&mut self, factor: f32) {
        self.e *= factor;
        self.f *= factor;
        for value in &mut self.origin {
            *value *= factor;
        }
    }
}

impl Rule {
    fn scale(&mut self, factor: f32) {
        for value in [&mut self.x, &mut self.y, &mut self.width, &mut self.height] {
            length(value, factor);
        }
        length(&mut self.line_width, factor);
    }
}

impl TextRun {
    fn scale(&mut self, factor: f32) {
        for value in [&mut self.x, &mut self.y, &mut self.width, &mut self.height] {
            length(value, factor);
        }
        edges(&mut self.clip, factor);
        if let Some(decoration) = self.decoration.as_mut() {
            decoration.scale(factor);
        }
        if let Some(paint) = self.paint.as_mut() {
            paint.scale(factor);
        }
    }
}

impl Decoration {
    fn scale(&mut self, factor: f32) {
        for value in [&mut self.thickness, &mut self.offset] {
            length(value, factor);
        }
        for value in &mut self.inset {
            *value *= factor;
        }
    }
}

impl InlinePaint {
    fn scale(&mut self, factor: f32) {
        for value in self.border_widths.iter_mut().chain(self.padding.iter_mut()) {
            *value *= factor;
        }
        if let Some(outline) = self.outline.as_mut() {
            outline.scale(factor);
        }
    }
}

impl SvgShape {
    fn scale(&mut self, factor: f32) {
        for subpath in &mut self.subpaths {
            for point in subpath.iter_mut() {
                for value in point.iter_mut() {
                    *value *= factor;
                }
            }
        }
        length(&mut self.stroke_width, factor);
        for dash in &mut self.dashes {
            *dash *= factor;
        }
        length(&mut self.dash_offset, factor);
        edges(&mut self.clip, factor);
        if let Some(image) = &mut self.image {
            for corner in &mut image.corners {
                corner[0] *= factor;
                corner[1] *= factor;
            }
        }
    }
}
