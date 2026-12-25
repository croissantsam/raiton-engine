//! Paint server resolution for SVG: gradients, patterns and paint values.

use super::Walker;
use super::length::{Matrix, parse_length, parse_transform};
use super::rules::style_of;
use super::values::{parse_opacity, parse_viewbox, percent_decode};
use crate::color;
use crate::types::{SvgGradient, SvgPattern, SvgPatternRect, SvgStop};
use std::collections::HashMap;
use zip_dom::{Document, Namespace, NodeId};

/// Strips whitespace and quotes around the URL of a `url()` paint value.
pub(super) fn url_paint(text: &str) -> Option<(String, Option<&str>)> {
    let trimmed = text.trim();
    if trimmed.len() < 4 || !trimmed[..4].eq_ignore_ascii_case("url(") {
        return None;
    }
    let close = trimmed[4..].find(')')? + 4;
    let inside = trimmed[4..close].trim();
    let unquoted = if inside.len() >= 2
        && ((inside.starts_with('\'') && inside.ends_with('\''))
            || (inside.starts_with('"') && inside.ends_with('"')))
    {
        &inside[1..inside.len() - 1]
    } else {
        inside
    };
    let rest = trimmed[close + 1..].trim();
    Some((
        unquoted.trim().to_owned(),
        (!rest.is_empty()).then_some(rest),
    ))
}

/// One resolved gradient paint server.
struct Gradient {
    radial: bool,
    attrs: HashMap<String, String>,
    stops: Vec<(f32, [u8; 4])>,
    matrix: Matrix,
}

/// One resolved paint: a plain color or a linear gradient fill.
pub(super) enum Paint {
    /// One 8-bit sRGB color with straight alpha.
    Color([u8; 4]),
    /// One linear gradient in viewport coordinates.
    Gradient(SvgGradient),
    /// One rectangular pattern fill in pattern coordinates.
    Pattern(SvgPattern),
}

