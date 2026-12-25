//! The media query microsyntax of the `media` attribute.

/// Checks one media query list and returns the detail text after `Bad media query: `.
pub(crate) fn check_media_query(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.starts_with(',') || trimmed.ends_with(',') || trimmed.contains(",,") {
        return Some("Parse Error.".to_owned());
    }
    for query in trimmed.split(',') {
        if let Some(detail) = check_query(query.trim()) {
            return Some(detail);
        }
    }
    None
}

/// Checks one media query.
fn check_query(query: &str) -> Option<String> {
    if query.is_empty() {
        return Some("Parse Error.".to_owned());
    }
    let mut rest = query;
    let mut modifier = false;
    for prefix in ["only", "not"] {
        if let Some(after) = strip_keyword(rest, prefix) {
            rest = after.trim_start();
            modifier = true;
            break;
        }
    }
    let (media, after_media) = split_ident(rest);
    if media.is_empty() {
        return Some("Parse Error.".to_owned());
    }
    let lower = media.to_lowercase();
    if matches!(lower.as_str(), "projection" | "tv") && !modifier {
        return Some(format!("The media “{lower}” has been deprecated"));
    }
    let known = matches!(lower.as_str(), "all" | "screen" | "print" | "speech");
    if !known {
        return Some(format!("unrecognized media “{lower}”."));
    }
    let mut rest = after_media.trim_start();
    if rest.is_empty() {
        return None;
    }
    loop {
        if !strip_keyword(rest, "and")
            .is_some_and(|after| after.starts_with(char::is_whitespace) || after.starts_with('('))
        {
            return Some("Parse Error.".to_owned());
        }
        let after_and = strip_keyword(rest, "and").unwrap_or("");
        if after_and.starts_with('(') && !rest[3..].starts_with(char::is_whitespace) {
            return Some("Parse Error.".to_owned());
        }
        rest = after_and.trim_start();
        if !rest.starts_with('(') {
            return Some("Parse Error.".to_owned());
        }
        let Some(close) = rest.find(')') else {
            return Some("Parse Error.".to_owned());
        };
        let inner = &rest[1..close];
        if let Some(detail) = check_feature(inner) {
            return Some(detail);
        }
        rest = rest[close + 1..].trim_start();
        if rest.is_empty() {
            return None;
        }
    }
}

/// Checks one parenthesized media feature.
fn check_feature(inner: &str) -> Option<String> {
    if inner.contains(';') {
        return Some("Parse Error.".to_owned());
    }
    let Some(colon) = inner.find(':') else {
        return Some("Parse Error.".to_owned());
    };
    let name = inner[..colon].trim().to_lowercase();
    let value = inner[colon + 1..].trim();
    if value.is_empty() || name.is_empty() {
        return Some("Parse Error.".to_owned());
    }
    if name == "device-aspect-ratio" {
        return Some(
            "Deprecated media feature “device-aspect-ratio”. For guidance, see the Deprecated Media Features section in the current Media Queries specification."
                .to_owned(),
        );
    }
    if name.contains("width") || name.contains("height") {
        let (number, unit) = split_number_unit(value);
        if number.is_empty() {
            return Some(format!("“{value}” is not a “{name}” value"));
        }
        let zero = number.chars().all(|c| c == '0' || c == '.');
        if unit.is_empty() {
            if zero {
                return None;
            }
            return Some(
                "only “0” can be a “unit”. You must put a unit after your number".to_owned(),
            );
        }
        if matches!(
            unit,
            "px" | "em"
                | "rem"
                | "ex"
                | "ch"
                | "vw"
                | "vh"
                | "vmin"
                | "vmax"
                | "cm"
                | "mm"
                | "q"
                | "in"
                | "pc"
                | "pt"
        ) {
            return None;
        }
        if unit.chars().all(|c| c.is_ascii_alphabetic())
            && matches!(
                unit,
                "dpi" | "dpcm" | "dppx" | "x" | "s" | "ms" | "deg" | "grad" | "rad" | "turn"
            )
        {
            let base = name.trim_start_matches("min-").trim_start_matches("max-");
            return Some(format!("“{value}” is not a “{base}” value"));
        }
        return Some("Unknown dimension.".to_owned());
    }
    if name == "color" {
        if value.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        return Some(format!("“{value}” is not a “color” value"));
    }
    if name.contains("resolution") {
        let (number, unit) = split_number_unit(value);
        if !number.is_empty() && matches!(unit, "dpi" | "dpcm" | "dppx" | "x") {
            return None;
        }
        return Some(format!("“{value}” is not a “{name}” value"));
    }
    None
}

/// Strips a keyword at the start of a token boundary.
fn strip_keyword<'a>(value: &'a str, keyword: &str) -> Option<&'a str> {
    let rest = value.strip_prefix(keyword)?;
    if rest.is_empty() || rest.starts_with(|c: char| c.is_whitespace() || c == '(') {
        Some(rest)
    } else {
        None
    }
}

/// Splits a leading identifier.
fn split_ident(value: &str) -> (&str, &str) {
    let end = value
        .char_indices()
        .find(|(_, c)| !(c.is_alphanumeric() || *c == '-' || *c == '_'))
        .map_or(value.len(), |(index, _)| index);
    (&value[..end], &value[end..])
}

/// Splits a number from its unit.
fn split_number_unit(value: &str) -> (&str, &str) {
    let end = value
        .char_indices()
        .find(|(_, c)| !(c.is_ascii_digit() || matches!(c, '.' | '+' | '-')))
        .map_or(value.len(), |(index, _)| index);
    (&value[..end], &value[end..])
}
