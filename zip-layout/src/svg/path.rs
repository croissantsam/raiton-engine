//! Path data reader for SVG layout.
//!
//! The reader flattens every curve and arc into straight segments. Each `M` or
//! `m` starts one subpath, and `Z` or `z` repeats the first point at the end so
//! the stroke closes the outline.
mod curves;
mod numbers;

/// One original path command endpoint, with its tangent directions.
pub(crate) struct Marker {
    /// The endpoint in user units.
    pub point: [f32; 2],
    /// Direction of travel into the point, when a segment ends there.
    pub in_tangent: Option<[f32; 2]>,
    /// Direction of travel out of the point, when a segment starts there.
    pub out_tangent: Option<[f32; 2]>,
}

/// One subpath of straight segments, with whether it ended in a close command.
pub(crate) struct Subpath {
    /// Points of the subpath. A closed subpath ends on its first point.
    pub points: Vec<[f32; 2]>,
    /// Original path command endpoints, without flattened curve steps.
    pub markers: Vec<Marker>,
    /// True when the subpath ended in `Z` or `z`.
    pub closed: bool,
}

/// Parses one `d` attribute into subpaths of straight segments.
pub(crate) fn parse_path(data: &str) -> Vec<Subpath> {
    let mut reader = Reader {
        bytes: data.as_bytes(),
        pos: 0,
        current: [0.0, 0.0],
        start: [0.0, 0.0],
        last_cubic: None,
        last_quad: None,
        bearing: 0.0,
        subpaths: Vec::new(),
        active: None,
        active_markers: None,
    };
    reader.run();
    reader.subpaths
}

struct Reader<'a> {
    bytes: &'a [u8],
    pos: usize,
    current: [f32; 2],
    start: [f32; 2],
    last_cubic: Option<[f32; 2]>,
    last_quad: Option<[f32; 2]>,
    bearing: f32,
    subpaths: Vec<Subpath>,
    active: Option<Vec<[f32; 2]>>,
    active_markers: Option<Vec<Marker>>,
}

impl Reader<'_> {
    fn run(&mut self) {
        let mut command = None;
        loop {
            self.skip_separators();
            if self.pos >= self.bytes.len() {
                break;
            }
            let byte = self.bytes[self.pos];
            if byte.is_ascii_alphabetic() {
                command = Some(byte);
                self.pos += 1;
            } else if command.is_none() {
                break;
            }
            let Some(active) = command else {
                break;
            };
            match active {
                b'M' | b'm' => {
                    if !self.finish_subpath() {
                        break;
                    }
                    let Some(x) = self.number() else {
                        break;
                    };
                    let Some(y) = self.number() else {
                        break;
                    };
                    let point = if active == b'm' {
                        [self.current[0] + x, self.current[1] + y]
                    } else {
                        [x, y]
                    };
                    self.current = point;
                    self.start = point;
                    self.active = Some(vec![point]);
                    self.active_markers = Some(vec![Marker {
                        point,
                        in_tangent: None,
                        out_tangent: None,
                    }]);
                    command = Some(if active == b'm' { b'l' } else { b'L' });
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'B' | b'b' => {
                    let Some(angle) = self.number() else {
                        break;
                    };
                    if active == b'b' {
                        self.bearing += angle;
                    } else {
                        self.bearing = angle;
                    }
                    self.last_cubic = None;
                    self.last_quad = None;
                    command = None;
                }
                b'Z' | b'z' => {
                    let has_segment = self.active.as_ref().is_some_and(|points| points.len() > 1);
                    let mut markers = self.active_markers.take().unwrap_or_default();
                    if has_segment && let Some(last) = markers.last() {
                        let direction =
                            [self.start[0] - last.point[0], self.start[1] - last.point[1]];
                        if let Some(first) = markers.first_mut()
                            && first.in_tangent.is_none()
                        {
                            first.in_tangent = Some(direction);
                        }
                        if let Some(last) = markers.last_mut()
                            && last.out_tangent.is_none()
                        {
                            last.out_tangent = Some(direction);
                        }
                        let first_out = markers.first().and_then(|first| first.out_tangent);
                        markers.push(Marker {
                            point: self.start,
                            in_tangent: Some(direction),
                            out_tangent: first_out,
                        });
                    }
                    if let Some(mut points) = self.active.take() {
                        if points.len() > 1 && points.last() != Some(&self.start) {
                            points.push(self.start);
                        }
                        self.subpaths.push(Subpath {
                            points,
                            markers,
                            closed: true,
                        });
                    }
                    self.current = self.start;
                    command = None;
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'L' | b'l' => {
                    let Some(x) = self.number() else {
                        break;
                    };
                    let Some(y) = self.number() else {
                        break;
                    };
                    let point = if active == b'l' {
                        [self.current[0] + x, self.current[1] + y]
                    } else {
                        [x, y]
                    };
                    let point = self.rotate_bearing(point);
                    self.line_to(point);
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'H' | b'h' => {
                    let Some(x) = self.number() else {
                        break;
                    };
                    let point = if active == b'h' {
                        [self.current[0] + x, self.current[1]]
                    } else {
                        [x, self.current[1]]
                    };
                    let point = self.rotate_bearing(point);
                    self.line_to(point);
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'V' | b'v' => {
                    let Some(y) = self.number() else {
                        break;
                    };
                    let point = if active == b'v' {
                        [self.current[0], self.current[1] + y]
                    } else {
                        [self.current[0], y]
                    };
                    let point = self.rotate_bearing(point);
                    self.line_to(point);
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'C' | b'c' => {
                    let Some(first) = self.pair(active == b'c') else {
                        break;
                    };
                    let Some(second) = self.pair(active == b'c') else {
                        break;
                    };
                    let Some(end) = self.pair(active == b'c') else {
                        break;
                    };
                    let (first, second, end) = (
                        self.rotate_bearing(first),
                        self.rotate_bearing(second),
                        self.rotate_bearing(end),
                    );
                    self.cubic_to(first, second, end);
                }
                b'S' | b's' => {
                    let Some(second) = self.pair(active == b's') else {
                        break;
                    };
                    let Some(end) = self.pair(active == b's') else {
                        break;
                    };
                    let first = self.last_cubic.unwrap_or(self.current);
                    let (second, end) = (self.rotate_bearing(second), self.rotate_bearing(end));
                    self.cubic_to(first, second, end);
                }
                b'Q' | b'q' => {
                    let Some(control) = self.pair(active == b'q') else {
                        break;
                    };
                    let Some(end) = self.pair(active == b'q') else {
                        break;
                    };
                    let (control, end) = (self.rotate_bearing(control), self.rotate_bearing(end));
                    self.quad_to(control, end);
                }
                b'T' | b't' => {
                    let Some(end) = self.pair(active == b't') else {
                        break;
                    };
                    let control = self.last_quad.unwrap_or(self.current);
                    let end = self.rotate_bearing(end);
                    self.quad_to(control, end);
                }
                b'A' | b'a' => {
                    let Some(rx) = self.number() else {
                        break;
                    };
                    let Some(ry) = self.number() else {
                        break;
                    };
                    let Some(rotation) = self.number() else {
                        break;
                    };
                    let Some(large) = self.flag() else {
                        break;
                    };
                    let Some(sweep) = self.flag() else {
                        break;
                    };
                    let Some(end) = self.pair(active == b'a') else {
                        break;
                    };
                    let end = self.rotate_bearing(end);
                    self.arc_to(rx, ry, rotation + self.bearing, large, sweep, end);
                }
                _ => break,
            }
        }
        self.finish_subpath();
    }
}
