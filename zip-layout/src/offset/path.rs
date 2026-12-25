//! The polyline of a `path()` value of `offset-path`.
//!
//! Every drawing command is read: the lines `M`, `L`, `H`, `V` and `Z`, the
//! cubics `C` and `S`, the quadratics `Q` and `T`, and the elliptical arc `A`,
//! each in its absolute and its relative form. A curve is flattened into
//! sixteen short segments, which is the approximation the point and the
//! tangent come from. The arc is converted to its centre and radii and then
//! sampled the same way.
//!
//! A value this module cannot read gives nothing at all, never a partial path,
//! because a wrong path paints a wrong page.

use super::polyline::Polyline;

/// Number of segments a curve or an arc is flattened into.
const CURVE_STEPS: usize = 16;

/// Reads a `path("…")` into its polyline.
pub(super) fn polyline(text: &str) -> Option<Polyline> {
    let inner = text.trim().strip_prefix("path(")?.strip_suffix(')')?;
    let inner = inner
        .trim()
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
        .or_else(|| {
            inner
                .trim()
                .strip_prefix('\'')
                .and_then(|rest| rest.strip_suffix('\''))
        })
        .unwrap_or_else(|| inner.trim());
    let mut path = Polyline::new();
    let mut cursor = [0.0_f32, 0.0_f32];
    let mut start = cursor;
    let mut control: Option<[f32; 2]> = None;
    let mut current: Option<char> = None;
    let mut numbers: Vec<f32> = Vec::new();
    for token in tokens(inner)? {
        match token {
            Token::Command(command) => {
                if let Some(previous) = current {
                    run(
                        previous,
                        &numbers,
                        &mut cursor,
                        &mut start,
                        &mut control,
                        &mut path,
                    )?;
                }
                numbers.clear();
                current = Some(command);
            }
            Token::Number(number) => numbers.push(number),
        }
    }
    if let Some(previous) = current {
        run(
            previous,
            &numbers,
            &mut cursor,
            &mut start,
            &mut control,
            &mut path,
        )?;
    }
    path.is_usable().then_some(path)
}

/// One token of a path: a command letter or a number.
enum Token {
    /// A path command, as written: `M` is absolute and `m` is relative.
    Command(char),
    /// One number of the command.
    Number(f32),
}

/// Splits a path into commands and numbers.
fn tokens(text: &str) -> Option<Vec<Token>> {
    let mut result = Vec::new();
    let bytes = text.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        let byte = bytes[index];
        if byte.is_ascii_whitespace() || byte == b',' {
            index += 1;
        } else if byte.is_ascii_alphabetic() {
            // The case tells an absolute command from a relative one, so it is
            // kept here and read in `run`.
            result.push(Token::Command(byte as char));
            index += 1;
        } else {
            let start = index;
            if byte == b'-' || byte == b'+' {
                index += 1;
            }
            while index < bytes.len() && (bytes[index].is_ascii_digit() || bytes[index] == b'.') {
                index += 1;
            }
            let number = text.get(start..index)?.parse::<f32>().ok()?;
            result.push(Token::Number(number));
        }
    }
    Some(result)
}

