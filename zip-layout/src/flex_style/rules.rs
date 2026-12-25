//! The gap rule properties of a flex container.

use crate::*;
use zip_style::{ComputedStyle, PropertyId};

/// One inset value of a gap rule.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum RuleInset {
    /// A fixed length in CSS pixels.
    Fixed(f32),
    /// A fraction of the perpendicular gap size at a junction.
    Percent(f32),
    /// The rule joins the perpendicular rule at a junction.
    OverlapJoin,
}

impl RuleInset {
    /// Resolves the inset in pixels against the perpendicular gap size.
    pub(crate) fn resolve(self, gap: Option<f32>) -> f32 {
        match self {
            Self::Fixed(value) => value,
            Self::Percent(fraction) => gap.map_or(0.0, |size| fraction * size),
            Self::OverlapJoin => 0.0,
        }
    }
}

/// The rule painted in the gaps of one axis of a flex container.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct GapRule {
    /// Thicknesses of the line, in CSS pixels, in assignment order.
    pub(crate) widths: Vec<f32>,
    /// Colors of the fixed list, as 8-bit sRGB with straight alpha.
    pub(crate) colors: Vec<[u8; 4]>,
    /// Colors of the `repeat(auto, ...)` list, when one is declared.
    pub(crate) auto_colors: Vec<[u8; 4]>,
    /// Number of fixed colors before the `repeat(auto, ...)` list.
    pub(crate) auto_at: usize,
    /// Style of the line.
    pub(crate) style: BorderStyle,
    /// True when `rule-break` is `intersection`.
    pub(crate) break_intersection: bool,
    /// Inset at the start cap endpoint.
    pub(crate) cap_start: RuleInset,
    /// Inset at the end cap endpoint.
    pub(crate) cap_end: RuleInset,
    /// Inset at the start junction endpoint.
    pub(crate) junction_start: RuleInset,
    /// Inset at the end junction endpoint.
    pub(crate) junction_end: RuleInset,
}

impl GapRule {
    /// Returns the thickness assigned to one gap of the list.
    pub(crate) fn width_for(&self, index: usize, _total: usize) -> f32 {
        self.widths[index % self.widths.len().max(1)]
    }

    /// Returns the color assigned to one gap of the list.
    pub(crate) fn color_for(&self, index: usize, total: usize) -> [u8; 4] {
        let fixed = &self.colors;
        let auto_colors = &self.auto_colors;
        if auto_colors.is_empty() {
            return fixed[index % fixed.len().max(1)];
        }
        if fixed.is_empty() {
            return auto_colors[index % auto_colors.len()];
        }
        let lead = self.auto_at.min(fixed.len());
        let trail = fixed.len() - lead;
        if total <= fixed.len() {
            return fixed[index.min(fixed.len() - 1)];
        }
        let auto_len = total - fixed.len();
        if index < lead {
            return fixed[index];
        }
        if index < lead + auto_len {
            return auto_colors[(index - lead) % auto_colors.len()];
        }
        if trail == 0 {
            return fixed[lead.saturating_sub(1)];
        }
        fixed[lead + (index - lead - auto_len) % trail]
    }

    /// Reports whether the rule joins the perpendicular rules at junctions.
    pub(crate) fn overlap_join(&self) -> bool {
        self.junction_start == RuleInset::OverlapJoin || self.junction_end == RuleInset::OverlapJoin
    }
}

/// Reads the gap rule of one axis: `row-rule-*` between lines when `horizontal`
/// is true, `column-rule-*` between items otherwise.
///
/// The axis-specific properties win when the cascade knows them, and the shared
/// `rule-*` properties are the fallback. A rule whose style is `none`, whose
/// width is zero or whose color does not parse paints nothing.
pub(crate) fn rule(style: Option<&ComputedStyle<'_>>, horizontal: bool) -> Option<GapRule> {
    let style = style?;
    let (width_name, style_name, color_name) = if horizontal {
        ("row-rule-width", "row-rule-style", "row-rule-color")
    } else {
        (
            "column-rule-width",
            "column-rule-style",
            "column-rule-color",
        )
    };
    let named = |name: &str, fallback: PropertyId| PropertyId::from_name(name).unwrap_or(fallback);
    let width_property = named(width_name, PropertyId::RuleWidth);
    let style_property = named(style_name, PropertyId::RuleStyle);
    let color_property = named(color_name, PropertyId::RuleColor);
    let axis_or = |property: PropertyId, shared: PropertyId| {
        let value = style.get(property);
        if value == property.initial() {
            style.get(shared)
        } else {
            value
        }
    };
    let kind = rule_kind(axis_or(style_property, PropertyId::RuleStyle));
    if kind == BorderStyle::None {
        return None;
    }
    let widths = width_list(axis_or(width_property, PropertyId::RuleWidth));
    if widths.is_empty() {
        return None;
    }
    let current = crate::color::parse(style.get(PropertyId::Color));
    let declared = axis_or(color_property, PropertyId::RuleColor);
    let (colors, auto_colors, auto_at) = color_list(declared, current)?;
    let break_property = if horizontal {
        PropertyId::RowRuleBreak
    } else {
        PropertyId::ColumnRuleBreak
    };
    let break_intersection = axis_or(break_property, PropertyId::RuleBreak)
        .trim()
        .eq_ignore_ascii_case("intersection");
    let (cap_start, cap_end, junction_start, junction_end) = if horizontal {
        (
            PropertyId::RowRuleInsetCapStart,
            PropertyId::RowRuleInsetCapEnd,
            PropertyId::RowRuleInsetJunctionStart,
            PropertyId::RowRuleInsetJunctionEnd,
        )
    } else {
        (
            PropertyId::ColumnRuleInsetCapStart,
            PropertyId::ColumnRuleInsetCapEnd,
            PropertyId::ColumnRuleInsetJunctionStart,
            PropertyId::ColumnRuleInsetJunctionEnd,
        )
    };
    let inset = |property| inset_value(style.get(property));
    let (start_name, end_name) = if horizontal {
        (PropertyId::RowRuleInsetStart, PropertyId::RowRuleInsetEnd)
    } else {
        (
            PropertyId::ColumnRuleInsetStart,
            PropertyId::ColumnRuleInsetEnd,
        )
    };
    let mut logical_start = inset(start_name);
    let mut logical_end = inset(end_name);
    if horizontal
        && style
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    {
        std::mem::swap(&mut logical_start, &mut logical_end);
    }
    let mut cap_start = inset(cap_start);
    let mut cap_end = inset(cap_end);
    let mut junction_start = inset(junction_start);
    let mut junction_end = inset(junction_end);
    if logical_start != RuleInset::Fixed(0.0) {
        cap_start = logical_start;
        junction_start = logical_start;
    }
    if logical_end != RuleInset::Fixed(0.0) {
        cap_end = logical_end;
        junction_end = logical_end;
    }
    Some(GapRule {
        widths,
        colors,
        auto_colors,
        auto_at,
        style: kind,
        break_intersection,
        cap_start,
        cap_end,
        junction_start,
        junction_end,
    })
}

