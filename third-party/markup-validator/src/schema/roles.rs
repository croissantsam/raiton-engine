/// Returns the valid ARIA non-abstract roles.
pub(super) const VALID_ROLES: &[&str] = &[
    "alert",
    "alertdialog",
    "application",
    "article",
    "banner",
    "blockquote",
    "button",
    "caption",
    "cell",
    "checkbox",
    "code",
    "columnheader",
    "combobox",
    "complementary",
    "contentinfo",
    "definition",
    "deletion",
    "dialog",
    "directory",
    "document",
    "emphasis",
    "feed",
    "figure",
    "form",
    "generic",
    "grid",
    "gridcell",
    "group",
    "heading",
    "img",
    "insertion",
    "link",
    "list",
    "listbox",
    "listitem",
    "log",
    "main",
    "marquee",
    "math",
    "menu",
    "menubar",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "meter",
    "navigation",
    "none",
    "note",
    "option",
    "paragraph",
    "presentation",
    "progressbar",
    "radio",
    "radiogroup",
    "region",
    "row",
    "rowgroup",
    "rowheader",
    "scrollbar",
    "search",
    "searchbox",
    "separator",
    "slider",
    "spinbutton",
    "status",
    "strong",
    "subscript",
    "suggestion",
    "superscript",
    "switch",
    "tab",
    "table",
    "tablist",
    "tabpanel",
    "term",
    "textbox",
    "time",
    "timer",
    "toolbar",
    "tooltip",
    "tree",
    "treegrid",
    "treeitem",
    "comment",
    "mark",
];

/// Checks the tokens of a `role` attribute. Returns an error message when bad.
pub(super) fn check_role_value(tag: &str, value: &str) -> Option<String> {
    let tokens: Vec<&str> = value.split_whitespace().collect();
    if tokens.is_empty() {
        return None;
    }
    let valid: Vec<&str> = tokens
        .iter()
        .copied()
        .filter(|token| VALID_ROLES.contains(&token.to_ascii_lowercase().as_str()))
        .collect();
    if valid.len() == tokens.len() {
        return None;
    }
    if valid.is_empty() {
        return Some(format!(
            "Bad value “{value}” for attribute “role” on element “{tag}”."
        ));
    }
    let bad = tokens
        .iter()
        .find(|token| !VALID_ROLES.contains(&token.to_ascii_lowercase().as_str()))?;
    Some(format!(
        "Discarding unrecognized token “{bad}” from value of attribute “role”. Browsers ignore any token that is not a defined ARIA non-abstract role."
    ))
}

/// Checks a list of key labels.
pub(super) fn check_key_labels(value: &str) -> Option<&'static str> {
    let mut seen: Vec<Vec<char>> = Vec::new();
    for label in value.split_whitespace() {
        let chars: Vec<char> = label.chars().collect();
        if chars.len() > 1 {
            return Some(
                "Key label has multiple characters. Each key label must be a single character.",
            );
        }
        if seen.contains(&chars) {
            return Some("Duplicate key label. Each key label must be unique.");
        }
        seen.push(chars);
    }
    None
}

/// Checks a hash-name reference.
pub(super) fn check_hash_name(value: &str) -> Option<&'static str> {
    if value.is_empty() {
        return Some("The empty string is not a valid hash-name reference.");
    }
    if !value.starts_with('#') {
        return Some("A hash-name reference must start with “#”.");
    }
    if value.len() == 1 {
        return Some("A hash-name reference must have at least one character after “#”.");
    }
    None
}

/// Checks a non-negative integer.
pub(super) fn check_non_negative_integer(value: &str) -> Option<String> {
    if value.is_empty() {
        return Some("The empty string is not a valid non-negative integer.".to_owned());
    }
    for c in value.chars() {
        if !c.is_ascii_digit() {
            return Some(format!("Expected a digit but saw “{c}” instead."));
        }
    }
    None
}
