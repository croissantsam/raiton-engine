//! Basic shape readers: rect, circle, ellipse, line, polyline, polygon and path.

use super::super::Walker;
use super::super::length::{Matrix, parse_numbers};
use super::super::path::parse_path;
use super::super::values::property;
use std::collections::HashMap;

/// The centre and radii of an ellipse in SVG user units.
#[derive(Clone, Copy)]
struct Ellipse {
    /// Horizontal centre.
    cx: f32,
    /// Vertical centre.
    cy: f32,
    /// Horizontal radius.
    rx: f32,
    /// Vertical radius.
    ry: f32,
}

impl Walker<'_> {
    pub(super) fn rect(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let x = property(style, "x", self.view_width, font).unwrap_or(0.0);
        let y = property(style, "y", self.view_height, font).unwrap_or(0.0);
        let width = property(style, "width", self.view_width, font).unwrap_or(0.0);
        let height = property(style, "height", self.view_height, font).unwrap_or(0.0);
        if width <= 0.0 || height <= 0.0 {
            return;
        }
        let rx = property(style, "rx", self.view_width, font).filter(|value| *value >= 0.0);
        let ry = property(style, "ry", self.view_height, font).filter(|value| *value >= 0.0);
        let (mut rx, mut ry) = match (rx, ry) {
            (Some(rx), Some(ry)) => (rx, ry),
            (Some(rx), None) => (rx, rx),
            (None, Some(ry)) => (ry, ry),
            (None, None) => (0.0, 0.0),
        };
        rx = rx.min(width / 2.0);
        ry = ry.min(height / 2.0);
        if rx <= 0.0 || ry <= 0.0 {
            rx = 0.0;
            ry = 0.0;
        }
        let mut points = Vec::new();
        if rx <= 0.0 || ry <= 0.0 {
            points.extend([
                [x, y],
                [x + width, y],
                [x + width, y + height],
                [x, y + height],
                [x, y],
            ]);
        } else {
            let corners = [
                (x + width - rx, y + ry, -90.0_f32, 0.0_f32),
                (x + width - rx, y + height - ry, 0.0, 90.0),
                (x + rx, y + height - ry, 90.0, 180.0),
                (x + rx, y + ry, 180.0, 270.0),
            ];
            for (cx, cy, from, to) in corners {
                for step in 0..=16 {
                    let angle = (from + (to - from) * step as f32 / 16.0).to_radians();
                    points.push([cx + rx * angle.cos(), cy + ry * angle.sin()]);
                }
            }
            points.push(points[0]);
        }
        let marker_points = points.clone();
        self.push(vec![(points, true)], style, font, matrix);
        self.draw_markers(&marker_points, true, &[], style, font, matrix);
    }

    pub(super) fn circle(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let cx = property(style, "cx", self.view_width, font).unwrap_or(0.0);
        let cy = property(style, "cy", self.view_height, font).unwrap_or(0.0);
        let r = property(style, "r", self.diagonal, font).unwrap_or(0.0);
        if r <= 0.0 {
            return;
        }
        self.ellipse_outline(
            Ellipse {
                cx,
                cy,
                rx: r,
                ry: r,
            },
            style,
            font,
            matrix,
        );
    }

    pub(super) fn ellipse(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let cx = property(style, "cx", self.view_width, font).unwrap_or(0.0);
        let cy = property(style, "cy", self.view_height, font).unwrap_or(0.0);
        let rx = property(style, "rx", self.view_width, font).filter(|value| *value >= 0.0);
        let ry = property(style, "ry", self.view_height, font).filter(|value| *value >= 0.0);
        let (rx, ry) = match (rx, ry) {
            (Some(rx), Some(ry)) => (rx, ry),
            (Some(rx), None) => (rx, rx),
            (None, Some(ry)) => (ry, ry),
            (None, None) => return,
        };
        if rx <= 0.0 || ry <= 0.0 {
            return;
        }
        self.ellipse_outline(Ellipse { cx, cy, rx, ry }, style, font, matrix);
    }

    fn ellipse_outline(
        &mut self,
        ellipse: Ellipse,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let Ellipse { cx, cy, rx, ry } = ellipse;
        let mut points = Vec::with_capacity(130);
        points.push([cx + rx, cy]);
        for half in 0..2 {
            for step in 1..=64 {
                let angle =
                    half as f32 * std::f32::consts::PI + std::f32::consts::PI * step as f32 / 64.0;
                points.push([cx + rx * angle.cos(), cy + ry * angle.sin()]);
            }
        }
        self.push(vec![(points, true)], style, font, matrix);
    }

    pub(super) fn line(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let x1 = property(style, "x1", self.view_width, font).unwrap_or(0.0);
        let y1 = property(style, "y1", self.view_height, font).unwrap_or(0.0);
        let x2 = property(style, "x2", self.view_width, font).unwrap_or(0.0);
        let y2 = property(style, "y2", self.view_height, font).unwrap_or(0.0);
        let points = vec![[x1, y1], [x2, y2]];
        let marker_points = points.clone();
        self.push(vec![(points, false)], style, font, matrix);
        self.draw_markers(&marker_points, false, &[], style, font, matrix);
    }

    pub(super) fn polyline(
        &mut self,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
        closed: bool,
    ) {
        let Some(text) = style.get("points") else {
            return;
        };
        let numbers = parse_numbers(text);
        let mut points: Vec<[f32; 2]> = numbers
            .chunks_exact(2)
            .map(|pair| [pair[0], pair[1]])
            .collect();
        if points.len() < 2 {
            return;
        }
        let marker_points = points.clone();
        if closed {
            points.push(points[0]);
        }
        self.push(vec![(points, closed)], style, font, matrix);
        self.draw_markers(&marker_points, closed, &[], style, font, matrix);
    }

    pub(super) fn path(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let Some(raw_data) = style.get("d") else {
            return;
        };
        let data = raw_data.trim();
        let data =
            if data.len() >= 5 && data[..5].eq_ignore_ascii_case("path(") && data.ends_with(')') {
                let inner = data[5..data.len() - 1].trim();
                inner
                    .strip_prefix('"')
                    .and_then(|rest| rest.strip_suffix('"'))
                    .or_else(|| {
                        inner
                            .strip_prefix('\'')
                            .and_then(|rest| rest.strip_suffix('\''))
                    })
                    .unwrap_or(inner)
            } else {
                data
            };
        if data.eq_ignore_ascii_case("none") {
            return;
        }
        let parsed = parse_path(data);
        if parsed.is_empty() {
            return;
        }
        let subpaths: Vec<(Vec<[f32; 2]>, bool)> = parsed
            .iter()
            .map(|subpath| (subpath.points.clone(), subpath.closed))
            .collect();
        let mut marker_points = Vec::new();
        let mut marker_tangents = Vec::new();
        for subpath in &parsed {
            for marker in &subpath.markers {
                marker_points.push(marker.point);
                marker_tangents.push((marker.in_tangent, marker.out_tangent));
            }
        }
        self.push(subpaths, style, font, matrix);
        self.draw_markers(&marker_points, false, &marker_tangents, style, font, matrix);
    }
}