/// Splits a comma list at the top level, keeping parenthesized commas intact.
fn split_list(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut depth = 0_i32;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                parts.push(text[start..index].trim());
                start = index + 1;
            }
            _ => {}
        }
    }
    parts.push(text[start..].trim());
    parts
}

/// The fixed and auto-repeater colors of one rule color list.
type ColorList = (Vec<[u8; 4]>, Vec<[u8; 4]>, usize);

/// Parses a rule width list; a missing or zero width paints nothing.
fn width_list(text: &str) -> Vec<f32> {
    let mut widths = Vec::new();
    for token in split_list(text.trim()) {
        if token.is_empty() {
            continue;
        }
        let width = border_width(token);
        if width > 0.0 {
            widths.push(width);
        }
    }
    widths
}

/// Parses a rule color list with optional integer and auto repeaters.
fn color_list(text: &str, current: Option<[u8; 4]>) -> Option<ColorList> {
    let mut fixed = Vec::new();
    let mut auto_colors = Vec::new();
    let mut auto_at = 0;
    for token in split_list(text.trim()) {
        if token.is_empty() {
            continue;
        }
        let trimmed = token.trim();
        if let Some(inner) = trimmed
            .strip_prefix("repeat(")
            .and_then(|rest| rest.strip_suffix(')'))
        {
            let parts = split_list(inner);
            let first = parts.first().copied().unwrap_or_default();
            let mut parsed = Vec::new();
            for part in parts.iter().skip(1) {
                if let Some(color) = crate::color::parse_with(part, current) {
                    parsed.push(color);
                }
            }
            if parsed.is_empty() {
                continue;
            }
            if first.eq_ignore_ascii_case("auto") {
                auto_colors = parsed;
                auto_at = fixed.len();
            } else if let Ok(count) = first.parse::<usize>() {
                for _ in 0..count.min(256) {
                    fixed.extend_from_slice(&parsed);
                }
            }
            continue;
        }
        if let Some(color) = crate::color::parse_with(trimmed, current) {
            fixed.push(color);
        }
    }
    if fixed.is_empty() && auto_colors.is_empty() {
        None
    } else {
        Some((fixed, auto_colors, auto_at))
    }
}

/// Parses one rule inset value.
fn inset_value(text: &str) -> RuleInset {
    let text = text.trim();
    if text.eq_ignore_ascii_case("overlap-join") {
        return RuleInset::OverlapJoin;
    }
    if let Some(percent) = text.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            if value.is_finite() {
                return RuleInset::Percent(value / 100.0);
            }
        }
    }
    RuleInset::Fixed(pixel(text).unwrap_or(0.0))
}

/// Reads a rule style keyword; an unknown value paints nothing.
fn rule_kind(text: &str) -> BorderStyle {
    let text = text.trim();
    if text.eq_ignore_ascii_case("solid") {
        BorderStyle::Solid
    } else if text.eq_ignore_ascii_case("dashed") {
        BorderStyle::Dashed
    } else if text.eq_ignore_ascii_case("dotted") {
        BorderStyle::Dotted
    } else if text.eq_ignore_ascii_case("double") {
        BorderStyle::Double
    } else if text.eq_ignore_ascii_case("groove") {
        BorderStyle::Groove
    } else if text.eq_ignore_ascii_case("ridge") {
        BorderStyle::Ridge
    } else if text.eq_ignore_ascii_case("inset") {
        BorderStyle::Inset
    } else if text.eq_ignore_ascii_case("outset") {
        BorderStyle::Outset
    } else {
        BorderStyle::None
    }
}
