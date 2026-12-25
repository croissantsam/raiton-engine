use super::walk::*;
use super::*;

/// Checks the required attributes of the elements that the URL families cover.
pub(super) fn check_required_attributes(element: &Element, report: &mut Report) {
    let name = element.name();
    let message = match name {
        "base" => {
            if element.attribute("href").is_some() || element.attribute("target").is_some() {
                return;
            }
            "Element “base” is missing one or more of the following attributes: [href, target]."
        }
        "link" => {
            if element.attribute("href").is_some()
                || element.attribute("imagesrcset").is_some()
                || element.attribute("property").is_some()
            {
                return;
            }
            "A “link” element must have an “href” or “imagesrcset” attribute, or both."
        }
        "object" => {
            if element.attribute("data").is_some() || element.attribute("type").is_some() {
                return;
            }
            "Element “object” is missing one or more of the following attributes: [data, type]."
        }
        _ => return,
    };
    report.checked_attributes += 1;
    report.diagnostics.push(Diagnostic {
        severity: Severity::Error,
        rule: RULE_REQUIRED_ATTRIBUTES,
        message: message.to_owned(),
    });
}

/// Checks the `datetime` attribute of `ins` and `del`.
pub(super) fn check_datetime_attribute(element: &Element, report: &mut Report) {
    let name = element.name();
    if name != "ins" && name != "del" {
        return;
    }
    let Some(value) = element.attribute("datetime") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(failure) = datetime::check_datetime(value) {
        let severity = if failure.warning {
            Severity::Warning
        } else {
            Severity::Error
        };
        report.diagnostics.push(Diagnostic {
            severity,
            rule: RULE_DATETIME,
            message: format!(
                "Bad value “{value}” for attribute “datetime” on element “{name}”: {}",
                failure.message
            ),
        });
    }
}

/// Pushes one diagnostic for a URL failure.
pub(super) fn push(report: &mut Report, failure: Failure, message: String) {
    let severity = if failure.warning {
        Severity::Warning
    } else {
        Severity::Error
    };
    report.diagnostics.push(Diagnostic {
        severity,
        rule: RULE_URL_ATTRIBUTES,
        message,
    });
}

/// Checks the `datetime` attribute of `time`.
pub(super) fn check_time_datetime_attribute(element: &Element, report: &mut Report) {
    if element.name() != "time" {
        return;
    }
    let Some(value) = element.attribute("datetime") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(failure) = time_datetime::check_time_datetime(value) {
        let severity = if failure.warning {
            Severity::Warning
        } else {
            Severity::Error
        };
        report.diagnostics.push(Diagnostic {
            severity,
            rule: RULE_TIME_DATETIME,
            message: format!(
                "Bad value “{value}” for attribute “datetime” on element “time”: Bad time-datetime: {}",
                failure.message
            ),
        });
    }
}

/// Checks the MIME type of the `type` attribute of `link`.
pub(super) fn check_mime_type_attribute(element: &Element, report: &mut Report) {
    if element.name() != "link" {
        return;
    }
    let Some(value) = element.attribute("type") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(message) = mime::check_mime_type(value) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_MIME,
            message: format!(
                "Bad value “{value}” for attribute “type” on element “link”: Bad MIME type: {message}"
            ),
        });
    }
}

/// Checks the `autocomplete` attribute of `input`, `select` and `textarea`.
pub(super) fn check_autocomplete_attribute(element: &Element, report: &mut Report) {
    let name = element.name();
    if !matches!(name, "input" | "select" | "textarea") {
        return;
    }
    let Some(value) = element.attribute("autocomplete") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(message) = autocomplete::check_autocomplete(value) {
        let detail = if name == "input" {
            message
        } else {
            format!("Bad autocomplete detail tokens (any): {message}")
        };
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_AUTOCOMPLETE,
            message: format!(
                "Bad value “{value}” for attribute “autocomplete” on element “{name}”: {detail}"
            ),
        });
    }
}