/// Reads one paint value, resolving local gradients and URL fallbacks.
///
/// `local_bounds` is the shape box in user space (`x`, `y`, `width`,
/// `height`) and `matrix` maps user space to viewport pixels.
impl Walker<'_> {
    pub(super) fn resolve_paint(
        &self,
        text: &str,
        current: Option<[u8; 4]>,
        local_bounds: [f32; 4],
        matrix: &Matrix,
    ) -> Option<Paint> {
        let Some((url, fallback)) = url_paint(text) else {
            return parse_paint(text, current).map(Paint::Color);
        };
        if let Some(fragment) = url.strip_prefix('#') {
            let id = percent_decode(fragment);
            if let Some(node) = self.document.find_by_id_of(self.document.root(), &id) {
                let tag = self
                    .document
                    .element_name(node)
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if tag == "pattern" {
                    if let Some(pattern) = self.pattern_fill(node, current, matrix) {
                        return Some(Paint::Pattern(pattern));
                    }
                    if let Some(color) = self.pattern_color(node, current, 0) {
                        return Some(Paint::Color(color));
                    }
                } else if let Some(gradient) = self.gradient(node, current, 0) {
                    if gradient.matrix.determinant().abs() <= 1.0e-6 {
                        return fallback
                            .and_then(|text| parse_paint(text, current))
                            .map(Paint::Color);
                    }
                    if gradient.stops.is_empty() {
                        return None;
                    }
                    let first = gradient.stops[0].1;
                    if gradient.stops.iter().all(|(_, color)| *color == first) {
                        return Some(Paint::Color(first));
                    }
                    if local_bounds[2] <= 0.0 || local_bounds[3] <= 0.0 {
                        return Some(Paint::Color(gradient.stop_color(0.0)));
                    }
                    if gradient.radial {
                        let t = gradient.parameter([0.5, 0.5]);
                        return Some(Paint::Color(gradient.stop_color(t)));
                    }
                    if let Some(linear) = gradient.linear_paint(
                        local_bounds,
                        matrix,
                        self.view_width,
                        self.view_height,
                    ) {
                        return Some(Paint::Gradient(linear));
                    }
                    let t = gradient.parameter([0.5, 0.5]);
                    return Some(Paint::Color(gradient.stop_color(t)));
                }
            }
        }
        fallback
            .and_then(|text| parse_paint(text, current))
            .map(Paint::Color)
    }

    /// Resolves one paint value to one plain color, sampling a gradient at its centre.
    pub(super) fn resolve_color(
        &self,
        text: &str,
        current: Option<[u8; 4]>,
        bounds: [f32; 4],
        matrix: &Matrix,
    ) -> Option<[u8; 4]> {
        match self.resolve_paint(text, current, bounds, matrix) {
            Some(Paint::Color(color)) => Some(color),
            Some(Paint::Pattern(pattern)) => pattern.rects.first().map(|rect| rect.color),
            Some(Paint::Gradient(gradient)) => {
                let x = matrix.apply([bounds[0] + bounds[2] / 2.0, bounds[1] + bounds[3] / 2.0]);
                let t = gradient.a * x[0] + gradient.b * x[1] + gradient.c;
                let stops: Vec<(f32, [u8; 4])> = gradient
                    .stops
                    .iter()
                    .map(|stop| (stop.offset, stop.color))
                    .collect();
                Some(stop_at(&stops, t))
            }
            None => None,
        }
    }

    /// Resolves one gradient element and its `href` template chain.
    fn gradient(&self, node: NodeId, current: Option<[u8; 4]>, depth: usize) -> Option<Gradient> {
        if depth > 16 {
            return None;
        }
        let element = self.document.node(node)?.data().as_element()?;
        if element.namespace() != Namespace::Svg {
            return None;
        }
        let tag = element.name().to_ascii_lowercase();
        let radial = match tag.as_str() {
            "lineargradient" => false,
            "radialgradient" => true,
            _ => return None,
        };
        if in_text_context(self.document, node) {
            return None;
        }
        let style = style_of(self.document, node, self.rules, None, None);
        let mut attrs = HashMap::new();
        let mut stops = Vec::new();
        if let Some(href) = style.get("href").or_else(|| style.get("xlink:href")) {
            let href = href.trim();
            if let Some(fragment) = href.strip_prefix('#') {
                let id = percent_decode(fragment);
                if let Some(parent) = self.document.find_by_id_of(self.document.root(), &id)
                    && parent != node
                    && let Some(inherited) = self.gradient(parent, current, depth + 1)
                {
                    attrs = inherited.attrs;
                    stops = inherited.stops;
                }
            }
        }
        for key in [
            "gradientunits",
            "gradienttransform",
            "x1",
            "y1",
            "x2",
            "y2",
            "cx",
            "cy",
            "r",
            "fx",
            "fy",
            "fr",
        ] {
            if let Some(value) = style.get(key)
                && !value.trim().is_empty()
            {
                attrs.insert(key.to_owned(), value.trim().to_owned());
            }
        }
        let own_stops = self.gradient_stops(node, current);
        if !own_stops.is_empty() {
            stops = own_stops;
        }
        let matrix = attrs
            .get("gradienttransform")
            .map_or_else(Matrix::identity, |text| parse_transform(text));
        Some(Gradient {
            radial,
            attrs,
            stops,
            matrix,
        })
    }

    /// Builds one rectangular pattern fill from a `<pattern>` element.
    ///
    /// The slice covers a pattern with `userSpaceOnUse` units, no viewBox and
    /// no `patternTransform`, whose content is plain rectangles with solid
    /// colors, which is what the WPT matrix cases use.
    fn pattern_fill(
        &self,
        node: NodeId,
        current: Option<[u8; 4]>,
        matrix: &Matrix,
    ) -> Option<SvgPattern> {
        let element = self.document.node(node)?.data().as_element()?;
        if element.namespace() != Namespace::Svg || !element.name().eq_ignore_ascii_case("pattern")
        {
            return None;
        }
        let style = style_of(self.document, node, self.rules, None, None);
        if style.contains_key("viewbox") || style.contains_key("patterntransform") {
            return None;
        }
        if !style
            .get("patternunits")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("userSpaceOnUse"))
        {
            return None;
        }
        let number = |key: &str, basis: f32| -> f32 {
            style
                .get(key)
                .and_then(|value| parse_length(value, basis, 16.0))
                .unwrap_or(0.0)
        };
        let tile_width = number("width", self.view_width);
        let tile_height = number("height", self.view_height);
        if tile_width <= 0.0 || tile_height <= 0.0 {
            return None;
        }
        let _ = element;
        let origin_x = number("x", self.view_width);
        let origin_y = number("y", self.view_height);
        let mut rects = Vec::new();
        let children = self
            .document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children {
            let Some(child_element) = self
                .document
                .node(child)
                .and_then(|node| node.data().as_element())
            else {
                continue;
            };
            if child_element.namespace() != Namespace::Svg
                || !child_element.name().eq_ignore_ascii_case("rect")
            {
                return None;
            }
            let child_style = style_of(self.document, child, self.rules, None, None);
            if child_style.contains_key("transform") || child_style.contains_key("stroke") {
                return None;
            }
            let rect_number = |key: &str, basis: f32| -> f32 {
                child_style
                    .get(key)
                    .and_then(|value| parse_length(value, basis, 16.0))
                    .unwrap_or(0.0)
            };
            let x = rect_number("x", self.view_width);
            let y = rect_number("y", self.view_height);
            let width = rect_number("width", self.view_width);
            let height = rect_number("height", self.view_height);
            if width <= 0.0 || height <= 0.0 {
                continue;
            }
            let fill = child_style.get("fill").map_or("black", String::as_str);
            let Some(color) =
                self.resolve_color(fill, current, [x, y, width, height], &Matrix::identity())
            else {
                continue;
            };
            let opacity = child_style
                .get("opacity")
                .and_then(|value| parse_opacity(value))
                .unwrap_or(1.0);
            let fill_opacity = child_style
                .get("fill-opacity")
                .and_then(|value| parse_opacity(value))
                .unwrap_or(1.0);
            let color = super::values::apply_alpha(color, opacity * fill_opacity);
            if color[3] == 0 {
                continue;
            }
            rects.push(SvgPatternRect {
                x,
                y,
                width,
                height,
                color,
            });
        }
        if rects.is_empty() {
            return None;
        }
        let inverse = matrix.inverse()?;
        Some(SvgPattern {
            a: inverse.a,
            b: inverse.b,
            c: inverse.c,
            d: inverse.d,
            e: inverse.e,
            f: inverse.f,
            origin_x,
            origin_y,
            tile_width,
            tile_height,
            rects,
        })
    }

    /// Resolves one pattern element to the solid color its content paints.
    fn pattern_color(
        &self,
        node: NodeId,
        current: Option<[u8; 4]>,
        depth: usize,
    ) -> Option<[u8; 4]> {
        if depth > 8 || in_text_context(self.document, node) {
            return None;
        }
        let style = style_of(self.document, node, self.rules, None, None);
        if style
            .get("viewbox")
            .and_then(|value| parse_viewbox(value))
            .is_some_and(|box_| box_[2] <= 0.0 || box_[3] <= 0.0)
        {
            return None;
        }
        if let Some(transform) = style.get("patterntransform")
            && !transform.trim().is_empty()
            && parse_transform(transform).determinant().abs() <= 1.0e-6
        {
            return None;
        }
        let children = self
            .document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children.into_iter().rev() {
            let Some(element) = self
                .document
                .node(child)
                .and_then(|node| node.data().as_element())
            else {
                continue;
            };
            if element.namespace() != Namespace::Svg {
                continue;
            }
            if !element.name().eq_ignore_ascii_case("rect") {
                continue;
            }
            let child_style = style_of(self.document, child, self.rules, None, None);
            if let Some(color) = self.resolve_color(
                child_style.get("fill").map_or("black", String::as_str),
                current,
                [0.0, 0.0, 1.0, 1.0],
                &Matrix::identity(),
            ) {
                return Some(color);
            }
        }
        if let Some(href) = style.get("href").or_else(|| style.get("xlink:href")) {
            let href = href.trim();
            if let Some(fragment) = href.strip_prefix('#') {
                let id = percent_decode(fragment);
                if let Some(parent) = self.document.find_by_id_of(self.document.root(), &id)
                    && parent != node
                {
                    return self.pattern_color(parent, current, depth + 1);
                }
            }
        }
        None
    }

    /// Reads the `<stop>` children of one gradient element.
    fn gradient_stops(&self, node: NodeId, current: Option<[u8; 4]>) -> Vec<(f32, [u8; 4])> {
        let mut stops = Vec::new();
        let children = self
            .document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children {
            let Some(element) = self
                .document
                .node(child)
                .and_then(|node| node.data().as_element())
            else {
                continue;
            };
            if element.namespace() != Namespace::Svg || !element.name().eq_ignore_ascii_case("stop")
            {
                continue;
            }
            let style = style_of(self.document, child, self.rules, None, None);
            let offset = style
                .get("offset")
                .and_then(|value| {
                    let value = value.trim();
                    if let Some(percent) = value.strip_suffix('%') {
                        percent.trim().parse::<f32>().ok().map(|v| v / 100.0)
                    } else {
                        value.parse::<f32>().ok()
                    }
                })
                .unwrap_or(0.0)
                .clamp(0.0, 1.0);
            let mut color = parse_paint(
                style.get("stop-color").map_or("black", String::as_str),
                current.or(Some([0, 0, 0, 255])),
            )
            .unwrap_or([0, 0, 0, 255]);
            let opacity = style
                .get("stop-opacity")
                .and_then(|value| parse_opacity(value))
                .unwrap_or(1.0);
            color[3] = (f32::from(color[3]) * opacity).round().clamp(0.0, 255.0) as u8;
            stops.push((offset, color));
        }
        stops.sort_by(|left, right| left.0.total_cmp(&right.0));
        stops
    }
}