/// Applies one command with its numbers.
fn run(
    command: char,
    numbers: &[f32],
    cursor: &mut [f32; 2],
    start: &mut [f32; 2],
    control: &mut Option<[f32; 2]>,
    path: &mut Polyline,
) -> Option<()> {
    let relative = command.is_ascii_lowercase();
    let command = command.to_ascii_uppercase();
    let origin = *cursor;
    let mut index = 0;
    match command {
        'M' => {
            let first = point(*numbers.first()?, *numbers.get(1)?, origin, relative);
            *cursor = first;
            *start = first;
            path.start(first[0], first[1]);
            index = 2;
            while index + 1 < numbers.len() {
                let next = point(numbers[index], numbers[index + 1], *cursor, relative);
                *cursor = next;
                path.line(next[0], next[1]);
                index += 2;
            }
            *control = None;
        }
        'L' | 'H' | 'V' => {
            while index < numbers.len() {
                let next = match command {
                    'H' => [
                        numbers[index] + if relative { cursor[0] } else { 0.0 },
                        cursor[1],
                    ],
                    'V' => [
                        cursor[0],
                        numbers[index] + if relative { cursor[1] } else { 0.0 },
                    ],
                    _ => point(numbers[index], *numbers.get(index + 1)?, *cursor, relative),
                };
                *cursor = next;
                path.line(next[0], next[1]);
                index += if command == 'L' { 2 } else { 1 };
            }
            *control = None;
        }
        'C' | 'S' | 'Q' | 'T' => {
            let size = if matches!(command, 'C' | 'S') { 6 } else { 4 };
            while index + size - 1 < numbers.len() {
                let mut values = [0.0_f32; 6];
                for (slot, number) in values.iter_mut().zip(&numbers[index..index + size]) {
                    *slot = *number;
                }
                let last = if matches!(command, 'C' | 'S') {
                    [values[4], values[5]]
                } else {
                    [values[2], values[3]]
                };
                let end = point(last[0], last[1], *cursor, relative);
                let reflected = control.and_then(|point| {
                    Some([2.0 * cursor[0] - point[0], 2.0 * cursor[1] - point[1]])
                });
                match command {
                    'C' | 'S' => {
                        let first = if command == 'C' || reflected.is_none() {
                            point(values[0], values[1], *cursor, relative)
                        } else {
                            reflected?
                        };
                        let second = point(values[2], values[3], *cursor, relative);
                        cubic(path, *cursor, first, second, end);
                        *control = Some(second);
                    }
                    _ => {
                        let first = if command == 'Q' || reflected.is_none() {
                            point(values[0], values[1], *cursor, relative)
                        } else {
                            reflected?
                        };
                        quadratic(path, *cursor, first, end);
                        *control = Some(first);
                    }
                }
                *cursor = end;
                index += size;
            }
        }
        'A' => {
            while index + 6 < numbers.len() {
                let radii = [numbers[index], numbers[index + 1]];
                let rotation = numbers[index + 2];
                let large = numbers[index + 3] != 0.0;
                let sweep = numbers[index + 4] != 0.0;
                let end = point(numbers[index + 5], numbers[index + 6], *cursor, relative);
                arc(path, *cursor, radii, rotation, large, sweep, end)?;
                *cursor = end;
                index += 7;
            }
            *control = None;
        }
        'Z' => {
            *cursor = *start;
            path.close();
            *control = None;
        }
        _ => return None,
    }
    Some(())
}

/// Returns one point of a command, relative to `origin` when it is relative.
fn point(x: f32, y: f32, origin: [f32; 2], relative: bool) -> [f32; 2] {
    if relative {
        [origin[0] + x, origin[1] + y]
    } else {
        [x, y]
    }
}

/// Appends the sixteen segments of a cubic Bézier.
fn cubic(path: &mut Polyline, from: [f32; 2], first: [f32; 2], second: [f32; 2], to: [f32; 2]) {
    for step in 1..=CURVE_STEPS {
        let t = step as f32 / CURVE_STEPS as f32;
        let (u, v) = (1.0 - t, t);
        let x = u * u * u * from[0]
            + 3.0 * u * u * v * first[0]
            + 3.0 * u * v * v * second[0]
            + v * v * v * to[0];
        let y = u * u * u * from[1]
            + 3.0 * u * u * v * first[1]
            + 3.0 * u * v * v * second[1]
            + v * v * v * to[1];
        let dx = 3.0 * u * u * (first[0] - from[0])
            + 6.0 * u * v * (second[0] - first[0])
            + 3.0 * v * v * (to[0] - second[0]);
        let dy = 3.0 * u * u * (first[1] - from[1])
            + 6.0 * u * v * (second[1] - first[1])
            + 3.0 * v * v * (to[1] - second[1]);
        append(path, x, y, dx, dy);
    }
}

