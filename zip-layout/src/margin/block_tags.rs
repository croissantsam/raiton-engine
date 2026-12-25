//! Block-level tag classification helpers.

/// Reports whether a display value is internal to a table.
pub(super) fn is_internal_table(display: &str) -> bool {
    [
        "table-cell",
        "table-caption",
        "table-row",
        "table-row-group",
        "table-header-group",
        "table-footer-group",
        "table-column",
        "table-column-group",
    ]
    .iter()
    .any(|value| display.eq_ignore_ascii_case(value))
}
