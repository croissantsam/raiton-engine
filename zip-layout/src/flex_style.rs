//! Reading of the flex properties of the container and of one item.

use crate::*;
use zip_style::{ComputedStyle, PropertyId};

mod alignment;
mod rules;

pub(crate) use alignment::{Align, Justify, align, align_self, justify, resolve, share};
pub(crate) use rules::{GapRule, RuleInset, rule};

/// Reports whether direction runs from right to left.
pub(crate) fn rtl(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    })
}

/// The axis the items follow.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Axis {
    /// Left to right.
    Row,
    /// Right to left.
    RowReverse,
    /// Top to bottom.
    Column,
    /// Bottom to top.
    ColumnReverse,
}

/// Reports whether the writing mode of a box is vertical.
pub(crate) fn writing_vertical(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        let mode = style.get(PropertyId::WritingMode).trim();
        mode.eq_ignore_ascii_case("vertical-rl")
            || mode.eq_ignore_ascii_case("vertical-lr")
            || mode.eq_ignore_ascii_case("sideways-rl")
            || mode.eq_ignore_ascii_case("sideways-lr")
    })
}

/// Reports whether `flex-direction` names the inline axis (a row).
pub(crate) fn logical_row(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|style| {
        !style
            .get(PropertyId::FlexDirection)
            .trim()
            .to_ascii_lowercase()
            .starts_with("column")
    })
}

/// True when the writing mode places the block start on the right.
pub(crate) fn block_start_right(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        let mode = style.get(PropertyId::WritingMode).trim();
        mode.eq_ignore_ascii_case("vertical-rl") || mode.eq_ignore_ascii_case("sideways-rl")
    })
}

impl Axis {
    /// Reads `flex-direction` and maps it to the physical axis; an unknown
    /// value is `row`.
    pub(crate) fn read(style: Option<&ComputedStyle<'_>>) -> Self {
        let Some(style) = style else {
            return Self::Row;
        };
        let text = style.get(PropertyId::FlexDirection);
        let reversed =
            text.eq_ignore_ascii_case("row-reverse") || text.eq_ignore_ascii_case("column-reverse");
        let row = !text.trim().to_ascii_lowercase().starts_with("column");
        if writing_vertical(Some(style)) {
            let rtl_dir = rtl(Some(style));
            if row {
                if reversed ^ rtl_dir {
                    Self::ColumnReverse
                } else {
                    Self::Column
                }
            } else if block_start_right(Some(style)) ^ rtl_dir != reversed {
                Self::RowReverse
            } else {
                Self::Row
            }
        } else if reversed {
            if row {
                Self::RowReverse
            } else {
                Self::ColumnReverse
            }
        } else if row {
            Self::Row
        } else {
            Self::Column
        }
    }

    /// True when the main axis is horizontal.
    pub(crate) fn is_row(self) -> bool {
        matches!(self, Self::Row | Self::RowReverse)
    }

    /// True when the items are placed in the reverse direction.
    pub(crate) fn reversed(self) -> bool {
        matches!(self, Self::RowReverse | Self::ColumnReverse)
    }
}

/// Reports whether an alignment property carries the `safe` overflow keyword.
pub(crate) fn safe(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> bool {
    style.is_some_and(|style| {
        style
            .get(property)
            .split_whitespace()
            .any(|word| word.eq_ignore_ascii_case("safe"))
    })
}

/// Reads one gap property: `normal` or a length.
pub(crate) fn gap(
    style: Option<&ComputedStyle<'_>>,
    horizontal: bool,
    width: f32,
    height: Option<f32>,
) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let property = if horizontal {
        PropertyId::ColumnGap
    } else {
        PropertyId::RowGap
    };
    let base = if horizontal {
        width
    } else {
        height.unwrap_or(0.0)
    };
    length(Some(style), property)
        .and_then(|length| length.resolve(base))
        .map_or(0.0, |value| value.max(0.0))
}

/// Reads a non-negative number, such as `flex-grow` or `flex-shrink`.
///
/// A missing or invalid declaration, such as a negative factor, keeps the
/// initial `default` of the property.
pub(crate) fn number(style: Option<&ComputedStyle<'_>>, property: PropertyId, default: f32) -> f32 {
    let Some(style) = style else {
        return default;
    };
    let text = style.get(property).trim();
    let parsed = if let Some(inner) = text.strip_prefix("calc(").and_then(|t| t.strip_suffix(')')) {
        let inner = inner.trim();
        if inner.eq_ignore_ascii_case("infinity") {
            Some(f32::INFINITY)
        } else if inner.eq_ignore_ascii_case("-infinity") {
            Some(f32::NEG_INFINITY)
        } else {
            inner.parse::<f32>().ok()
        }
    } else if text.eq_ignore_ascii_case("infinity") {
        Some(f32::INFINITY)
    } else {
        text.parse::<f32>().ok()
    };
    parsed
        .filter(|value| !value.is_nan() && *value >= 0.0)
        .unwrap_or(default)
}