/// Reports whether a paint server sits inside a `<text>` element.
fn in_text_context(document: &Document, node: NodeId) -> bool {
    let mut current = document.node(node).and_then(|node| node.parent());
    while let Some(id) = current {
        if document
            .element_name(id)
            .is_some_and(|name| name.eq_ignore_ascii_case("text"))
        {
            return true;
        }
        current = document.node(id).and_then(|node| node.parent());
    }
    false
}

/// Returns the stop color at one gradient parameter, interpolating stops.
fn stop_at(stops: &[(f32, [u8; 4])], t: f32) -> [u8; 4] {
    if stops.is_empty() {
        return [0, 0, 0, 0];
    }
    if t <= stops[0].0 {
        return stops[0].1;
    }
    for pair in stops.windows(2) {
        let (start, left) = pair[0];
        let (end, right) = pair[1];
        if t <= end {
            let span = end - start;
            let mix = if span <= 1.0e-6 {
                1.0
            } else {
                ((t - start) / span).clamp(0.0, 1.0)
            };
            let mut color = [0_u8; 4];
            for channel in 0..4 {
                let a = f32::from(left[channel]);
                let b = f32::from(right[channel]);
                color[channel] = (a + (b - a) * mix).round().clamp(0.0, 255.0) as u8;
            }
            return color;
        }
    }
    stops[stops.len() - 1].1
}

