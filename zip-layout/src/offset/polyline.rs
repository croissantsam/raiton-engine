//! A path as the list of its vertices, with its length and its tangents.
//!
//! Both readers of `offset-path` build this: a `path()` of drawing commands and
//! a basic shape. A path is a chain of straight segments here, so a curve is
//! flattened into short segments before it arrives. One vertex keeps the
//! distance from the start of the path and the tangent there, which is what
//! `offset-distance` and `offset-rotate: auto` need.

use super::Along;

/// One vertex of a path.
#[derive(Clone, Copy, Debug)]
pub(super) struct Step {
    /// Position across, from the start of the path.
    pub(super) x: f32,
    /// Position down.
    pub(super) y: f32,
    /// Tangent at that vertex, clockwise from the `x` axis.
    pub(super) angle: f32,
    /// Distance from the first vertex along the path.
    pub(super) length: f32,
}

/// A path: its vertices in order, and whether it returns to its first one.
#[derive(Clone, Debug, Default)]
pub(super) struct Polyline {
    /// The vertices, the first one included.
    steps: Vec<Step>,
    /// True when the path is a closed loop.
    closed: bool,
}

impl Polyline {
    /// Returns an empty path.
    pub(super) fn new() -> Self {
        Self::default()
    }

    /// Starts the path at one vertex, which carries no length.
    pub(super) fn start(&mut self, x: f32, y: f32) {
        let length = self.total();
        self.steps.push(Step {
            x,
            y,
            angle: 0.0,
            length,
        });
    }

    /// Adds one vertex after the last one, with the tangent of its segment.
    pub(super) fn line(&mut self, x: f32, y: f32) {
        let Some(previous) = self.steps.last().copied() else {
            self.start(x, y);
            return;
        };
        let (dx, dy) = (x - previous.x, y - previous.y);
        self.push(x, y, dy.atan2(dx));
    }

    /// Adds one vertex with an explicit tangent, which a curve uses.
    pub(super) fn push(&mut self, x: f32, y: f32, angle: f32) {
        let Some(previous) = self.steps.last().copied() else {
            self.start(x, y);
            return;
        };
        let (dx, dy) = (x - previous.x, y - previous.y);
        let length = previous.length + (dx * dx + dy * dy).sqrt();
        self.steps.push(Step {
            x,
            y,
            angle,
            length,
        });
    }

    /// Closes the path on its first vertex, when the last one is elsewhere.
    pub(super) fn close(&mut self) {
        let (Some(first), Some(last)) = (self.steps.first().copied(), self.steps.last()) else {
            return;
        };
        if (first.x - last.x).abs() > 1.0e-4 || (first.y - last.y).abs() > 1.0e-4 {
            self.line(first.x, first.y);
        }
        self.closed = true;
    }

    /// Returns the last vertex of the path, when it holds one.
    pub(super) fn last(&self) -> Option<[f32; 2]> {
        self.steps.last().map(|step| [step.x, step.y])
    }

    /// Returns the length of the whole path.
    pub(super) fn total(&self) -> f32 {
        self.steps.last().map_or(0.0, |step| step.length)
    }

    /// Reports whether the path is a closed loop.
    pub(super) fn is_closed(&self) -> bool {
        self.closed
    }

    /// Reports whether the path has a vertex at all.
    pub(super) fn is_usable(&self) -> bool {
        !self.steps.is_empty()
    }

    /// Returns the point at one distance from the start, with its tangent.
    ///
    /// A path of one vertex answers that vertex, which is what a zero length
    /// path means. The tangent of a vertex is the one its incoming segment
    /// carries, so a corner turns at the corner and not before it.
    pub(super) fn at(&self, travelled: f32) -> Option<Along> {
        let first = *self.steps.first()?;
        let mut previous = first;
        // The first vertex carries the tangent of the segment that leaves it,
        // so a distance of zero already turns a circle to its start direction.
        if let Some(next) = self.steps.get(1) {
            previous.angle = next.angle;
        }
        for step in self.steps.iter().skip(1) {
            if travelled <= step.length + 1.0e-4 {
                let span = step.length - previous.length;
                let share = if span > 0.0 {
                    ((travelled - previous.length) / span).clamp(0.0, 1.0)
                } else {
                    0.0
                };
                return Some(Along {
                    x: previous.x + (step.x - previous.x) * share,
                    y: previous.y + (step.y - previous.y) * share,
                    // A curve turns smoothly, so the angle between two vertices
                    // is the shortest way from one tangent to the next one.
                    angle: between(previous.angle, step.angle, share),
                });
            }
            previous = *step;
        }
        Some(Along {
            x: previous.x,
            y: previous.y,
            angle: previous.angle,
        })
    }
}

/// Returns the angle a `share` of the way from `from` to `to`, the short way.
///
/// A corner keeps the tangent of its own segment: only a small turn belongs to
/// a curve, where two neighbours are a fine step apart.
fn between(from: f32, to: f32, share: f32) -> f32 {
    let mut turn = (to - from).rem_euclid(std::f32::consts::TAU);
    if turn > std::f32::consts::PI {
        turn -= std::f32::consts::TAU;
    }
    if turn.abs() > 0.05 {
        return to;
    }
    from + turn * share
}