/// Appends the sixteen segments of a quadratic Bézier.
fn quadratic(path: &mut Polyline, from: [f32; 2], control: [f32; 2], to: [f32; 2]) {
    for step in 1..=CURVE_STEPS {
        let t = step as f32 / CURVE_STEPS as f32;
        let (u, v) = (1.0 - t, t);
        let x = u * u * from[0] + 2.0 * u * v * control[0] + v * v * to[0];
        let y = u * u * from[1] + 2.0 * u * v * control[1] + v * v * to[1];
        let dx = 2.0 * u * (control[0] - from[0]) + 2.0 * v * (to[0] - control[0]);
        let dy = 2.0 * u * (control[1] - from[1]) + 2.0 * v * (to[1] - control[1]);
        append(path, x, y, dx, dy);
    }
}

/// Appends the segments of an elliptical arc, from its centre form.
///
/// A radius of zero is a straight line, and an arc whose endpoints coincide
/// draws nothing, both of which CSS says.
fn arc(
    path: &mut Polyline,
    from: [f32; 2],
    radii: [f32; 2],
    rotation: f32,
    large: bool,
    sweep: bool,
    to: [f32; 2],
) -> Option<()> {
    let (mut rx, mut ry) = (radii[0].abs(), radii[1].abs());
    if rx < 1.0e-6 || ry < 1.0e-6 {
        path.line(to[0], to[1]);
        return Some(());
    }
    if (from[0] - to[0]).abs() < 1.0e-6 && (from[1] - to[1]).abs() < 1.0e-6 {
        return Some(());
    }
    let radians = rotation.to_radians();
    let (sin, cos) = radians.sin_cos();
    let dx = (from[0] - to[0]) / 2.0;
    let dy = (from[1] - to[1]) / 2.0;
    let x1 = cos * dx + sin * dy;
    let y1 = -sin * dx + cos * dy;
    // Enlarge a radius that cannot span the two endpoints.
    let scale = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
    if scale > 1.0 {
        let factor = scale.sqrt();
        rx *= factor;
        ry *= factor;
    }
    let numerator = (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1).max(0.0);
    let denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;
    let mut coefficient = if denominator > 0.0 {
        (numerator / denominator).sqrt()
    } else {
        0.0
    };
    if large == sweep {
        coefficient = -coefficient;
    }
    let cx1 = coefficient * rx * y1 / ry;
    let cy1 = -coefficient * ry * x1 / rx;
    let centre = [
        cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2.0,
        sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2.0,
    ];
    let start = angle_of(x1 - cx1, y1 - cy1, rx, ry);
    let end = angle_of(-x1 - cx1, -y1 - cy1, rx, ry);
    let mut sweep_angle = end - start;
    if sweep && sweep_angle < 0.0 {
        sweep_angle += std::f32::consts::TAU;
    } else if !sweep && sweep_angle > 0.0 {
        sweep_angle -= std::f32::consts::TAU;
    }
    for step in 1..=CURVE_STEPS {
        let t = start + sweep_angle * step as f32 / CURVE_STEPS as f32;
        let (sin_t, cos_t) = t.sin_cos();
        let x = centre[0] + rx * cos_t * cos - ry * sin_t * sin;
        let y = centre[1] + rx * cos_t * sin + ry * sin_t * cos;
        let dx = -rx * sin_t * cos - ry * cos_t * sin;
        let dy = -rx * sin_t * sin + ry * cos_t * cos;
        append(path, x, y, dx, dy);
    }
    Some(())
}

/// Returns the parameter of one point on the unit circle of an arc.
fn angle_of(x: f32, y: f32, rx: f32, ry: f32) -> f32 {
    (x / rx).atan2(y / ry)
}

/// Appends one sampled point with the tangent of its direction.
fn append(path: &mut Polyline, x: f32, y: f32, dx: f32, dy: f32) {
    let angle = if dx.abs() < 1.0e-6 && dy.abs() < 1.0e-6 {
        0.0
    } else {
        dy.atan2(dx)
    };
    path.push(x, y, angle);
}