impl Gradient {
    /// Returns the stop color at one gradient parameter, interpolating stops.
    fn stop_color(&self, t: f32) -> [u8; 4] {
        stop_at(&self.stops, t)
    }

    /// Builds the linear gradient paint in viewport coordinates.
    fn linear_paint(
        &self,
        local_bounds: [f32; 4],
        matrix: &Matrix,
        view_width: f32,
        view_height: f32,
    ) -> Option<SvgGradient> {
        let inverse = matrix.inverse()?;
        let gradient_inverse = self.matrix.inverse().unwrap_or_else(Matrix::identity);
        let user_space = self
            .attrs
            .get("gradientunits")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("userSpaceOnUse"));
        let (basis_x, basis_y) = if user_space {
            (view_width, view_height)
        } else {
            (1.0, 1.0)
        };
        let coordinate = |key: &str, default: f32, basis: f32| -> f32 {
            self.attrs
                .get(key)
                .and_then(|value| parse_length(value, basis, 16.0))
                .unwrap_or(default)
        };
        let x1 = coordinate("x1", 0.0, basis_x);
        let y1 = coordinate("y1", 0.0, basis_y);
        let x2 = coordinate("x2", if user_space { view_width } else { 1.0 }, basis_x);
        let y2 = coordinate("y2", 0.0, basis_y);
        let dx = x2 - x1;
        let dy = y2 - y1;
        let length = dx * dx + dy * dy;
        if length <= 1.0e-12 {
            return None;
        }
        let [box_x, box_y, box_width, box_height] = local_bounds;
        let parameter = |vx: f32, vy: f32| -> f32 {
            let local = inverse.apply([vx, vy]);
            let mut point = if user_space {
                local
            } else {
                [
                    (local[0] - box_x) / box_width,
                    (local[1] - box_y) / box_height,
                ]
            };
            point = gradient_inverse.apply(point);
            ((point[0] - x1) * dx + (point[1] - y1) * dy) / length
        };
        let t00 = parameter(0.0, 0.0);
        let t10 = parameter(1.0, 0.0);
        let t01 = parameter(0.0, 1.0);
        if !t00.is_finite() || !t10.is_finite() || !t01.is_finite() {
            return None;
        }
        Some(SvgGradient {
            a: t10 - t00,
            b: t01 - t00,
            c: t00,
            stops: self
                .stops
                .iter()
                .map(|(offset, color)| SvgStop {
                    offset: *offset,
                    color: *color,
                })
                .collect(),
        })
    }

    /// Returns the gradient parameter of a point in unit bounding-box space.
    fn parameter(&self, point: [f32; 2]) -> f32 {
        let Some(inverse) = self.matrix.inverse() else {
            return 0.0;
        };
        let local = inverse.apply(point);
        let number = |key: &str, default: f32| -> f32 {
            self.attrs.get(key).map_or(default, |value| {
                parse_length(value, 1.0, 16.0).unwrap_or(default)
            })
        };
        if self.radial {
            let cx = number("cx", 0.5);
            let cy = number("cy", 0.5);
            let r = number("r", 0.5).max(1.0e-6);
            ((local[0] - cx).powi(2) + (local[1] - cy).powi(2)).sqrt() / r
        } else {
            let x1 = number("x1", 0.0);
            let y1 = number("y1", 0.0);
            let x2 = number("x2", 1.0);
            let y2 = number("y2", 0.0);
            let dx = x2 - x1;
            let dy = y2 - y1;
            let length = dx * dx + dy * dy;
            if length <= 1.0e-12 {
                0.0
            } else {
                ((local[0] - x1) * dx + (local[1] - y1) * dy) / length
            }
        }
    }
}

/// Reads a paint value: `none`, a color, `currentColor`, or a `url()` with an
/// optional fallback color after it.
pub(super) fn parse_paint(text: &str, current: Option<[u8; 4]>) -> Option<[u8; 4]> {
    let text = text.trim();
    if text.eq_ignore_ascii_case("none") {
        return None;
    }
    if text.eq_ignore_ascii_case("currentcolor") {
        return current;
    }
    if text.len() >= 4 && text[..4].eq_ignore_ascii_case("url(") {
        let close = text.find(')')?;
        let fallback = text[close + 1..].trim();
        if fallback.is_empty() {
            return None;
        }
        return parse_paint(fallback, current);
    }
    color::parse(text)
}
