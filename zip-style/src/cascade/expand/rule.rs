//! Gap rule shorthands: break, inset, row-rule, column-rule and rule.

use crate::property::PropertyId;
use crate::value;

pub(super) fn expand<'v>(
    name: &str,
    value: &'v str,
    mut add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> Option<usize> {
    if name.eq_ignore_ascii_case("rule-break")
        || name.eq_ignore_ascii_case("row-rule-break")
        || name.eq_ignore_ascii_case("column-rule-break")
    {
        let value = value.trim();
        let valid = value.eq_ignore_ascii_case("normal")
            || value.eq_ignore_ascii_case("intersection")
            || value.eq_ignore_ascii_case("none");
        if !valid {
            return Some(1);
        }
        if name.eq_ignore_ascii_case("rule-break") {
            add(PropertyId::RuleBreak, value, 0);
        } else if name.eq_ignore_ascii_case("row-rule-break") {
            add(PropertyId::RowRuleBreak, value, 0);
        } else {
            add(PropertyId::ColumnRuleBreak, value, 0);
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("rule-inset")
        || name.eq_ignore_ascii_case("row-rule-inset")
        || name.eq_ignore_ascii_case("column-rule-inset")
    {
        let parts: Vec<&str> = value.split_whitespace().collect();
        if parts.is_empty() || parts.len() > 4 {
            return Some(1);
        }
        let (cap_start, cap_end, junction_start, junction_end) = match parts.as_slice() {
            [all] => (*all, *all, *all, *all),
            [block, inline] => (*block, *block, *inline, *inline),
            [first, second, third] => (*first, *second, *third, *second),
            [a, b, c, d] => (*a, *b, *c, *d),
            _ => return Some(1),
        };
        let mut offset = 0;
        if name.eq_ignore_ascii_case("rule-inset") || name.eq_ignore_ascii_case("row-rule-inset") {
            add(PropertyId::RowRuleInsetCapStart, cap_start, offset);
            add(PropertyId::RowRuleInsetCapEnd, cap_end, offset + 1);
            add(
                PropertyId::RowRuleInsetJunctionStart,
                junction_start,
                offset + 2,
            );
            add(
                PropertyId::RowRuleInsetJunctionEnd,
                junction_end,
                offset + 3,
            );
            offset += 4;
        }
        if name.eq_ignore_ascii_case("rule-inset") || name.eq_ignore_ascii_case("column-rule-inset")
        {
            add(PropertyId::ColumnRuleInsetCapStart, cap_start, offset);
            add(PropertyId::ColumnRuleInsetCapEnd, cap_end, offset + 1);
            add(
                PropertyId::ColumnRuleInsetJunctionStart,
                junction_start,
                offset + 2,
            );
            add(
                PropertyId::ColumnRuleInsetJunctionEnd,
                junction_end,
                offset + 3,
            );
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("row-rule")
        || name.eq_ignore_ascii_case("column-rule")
        || name.eq_ignore_ascii_case("rule")
    {
        // A gap rule names a width, a style and a color. Row and column rules
        // keep separate slots; `rule` writes both axes.
        if name.eq_ignore_ascii_case("row-rule") || name.eq_ignore_ascii_case("rule") {
            push_rule(
                &mut add,
                value,
                PropertyId::RowRuleWidth,
                PropertyId::RowRuleStyle,
                PropertyId::RowRuleColor,
            );
        }
        if name.eq_ignore_ascii_case("column-rule") || name.eq_ignore_ascii_case("rule") {
            push_rule(
                &mut add,
                value,
                PropertyId::ColumnRuleWidth,
                PropertyId::ColumnRuleStyle,
                PropertyId::ColumnRuleColor,
            );
        }
        return Some(0);
    }
    None
}

/// Adds the three parts of a gap rule: width, style and color.
fn push_rule<'a>(
    add: &mut impl FnMut(PropertyId, &'a str, usize),
    value: &'a str,
    width: PropertyId,
    style: PropertyId,
    color: PropertyId,
) {
    let parts = value::border(value);
    add(width, parts.width.unwrap_or(width.initial()), 0);
    add(style, parts.style.unwrap_or(style.initial()), 1);
    add(color, parts.color.unwrap_or(color.initial()), 2);
}
