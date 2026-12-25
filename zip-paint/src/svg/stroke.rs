//! Stroking of SVG paths: joins, caps and dashes.

use super::fill;
use crate::RgbaImage;
use zip_layout::{LineCap, LineJoin};

/// The paint and clip shared by every piece of one stroke.
#[derive(Clone, Copy)]
pub(super) struct StrokeStyle {
    /// The straight-alpha color.
    pub(super) color: [u8; 4],
    /// The stroke width in pixels.
    pub(super) width: f32,
    /// The clip rectangle, if any.
    pub(super) clip: Option<[f32; 4]>,
    /// The end shape of every open subpath.
    pub(super) cap: LineCap,
    /// The corner shape of every join.
    pub(super) join: LineJoin,
    /// The largest miter ratio before a join becomes a bevel.
    pub(super) miter_limit: f32,
}

/// Paints one stroke, splitting it into dashes when it has a dash pattern.
pub(super) fn stroke_path(
    image: &mut RgbaImage,
    subpaths: &[Vec<[f32; 2]>],
    closed_flags: &[bool],
    style: StrokeStyle,
    dashes: &[f32],
    dash_offset: f32,
) {
    for (index, subpath) in subpaths.iter().enumerate() {
        if subpath.len() < 2 {
            continue;
        }
        if dashes.is_empty() {
            let closed = closed_flags.get(index).copied().unwrap_or(false);
            let points = if closed && subpath.len() > 2 {
                &subpath[..subpath.len() - 1]
            } else {
                subpath.as_slice()
            };
            stroke_polyline(image, points, closed, style);
        } else {
            for piece in dash_pieces(subpath, dashes, dash_offset) {
                stroke_polyline(image, &piece, false, style);
            }
        }
    }
}

/// Paints a fill polygon for one stroke piece.
fn polygon(image: &mut RgbaImage, points: Vec<[f32; 2]>, color: [u8; 4], clip: Option<[f32; 4]>) {
    if points.len() >= 3 {
        fill(image, &[points], color, clip);
    }
}

/// Paints a round cap or join as a disk around a point.
fn disk(
    image: &mut RgbaImage,
    center: [f32; 2],
    radius: f32,
    color: [u8; 4],
    clip: Option<[f32; 4]>,
) {
    const STEPS: usize = 128;
    let mut points = Vec::with_capacity(STEPS);
    for step in 0..STEPS {
        let angle = std::f32::consts::TAU * step as f32 / STEPS as f32;
        points.push([
            center[0] + radius * angle.cos(),
            center[1] + radius * angle.sin(),
        ]);
    }
    polygon(image, points, color, clip);
}

/// Strokes one open or closed polyline with joins and caps.
fn stroke_polyline(image: &mut RgbaImage, input: &[[f32; 2]], closed: bool, style: StrokeStyle) {
    let StrokeStyle {
        color,
        width,
        clip,
        cap,
        join,
        miter_limit,
    } = style;
    let mut points: Vec<[f32; 2]> = Vec::with_capacity(input.len());
    for &point in input {
        if points
            .last()
            .is_none_or(|last| (last[0] - point[0]).hypot(last[1] - point[1]) > 1.0e-4)
        {
            points.push(point);
        }
    }
    if closed
        && points.len() > 1
        && (points[0][0] - points[points.len() - 1][0])
            .hypot(points[0][1] - points[points.len() - 1][1])
            <= 1.0e-4
    {
        points.pop();
    }
    let count = points.len();
    if count < 2 {
        return;
    }
    let half = width / 2.0;
    let segment_count = if closed { count } else { count - 1 };
    let mut segments: Vec<([f32; 2], [f32; 2])> = Vec::with_capacity(segment_count);
    for index in 0..segment_count {
        let from = points[index];
        let to = points[(index + 1) % count];
        let dx = to[0] - from[0];
        let dy = to[1] - from[1];
        let length = dx.hypot(dy);
        if length <= 1.0e-5 {
            continue;
        }
        segments.push((from, to));
        let nx = -dy / length * half;
        let ny = dx / length * half;
        polygon(
            image,
            vec![
                [from[0] + nx, from[1] + ny],
                [to[0] + nx, to[1] + ny],
                [to[0] - nx, to[1] - ny],
                [from[0] - nx, from[1] - ny],
            ],
            color,
            clip,
        );
    }
    if segments.is_empty() {
        return;
    }
    let indices: Vec<usize> = if closed {
        (0..count).collect()
    } else {
        (1..count.saturating_sub(1)).collect()
    };
    for index in indices {
        let prev = if index == 0 { count - 1 } else { index - 1 };
        let next = if index + 1 == count { 0 } else { index + 1 };
        let before = points[prev];
        let vertex = points[index];
        let after = points[next];
        let in_dx = vertex[0] - before[0];
        let in_dy = vertex[1] - before[1];
        let out_dx = after[0] - vertex[0];
        let out_dy = after[1] - vertex[1];
        let in_len = in_dx.hypot(in_dy);
        let out_len = out_dx.hypot(out_dy);
        if in_len <= 1.0e-5 || out_len <= 1.0e-5 {
            continue;
        }
        let cross = in_dx * out_dy - in_dy * out_dx;
        if cross.abs() <= 1.0e-5 * in_len * out_len {
            continue;
        }
        let side = if cross > 0.0 { -1.0 } else { 1.0 };
        let n0 = [side * -in_dy / in_len, side * in_dx / in_len];
        let n1 = [side * -out_dy / out_len, side * out_dx / out_len];
        let p0 = [vertex[0] + n0[0] * half, vertex[1] + n0[1] * half];
        let p1 = [vertex[0] + n1[0] * half, vertex[1] + n1[1] * half];
        match join {
            LineJoin::Round => disk(image, vertex, half, color, clip),
            LineJoin::Bevel => polygon(image, vec![vertex, p0, p1], color, clip),
            LineJoin::Miter => {
                let dot = n0[0] * n1[0] + n0[1] * n1[1];
                let denom = 1.0 + dot;
                if denom > 1.0e-4 {
                    let ratio = (2.0 / denom).sqrt();
                    if ratio <= miter_limit {
                        let miter = [
                            vertex[0] + (n0[0] + n1[0]) * half / denom,
                            vertex[1] + (n0[1] + n1[1]) * half / denom,
                        ];
                        polygon(image, vec![vertex, p0, miter, p1], color, clip);
                    } else {
                        polygon(image, vec![vertex, p0, p1], color, clip);
                    }
                } else {
                    polygon(image, vec![vertex, p0, p1], color, clip);
                }
            }
        }
    }
    if closed {
        return;
    }
    for (index, direction) in [(0_usize, 1_i32), (count - 1, -1_i32)] {
        let center = points[index];
        match cap {
            LineCap::Butt => {}
            LineCap::Round => disk(image, center, half, color, clip),
            LineCap::Square => {
                let neighbor = if direction > 0 {
                    points[1]
                } else {
                    points[count - 2]
                };
                let dx = neighbor[0] - center[0];
                let dy = neighbor[1] - center[1];
                let length = dx.hypot(dy);
                if length <= 1.0e-5 {
                    continue;
                }
                let ux = dx / length * half * f32::from(direction as i8);
                let uy = dy / length * half * f32::from(direction as i8);
                let nx = -uy;
                let ny = ux;
                polygon(
                    image,
                    vec![
                        [center[0] + nx, center[1] + ny],
                        [center[0] + nx + ux, center[1] + ny + uy],
                        [center[0] - nx + ux, center[1] - ny + uy],
                        [center[0] - nx, center[1] - ny],
                    ],
                    color,
                    clip,
                );
            }
        }
    }
}

