//! Resolution of logical properties against a writing mode and direction.

use crate::property::PropertyId;
use crate::shorthand;

/// The writing mode and direction of one box, for logical property mapping.
#[derive(Clone, Copy, Debug)]
pub(super) struct LogicalAxes {
    /// True for a vertical writing mode.
    pub(super) vertical: bool,
    /// True for `vertical-rl`, false for `vertical-lr`; ignored when horizontal.
    pub(super) right_to_left_blocks: bool,
    /// True when the inline direction is right to left.
    pub(super) rtl: bool,
    /// True when vertical writing-mode logical mapping is enabled for the box.
    pub(super) vertical_ok: bool,
}

impl LogicalAxes {
    /// Maps an `inline-start` physical side name to its physical property.
    fn inline_start(self, start: PropertyId, end: PropertyId) -> PropertyId {
        if self.rtl { end } else { start }
    }
    /// Maps an `inline-end` physical side name to its physical property.
    fn inline_end(self, start: PropertyId, end: PropertyId) -> PropertyId {
        if self.rtl { start } else { end }
    }
    /// Maps a `block-start` physical property for the block axis.
    fn block_start(self, start: PropertyId, end: PropertyId) -> PropertyId {
        if self.vertical && self.right_to_left_blocks {
            end
        } else {
            start
        }
    }
    /// Maps a `block-end` physical property for the block axis.
    fn block_end(self, start: PropertyId, end: PropertyId) -> PropertyId {
        if self.vertical && self.right_to_left_blocks {
            start
        } else {
            end
        }
    }
}

/// Returns the physical property a logical longhand name maps to.
pub(super) fn longhand(name: &str, axes: LogicalAxes) -> Option<PropertyId> {
    if axes.vertical && !axes.vertical_ok {
        return None;
    }
    let lower = name.to_ascii_lowercase();
    let horizontal = !axes.vertical;
    match lower.as_str() {
        "inline-size" => Some(if horizontal {
            PropertyId::Width
        } else {
            PropertyId::Height
        }),
        "block-size" => Some(if horizontal {
            PropertyId::Height
        } else {
            PropertyId::Width
        }),
        "min-inline-size" => Some(if horizontal {
            PropertyId::MinWidth
        } else {
            PropertyId::MinHeight
        }),
        "min-block-size" => Some(if horizontal {
            PropertyId::MinHeight
        } else {
            PropertyId::MinWidth
        }),
        "max-inline-size" => Some(if horizontal {
            PropertyId::MaxWidth
        } else {
            PropertyId::MaxHeight
        }),
        "max-block-size" => Some(if horizontal {
            PropertyId::MaxHeight
        } else {
            PropertyId::MaxWidth
        }),
        "margin-inline-start" => Some(if horizontal {
            axes.inline_start(PropertyId::MarginLeft, PropertyId::MarginRight)
        } else {
            axes.inline_start(PropertyId::MarginTop, PropertyId::MarginBottom)
        }),
        "margin-inline-end" => Some(if horizontal {
            axes.inline_end(PropertyId::MarginLeft, PropertyId::MarginRight)
        } else {
            axes.inline_end(PropertyId::MarginTop, PropertyId::MarginBottom)
        }),
        "margin-block-start" => Some(if horizontal {
            PropertyId::MarginTop
        } else {
            axes.block_start(PropertyId::MarginLeft, PropertyId::MarginRight)
        }),
        "margin-block-end" => Some(if horizontal {
            PropertyId::MarginBottom
        } else {
            axes.block_end(PropertyId::MarginLeft, PropertyId::MarginRight)
        }),
        "padding-inline-start" => Some(if horizontal {
            axes.inline_start(PropertyId::PaddingLeft, PropertyId::PaddingRight)
        } else {
            axes.inline_start(PropertyId::PaddingTop, PropertyId::PaddingBottom)
        }),
        "padding-inline-end" => Some(if horizontal {
            axes.inline_end(PropertyId::PaddingLeft, PropertyId::PaddingRight)
        } else {
            axes.inline_end(PropertyId::PaddingTop, PropertyId::PaddingBottom)
        }),
        "padding-block-start" => Some(if horizontal {
            PropertyId::PaddingTop
        } else {
            axes.block_start(PropertyId::PaddingLeft, PropertyId::PaddingRight)
        }),
        "padding-block-end" => Some(if horizontal {
            PropertyId::PaddingBottom
        } else {
            axes.block_end(PropertyId::PaddingLeft, PropertyId::PaddingRight)
        }),
        "inset-inline-start" => Some(if horizontal {
            axes.inline_start(PropertyId::Left, PropertyId::Right)
        } else {
            axes.inline_start(PropertyId::Top, PropertyId::Bottom)
        }),
        "inset-inline-end" => Some(if horizontal {
            axes.inline_end(PropertyId::Left, PropertyId::Right)
        } else {
            axes.inline_end(PropertyId::Top, PropertyId::Bottom)
        }),
        "inset-block-start" => Some(if horizontal {
            PropertyId::Top
        } else {
            axes.block_start(PropertyId::Left, PropertyId::Right)
        }),
        "inset-block-end" => Some(if horizontal {
            PropertyId::Bottom
        } else {
            axes.block_end(PropertyId::Left, PropertyId::Right)
        }),
        _ => None,
    }
}

/// Expands a two-sided logical shorthand (`margin-inline`, `padding-block`, ...).
pub(super) fn shorthand<'v>(
    name: &str,
    value: &'v str,
    axes: LogicalAxes,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> Option<usize> {
    if axes.vertical && !axes.vertical_ok {
        return None;
    }
    let lower = name.to_ascii_lowercase();
    let (start, end, offset) = match lower.as_str() {
        "margin-inline" | "margin-block" | "padding-inline" | "padding-block" => {
            let mut parts = shorthand::words(value.trim());
            let first = parts.next()?;
            let second = parts.next();
            if parts.next().is_some() {
                return None;
            }
            let second = second.unwrap_or(first);
            let start_name = format!("{}-start", lower);
            let end_name = format!("{}-end", lower);
            let start = longhand(&start_name, axes)?;
            let end = longhand(&end_name, axes)?;
            (start, end, (first, second))
        }
        _ => return None,
    };
    add(start, offset.0, 0);
    add(end, offset.1, 1);
    Some(0)
}