/// Checks the `srcset` and `sizes` attributes of `img`, `source` and `link`.
pub(super) fn check_srcset_sizes(element: &Element, report: &mut Report) {
    let name = element.name();
    if !matches!(name, "img" | "source" | "link") {
        return;
    }
    let (srcset_name, sizes_name) = if name == "link" {
        ("imagesrcset", "imagesizes")
    } else {
        ("srcset", "sizes")
    };
    let sizes = element.attribute(sizes_name);
    if let Some(value) = element.attribute(srcset_name) {
        report.checked_attributes += 1;
        match srcset::check_srcset(value, sizes.is_some()) {
            Ok(valid) => {
                if valid.has_width && sizes.is_none() {
                    report.diagnostics.push(Diagnostic {
                        severity: Severity::Error,
                        rule: RULE_SRCSET,
                        message: format!(
                            "When the “{srcset_name}” attribute has any image candidate string with a width descriptor, the “{sizes_name}” attribute must also be present."
                        ),
                    });
                }
            }
            Err(message) => {
                report.diagnostics.push(Diagnostic {
                    severity: Severity::Error,
                    rule: RULE_SRCSET,
                    message: format!(
                        "Bad value “{value}” for attribute “{srcset_name}” on element “{name}”: {message}"
                    ),
                });
            }
        }
    }
    if let Some(value) = sizes {
        report.checked_attributes += 1;
        if element.attribute(srcset_name).is_none() && name == "img" {
            report.diagnostics.push(Diagnostic {
                severity: Severity::Error,
                rule: RULE_SIZES,
                message: "The “sizes” attribute may be specified only if the “srcset” attribute is also present."
                    .to_owned(),
            });
        }
        if let Some(message) = sizes::check_sizes(value) {
            report.diagnostics.push(Diagnostic {
                severity: Severity::Error,
                rule: RULE_SIZES,
                message: format!(
                    "Bad value “{value}” for attribute “{sizes_name}” on element “{name}”: Bad source size list: {message}"
                ),
            });
        }
    }
}

/// Checks the `media` attribute of `link`, `style` and `source`.
pub(super) fn check_media_query(element: &Element, report: &mut Report) {
    let tag = element.name();
    if !matches!(tag, "link" | "style" | "source") {
        return;
    }
    let Some(value) = element.attribute("media") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(detail) = crate::media_query::check_media_query(value) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_MEDIA_QUERY,
            message: format!(
                "Bad value “{value}” for attribute “media” on element “{tag}”: Bad media query: {detail}"
            ),
        });
    }
}

/// Checks the `d` attribute of SVG paths for the covered errors.
pub(super) fn check_svg_path(element: &Element, report: &mut Report) {
    if element.name() != "path" || !is_svg(element) {
        return;
    }
    let Some(value) = element.attribute("d") else {
        return;
    };
    report.checked_attributes += 1;
    if let Some(index) = value.find('#') {
        let context = context_ending_at(value, index);
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_SYNTAX,
            message: format!(
                "Bad value “{value}” for attribute “d” on element “path”: Bad SVG path data: Expected command but found “#” (context: “{context}”)."
            ),
        });
        return;
    }
    if let Some((position, found)) = bad_arc_flag(value) {
        let context = context_ending_at(value, position);
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_SYNTAX,
            message: format!(
                "Bad value “{value}” for attribute “d” on element “path”: Bad SVG path data: Expected “0” or “1” for large-arc-flag for “a” command but found “{found}” instead (context: “{context}”)."
            ),
        });
    }
}

/// Returns the last up to 20 characters ending at `index`, inclusive.
pub(super) fn context_ending_at(value: &str, index: usize) -> &str {
    let end = value[..=index]
        .char_indices()
        .rev()
        .nth(19)
        .map_or(0, |(position, _)| position);
    &value[..=index][end..]
}

/// Finds a bad arc flag in simple whitespace-separated arc commands.
pub(super) fn bad_arc_flag(value: &str) -> Option<(usize, char)> {
    let chars: Vec<(usize, char)> = value.char_indices().collect();
    let mut index = 0usize;
    while index < chars.len() {
        let (_, c) = chars[index];
        if c == 'a' || c == 'A' {
            let mut cursor = index + 1;
            let mut ok = true;
            for parameter in 0..3 {
                while cursor < chars.len()
                    && (chars[cursor].1.is_whitespace() || chars[cursor].1 == ',')
                {
                    cursor += 1;
                }
                let start = cursor;
                while cursor < chars.len()
                    && (chars[cursor].1.is_ascii_digit()
                        || matches!(chars[cursor].1, '.' | '+' | '-'))
                {
                    cursor += 1;
                }
                if cursor == start {
                    ok = false;
                    break;
                }
                if parameter < 2 {
                    // Continue to the next parameter.
                }
            }
            if ok {
                while cursor < chars.len()
                    && (chars[cursor].1.is_whitespace() || chars[cursor].1 == ',')
                {
                    cursor += 1;
                }
                if cursor < chars.len() {
                    let (position, flag) = chars[cursor];
                    if !matches!(flag, '0' | '1') && flag.is_ascii_digit() {
                        return Some((position, flag));
                    }
                }
            }
            index = cursor.max(index + 1);
            continue;
        }
        index += 1;
    }
    None
}
