//! Curve and arc flattening for the path reader.

use super::{Marker, Reader, Subpath};

impl Reader<'_> {
    pub(super) fn rotate_bearing(&self, point: [f32; 2]) -> [f32; 2] {
        if self.bearing == 0.0 {
            return point;
        }
        let angle = self.bearing.to_radians();
        let (sin, cos) = angle.sin_cos();
        let dx = point[0] - self.current[0];
        let dy = point[1] - self.current[1];
        [
            self.current[0] + cos * dx - sin * dy,
            self.current[1] + sin * dx + cos * dy,
        ]
    }

    pub(super) fn finish_subpath(&mut self) -> bool {
        if let Some(points) = self.active.take() {
            if points.len() > 1 {
                let markers = self.active_markers.take().unwrap_or_default();
                self.subpaths.push(Subpath {
                    points,
                    markers,
                    closed: false,
                });
                self.active = Some(Vec::new());
                self.active_markers = Some(Vec::new());
            } else {
                self.active = Some(points);
            }
        }
        true
    }

    pub(super) fn line_to(&mut self, point: [f32; 2]) {
        let start = self.current;
        if self.active.is_none() {
            self.active = Some(vec![self.current]);
            self.active_markers = Some(vec![Marker {
                point: self.current,
                in_tangent: None,
                out_tangent: None,
            }]);
        }
        if let Some(points) = self.active.as_mut() {
            points.push(point);
        }
        let tangent = [point[0] - start[0], point[1] - start[1]];
        self.push_marker(point, tangent, tangent);
    }

    pub(super) fn curve_point(&mut self, point: [f32; 2]) {
        if self.active.is_none() {
            self.active = Some(vec![self.current]);
            self.active_markers = Some(vec![Marker {
                point: self.current,
                in_tangent: None,
                out_tangent: None,
            }]);
        }
        if let Some(points) = self.active.as_mut() {
            points.push(point);
        }
    }

    pub(super) fn push_marker(
        &mut self,
        point: [f32; 2],
        out_tangent: [f32; 2],
        in_tangent: [f32; 2],
    ) {
        if let Some(markers) = self.active_markers.as_mut() {
            if let Some(last) = markers.last_mut()
                && last.out_tangent.is_none()
            {
                last.out_tangent = Some(out_tangent);
            }
            markers.push(Marker {
                point,
                in_tangent: Some(in_tangent),
                out_tangent: None,
            });
        }
        self.current = point;
    }

    pub(super) fn cubic_to(&mut self, first: [f32; 2], second: [f32; 2], end: [f32; 2]) {
        let start = self.current;
        for step in 1..=24 {
            let t = step as f32 / 24.0;
            let inverse = 1.0 - t;
            let x = inverse * inverse * inverse * start[0]
                + 3.0 * inverse * inverse * t * first[0]
                + 3.0 * inverse * t * t * second[0]
                + t * t * t * end[0];
            let y = inverse * inverse * inverse * start[1]
                + 3.0 * inverse * inverse * t * first[1]
                + 3.0 * inverse * t * t * second[1]
                + t * t * t * end[1];
            self.curve_point([x, y]);
        }
        let out_tangent = [first[0] - start[0], first[1] - start[1]];
        let in_tangent = [end[0] - second[0], end[1] - second[1]];
        self.push_marker(end, out_tangent, in_tangent);
        let reflected = [2.0 * end[0] - second[0], 2.0 * end[1] - second[1]];
        self.last_cubic = Some(reflected);
        self.last_quad = None;
    }

    pub(super) fn quad_to(&mut self, control: [f32; 2], end: [f32; 2]) {
        let start = self.current;
        for step in 1..=20 {
            let t = step as f32 / 20.0;
            let inverse = 1.0 - t;
            let x = inverse * inverse * start[0] + 2.0 * inverse * t * control[0] + t * t * end[0];
            let y = inverse * inverse * start[1] + 2.0 * inverse * t * control[1] + t * t * end[1];
            self.curve_point([x, y]);
        }
        let out_tangent = [control[0] - start[0], control[1] - start[1]];
        let in_tangent = [end[0] - control[0], end[1] - control[1]];
        self.push_marker(end, out_tangent, in_tangent);
        let reflected = [2.0 * end[0] - control[0], 2.0 * end[1] - control[1]];
        self.last_quad = Some(reflected);
        self.last_cubic = None;
    }

    pub(super) fn arc_to(
        &mut self,
        rx: f32,
        ry: f32,
        rotation: f32,
        large: bool,
        sweep: bool,
        end: [f32; 2],
    ) {
        let start = self.current;
        self.last_cubic = None;
        self.last_quad = None;
        if (start[0] - end[0]).abs() < f32::EPSILON && (start[1] - end[1]).abs() < f32::EPSILON {
            return;
        }
        let mut rx = rx.abs();
        let mut ry = ry.abs();
        if rx < f32::EPSILON || ry < f32::EPSILON {
            self.curve_point(end);
            return;
        }
        let angle = rotation.to_radians();
        let cos = angle.cos();
        let sin = angle.sin();
        let dx = (start[0] - end[0]) / 2.0;
        let dy = (start[1] - end[1]) / 2.0;
        let x1 = cos * dx + sin * dy;
        let y1 = -sin * dx + cos * dy;
        let lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
        if lambda > 1.0 {
            let factor = lambda.sqrt();
            rx *= factor;
            ry *= factor;
        }
        let numerator = (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1).max(0.0);
        let denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;
        let coefficient = if denominator == 0.0 {
            0.0
        } else {
            (numerator / denominator).sqrt()
        };
        let coefficient = if large == sweep {
            -coefficient
        } else {
            coefficient
        };
        let cx1 = coefficient * (rx * y1 / ry);
        let cy1 = coefficient * (-ry * x1 / rx);
        let cx = cos * cx1 - sin * cy1 + (start[0] + end[0]) / 2.0;
        let cy = sin * cx1 + cos * cy1 + (start[1] + end[1]) / 2.0;
        let ux = (x1 - cx1) / rx;
        let uy = (y1 - cy1) / ry;
        let vx = (-x1 - cx1) / rx;
        let vy = (-y1 - cy1) / ry;
        let start_angle = uy.atan2(ux);
        let mut delta = (ux * vy - uy * vx).atan2(ux * vx + uy * vy);
        if !sweep && delta > 0.0 {
            delta -= std::f32::consts::TAU;
        } else if sweep && delta < 0.0 {
            delta += std::f32::consts::TAU;
        }
        let segments = 64;
        for step in 1..=segments {
            let t = start_angle + delta * step as f32 / segments as f32;
            let px = rx * t.cos();
            let py = ry * t.sin();
            let x = cos * px - sin * py + cx;
            let y = sin * px + cos * py + cy;
            self.curve_point([x, y]);
        }
        let direction = delta.signum();
        let derivative = |t: f32| -> [f32; 2] {
            let px = -rx * t.sin();
            let py = ry * t.cos();
            [
                (cos * px - sin * py) * direction,
                (sin * px + cos * py) * direction,
            ]
        };
        let out_tangent = derivative(start_angle);
        let in_tangent = derivative(start_angle + delta);
        self.push_marker(end, out_tangent, in_tangent);
    }
}