/// Returns the right margin of an item in CSS pixels.
pub(crate) fn right_margin(style: Option<&ComputedStyle<'_>>, base: f32) -> f32 {
    match length(style, PropertyId::MarginRight) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    }
}

/// Reads `flex-line-count`: the minimum number of balanced lines, when above
/// one. A `normal`, invalid or non-positive value gives `None`.
pub(crate) fn line_count(style: Option<&ComputedStyle<'_>>) -> Option<usize> {
    let value = style?
        .get(PropertyId::FlexLineCount)
        .trim()
        .parse::<usize>()
        .ok()?;
    (value > 1).then_some(value)
}

/// Reports whether the item is collapsed by `visibility: collapse`.
pub(crate) fn collapsed(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::Visibility)
            .eq_ignore_ascii_case("collapse")
    })
}

/// Reports whether the content of this box is a flex line.
pub(crate) fn is_flex(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let text = style.get(PropertyId::Display);
    text.eq_ignore_ascii_case("flex") || text.eq_ignore_ascii_case("inline-flex")
}

/// How `flex-wrap` breaks a row container into lines.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Wrap {
    /// True when the container can hold more than one line.
    lines: bool,
    /// True when the cross axis runs from the end to the start.
    reverse: bool,
    /// True when `balance` asks for lines of similar length.
    balance: bool,
}

impl Wrap {
    /// Reads `flex-wrap`; an unknown value is `nowrap`.
    pub(crate) fn read(style: Option<&ComputedStyle<'_>>) -> Self {
        let mut wrap = Self {
            lines: false,
            reverse: false,
            balance: false,
        };
        let Some(style) = style else {
            return wrap;
        };
        for token in style.get(PropertyId::FlexWrap).split_whitespace() {
            if token.eq_ignore_ascii_case("wrap") {
                wrap.lines = true;
            } else if token.eq_ignore_ascii_case("wrap-reverse") {
                wrap.lines = true;
                wrap.reverse = true;
            } else if token.eq_ignore_ascii_case("balance") {
                wrap.lines = true;
                wrap.balance = true;
            }
        }
        wrap
    }

    /// True when the container can hold more than one line.
    pub(crate) fn wraps(self) -> bool {
        self.lines
    }

    /// True when the cross axis runs from the end to the start.
    pub(crate) fn reversed(self) -> bool {
        self.reverse
    }

    /// True when `balance` asks for lines of similar length.
    pub(crate) fn balanced(self) -> bool {
        self.balance
    }
}

/// How `align-content` places the lines of a wrapping container.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Lines {
    /// Packed at the start of the cross axis.
    Start,
    /// Packed at the end of the cross axis.
    End,
    /// Packed in the middle of the cross axis.
    Center,
    /// Grown to fill the cross axis.
    Stretch,
    /// Equal space between the lines.
    Between,
    /// Equal space around each line.
    Around,
    /// Equal space around and between the lines.
    Evenly,
}

/// Reads `align-content`; `normal` stretches the lines.
pub(crate) fn lines(style: Option<&ComputedStyle<'_>>) -> Lines {
    let Some(style) = style else {
        return Lines::Stretch;
    };
    let declared = style.get(PropertyId::AlignContent);
    let words: Vec<&str> = declared.split_whitespace().collect();
    let text = words.last().copied().unwrap_or(declared);
    if text.eq_ignore_ascii_case("start")
        || text.eq_ignore_ascii_case("flex-start")
        || text.eq_ignore_ascii_case("flow-start")
    {
        Lines::Start
    } else if text.eq_ignore_ascii_case("end")
        || text.eq_ignore_ascii_case("flex-end")
        || text.eq_ignore_ascii_case("flow-end")
    {
        Lines::End
    } else if text.eq_ignore_ascii_case("center") {
        Lines::Center
    } else if text.eq_ignore_ascii_case("space-between") {
        Lines::Between
    } else if text.eq_ignore_ascii_case("space-around") {
        Lines::Around
    } else if text.eq_ignore_ascii_case("space-evenly") {
        Lines::Evenly
    } else {
        Lines::Stretch
    }
}

/// Returns the offset of the first line and the extra space between two lines.
pub(crate) fn line_share(align: Lines, free: f32, count: usize) -> (f32, f32) {
    let gaps = count.saturating_sub(1) as f32;
    match align {
        Lines::Start | Lines::Stretch => (0.0, 0.0),
        Lines::End => (free, 0.0),
        Lines::Center => (free / 2.0, 0.0),
        Lines::Between => (0.0, if gaps > 0.0 { free / gaps } else { 0.0 }),
        Lines::Around => {
            let unit = free / count as f32;
            (unit / 2.0, unit)
        }
        Lines::Evenly => {
            let unit = free / (count + 1) as f32;
            (unit, unit)
        }
    }
}
