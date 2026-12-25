//! Placement of block children into the fragments of a multi-column container.
//!
//! Each child is either placed whole in one fragment or cut across several
//! fragments. A forced break moves the next child to a new fragment. A break
//! before or after an `avoid` value moves the break to the nearest allowed
//! boundary earlier in the container.

use zip_dom::NodeId;
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// How a `break-before` or `break-after` value constrains a break.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Break {
    /// A break here is allowed.
    Auto,
    /// A break here is not allowed when another place exists.
    Avoid,
    /// A break here is required.
    Forced,
}

/// One block child of the container in the content stream.
#[derive(Clone, Copy, Debug)]
pub(super) struct Span {
    /// First box index of the child.
    pub(super) box_start: usize,
    /// One past the last box index of the child.
    pub(super) box_end: usize,
    /// First run index of the child.
    pub(super) run_start: usize,
    /// One past the last run index of the child.
    pub(super) run_end: usize,
    /// First rule index of the child.
    pub(super) rule_start: usize,
    /// One past the last rule index of the child.
    pub(super) rule_end: usize,
    /// Top border edge of the child, in stream coordinates.
    pub(super) top: f32,
    /// Border-box height of the child.
    pub(super) height: f32,
    /// Constraint on a break before the child.
    pub(super) before: Break,
    /// Constraint on a break after the child.
    pub(super) after: Break,
    /// True when the child avoids a break inside it.
    pub(super) avoid_inside: bool,
    /// True when the child cannot be split by a fragment boundary at all.
    pub(super) monolithic: bool,
    /// True when the child has content that a break can separate.
    pub(super) splittable: bool,
}

/// One piece of a child in one fragment.
#[derive(Clone, Copy, Debug)]
pub(super) struct Piece {
    /// Fragment index the piece goes to.
    pub(super) fragment: usize,
    /// Top of the piece inside the fragment, from the content top.
    pub(super) dest: f32,
    /// Start of the source range, from the child border top.
    pub(super) source_start: f32,
    /// End of the source range, from the child border top.
    pub(super) source_end: f32,
}

/// Reads the break constraint of one style value.
fn constraint(styles: &ComputedStyles<'_>, node: NodeId, property: PropertyId) -> Break {
    let Some(style) = styles.get(node) else {
        return Break::Auto;
    };
    let value = style.get(property).trim();
    if value.starts_with("avoid") {
        Break::Avoid
    } else if value.is_empty() || value.eq_ignore_ascii_case("auto") {
        Break::Auto
    } else {
        Break::Forced
    }
}

/// Reports whether a child sets a break property to a non-auto value.
pub(super) fn constrained(styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    constraint(styles, node, PropertyId::BreakBefore) != Break::Auto
        || constraint(styles, node, PropertyId::BreakAfter) != Break::Auto
        || constraint(styles, node, PropertyId::BreakInside) != Break::Auto
}

/// Reads the break values, the avoid flag and the monolithic flag of one child.
pub(super) fn span_breaks(styles: &ComputedStyles<'_>, node: NodeId) -> (Break, Break, bool, bool) {
    let before = constraint(styles, node, PropertyId::BreakBefore);
    let after = constraint(styles, node, PropertyId::BreakAfter);
    let inside = constraint(styles, node, PropertyId::BreakInside);
    let is_monolithic = monolithic(styles.get(node));
    let avoid_inside = inside == Break::Avoid;
    (before, after, avoid_inside, is_monolithic)
}

/// Reports whether a box cannot be split by a fragment boundary.
fn monolithic(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let value = style.get(PropertyId::Display);
    value.eq_ignore_ascii_case("inline-block")
        || value.eq_ignore_ascii_case("inline-table")
        || value.eq_ignore_ascii_case("table")
        || value.eq_ignore_ascii_case("inline-flex")
        || value.eq_ignore_ascii_case("inline-grid")
}