/// Splits one polyline into the visible pieces of a dash pattern.
fn dash_pieces(subpath: &[[f32; 2]], pattern: &[f32], offset: f32) -> Vec<Vec<[f32; 2]>> {
    let period: f32 = pattern.iter().sum();
    if period <= 0.0 {
        return Vec::new();
    }
    let mut phase = offset.rem_euclid(period);
    let mut pattern_index = 0_usize;
    let mut remaining: f32;
    let mut guard = 0_usize;
    loop {
        let length = pattern[pattern_index];
        if phase < length {
            remaining = length - phase;
            break;
        }
        phase -= length;
        pattern_index = (pattern_index + 1) % pattern.len();
        guard += 1;
        if guard > pattern.len() * 2 {
            return Vec::new();
        }
    }
    let mut on = pattern_index % 2 == 0;
    let mut pieces = Vec::new();
    let mut current: Vec<[f32; 2]> = Vec::new();
    for pair in subpath.windows(2) {
        let from = pair[0];
        let to = pair[1];
        let dx = to[0] - from[0];
        let dy = to[1] - from[1];
        let length = dx.hypot(dy);
        if length <= 1.0e-5 {
            continue;
        }
        let mut along = 0.0_f32;
        let mut steps = 0_usize;
        while along < length - 1.0e-5 && steps < 100_000 {
            steps += 1;
            if remaining <= 1.0e-6 {
                let mut skip = 0_usize;
                loop {
                    pattern_index = (pattern_index + 1) % pattern.len();
                    on = pattern_index % 2 == 0;
                    remaining = pattern[pattern_index];
                    skip += 1;
                    if remaining > 1.0e-6 || skip > pattern.len() {
                        break;
                    }
                }
                if remaining <= 0.0 && skip > pattern.len() {
                    break;
                }
                if on && current.is_empty() {
                    current.push([from[0] + dx * along / length, from[1] + dy * along / length]);
                }
            }
            let take = remaining.min(length - along);
            let start_t = along / length;
            let end_t = (along + take) / length;
            let start = [from[0] + dx * start_t, from[1] + dy * start_t];
            let end = [from[0] + dx * end_t, from[1] + dy * end_t];
            if on {
                if current.is_empty() {
                    current.push(start);
                } else if let Some(last) = current.last()
                    && (last[0] - start[0]).hypot(last[1] - start[1]) > 1.0e-4
                {
                    current.push(start);
                }
                current.push(end);
            }
            along += take;
            remaining -= take;
            if remaining <= 1.0e-6 && on {
                if current.len() >= 2 {
                    pieces.push(std::mem::take(&mut current));
                } else {
                    current.clear();
                }
            }
        }
    }
    if on && current.len() >= 2 {
        pieces.push(current);
    }
    pieces
}