/// Places every child into fragments and returns the pieces of each child.
///
/// `limit` is the height of one fragment. A child with `break-inside: avoid`
/// moves whole to the next fragment when it does not fit. A child that avoids
/// a break before it pulls earlier children to the next fragment until the
/// break is allowed. Other children are cut across fragments.
pub(super) fn place(spans: &[Span], limit: f32, fragments: &mut usize) -> Vec<Vec<Piece>> {
    let limit = limit.max(1.0);
    let mut out: Vec<Vec<Piece>> = vec![Vec::new(); spans.len()];
    let mut fragment = 0usize;
    let mut fill = 0.0f32;
    let mut index = 0usize;
    let mut first_in_fragment = 0usize;
    while index < spans.len() {
        let span = spans[index];
        if span.before == Break::Forced && fill > 0.0 {
            fragment += 1;
            fill = 0.0;
        }
        let height = span.height.max(0.0);
        if fill + height <= limit + 0.01 {
            out[index].push(Piece {
                fragment,
                dest: fill,
                source_start: 0.0,
                source_end: height,
            });
            fill += height;
            index += 1;
            if span.after == Break::Forced {
                fragment += 1;
                fill = 0.0;
            }
            continue;
        }
        // An `avoid` inside a box is best-effort: a box that avoids a break
        // and is taller than a fragment must still split. A monolithic box
        // (inline-block, table) never splits and grows its fragment instead.
        let avoid_inside =
            span.monolithic || (span.height <= limit && (span.avoid_inside || !span.splittable));
        if avoid_inside {
            let allowed_here = index == 0
                || (span.before != Break::Avoid && spans[index - 1].after != Break::Avoid);
            if allowed_here {
                if fill > 0.0 {
                    fragment += 1;
                    fill = 0.0;
                    first_in_fragment = index;
                    continue;
                }
                // It avoids breaks and is taller than a fragment: it stays
                // whole in this fragment and the column grows to hold it.
                out[index].push(Piece {
                    fragment,
                    dest: 0.0,
                    source_start: 0.0,
                    source_end: height,
                });
                fill = height;
                index += 1;
            } else if let Some(start) = fragment_start_allowed(spans, index)
                && start > first_in_fragment
            {
                for slot in &mut out[start..index] {
                    slot.clear();
                }
                fragment += 1;
                fill = 0.0;
                first_in_fragment = start;
                index = start;
                continue;
            } else {
                // No allowed boundary is left: keep the child in this
                // fragment and let the column grow to hold it.
                out[index].push(Piece {
                    fragment,
                    dest: fill,
                    source_start: 0.0,
                    source_end: height,
                });
                fill += height;
                index += 1;
            }
        } else {
            // An allowed break inside: cut the child at fragment boundaries.
            split(&span, limit, &mut fragment, &mut fill, &mut out[index]);
            index += 1;
        }
        if span.after == Break::Forced {
            fragment += 1;
            fill = 0.0;
        }
    }
    *fragments = (*fragments).max(fragment + 1);
    out
}

/// Returns the index where a group ending before `end` may start a fragment.
///
/// `None` means no earlier boundary is allowed.
fn fragment_start_allowed(spans: &[Span], end: usize) -> Option<usize> {
    let mut start = end;
    while start > 0 {
        if spans[start].before != Break::Avoid && spans[start - 1].after != Break::Avoid {
            return Some(start);
        }
        start -= 1;
    }
    if end > 0 && spans[0].after != Break::Avoid {
        return Some(0);
    }
    None
}

/// Cuts one child across fragments starting at the current fill.
fn split(span: &Span, limit: f32, fragment: &mut usize, fill: &mut f32, pieces: &mut Vec<Piece>) {
    let mut offset = 0.0f32;
    let height = span.height.max(0.0);
    while offset < height - 0.01 {
        let capacity = (limit - *fill).max(0.0);
        if capacity <= 0.01 {
            *fragment += 1;
            *fill = 0.0;
            continue;
        }
        let take = (height - offset).min(capacity);
        pieces.push(Piece {
            fragment: *fragment,
            dest: *fill,
            source_start: offset,
            source_end: offset + take,
        });
        offset += take;
        *fill += take;
        if offset < height - 0.01 {
            *fragment += 1;
            *fill = 0.0;
        }
    }
}
