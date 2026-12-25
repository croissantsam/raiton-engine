//! Reads the font families a page declares in its style sources.

use super::{Fonts, Probe};

/// Generic family names, which resolve to the default face of the engine.
const GENERIC_FAMILIES: [&str; 16] = [
    "serif",
    "sans-serif",
    "monospace",
    "cursive",
    "fantasy",
    "system-ui",
    "ui-serif",
    "ui-sans-serif",
    "ui-monospace",
    "ui-rounded",
    "math",
    "emoji",
    "fangsong",
    "-apple-system",
    "blinkmacsystemfont",
    "ui-monospaced",
];

/// Wide keywords of any property; a declaration with one names no family.
const WIDE_KEYWORDS: [&str; 5] = ["inherit", "initial", "unset", "revert", "revert-layer"];

/// Font-size keywords, which mark where a `font` shorthand names its family.
const FONT_SIZE_KEYWORDS: [&str; 10] = [
    "xx-small",
    "x-small",
    "small",
    "medium",
    "large",
    "x-large",
    "xx-large",
    "xxx-large",
    "smaller",
    "larger",
];

/// System font keywords, which name no family at all.
const SYSTEM_FONT_KEYWORDS: [&str; 6] = [
    "caption",
    "icon",
    "menu",
    "message-box",
    "small-caption",
    "status-bar",
];

impl Probe {
    /// Returns how the page names its fonts.
    ///
    /// `installed` lists the lower-case families of the test fonts the harness
    /// installs on the host, such as the CSSTest faces of the suite.
    ///
    /// Only the `font` and `font-family` declarations of the `<style>` blocks
    /// and of the `style` attributes are read: this probe has no cascade and no
    /// selector matching. A family declared anywhere else, in a class of a
    /// linked sheet for instance, is invisible here, and the page then names no
    /// Ahem and keeps its `text` skip.
    ///
    /// A family the page names but nobody registers falls through to the next
    /// family of the list, as a browser does. The list is drawable when one
    /// entry before a generic family resolves to Ahem, to an `@font-face` of
    /// the page, or to an installed suite font. A list where every entry
    /// falls through is not drawable.
    pub(crate) fn fonts(&self, installed: &[String]) -> Fonts {
        let declared = self.declared_families();
        let mut ahem = false;
        let mut other = false;
        for list in self.family_lists() {
            match resolve_list(&list, &declared, installed) {
                Resolved::Ahem => ahem = true,
                Resolved::Drawable => {}
                Resolved::Generic => {}
                Resolved::Unknown => other = true,
            }
        }
        match (ahem, other) {
            (_, true) => Fonts::Other,
            (true, false) => Fonts::AhemOnly,
            (false, false) => Fonts::None,
        }
    }

    /// Returns the first font family the page names that does not resolve,
    /// when one exists.
    pub(crate) fn other_font(&self, installed: &[String]) -> Option<String> {
        let declared = self.declared_families();
        for list in self.family_lists() {
            if resolve_list(&list, &declared, installed) == Resolved::Unknown {
                return list.first().cloned();
            }
        }
        None
    }

    /// Returns the family lists of every `font` and `font-family` declaration
    /// of the page, in source order.
    fn family_lists(&self) -> Vec<Vec<String>> {
        let mut lists = Vec::new();
        for source in self.style_sources() {
            let cleaned = strip_css_comments(source);
            for part in cleaned.split(';') {
                let part = part.rsplit_once('{').map_or(part, |(_, rule)| rule);
                let Some((name, value)) = part.split_once(':') else {
                    continue;
                };
                let name = name.trim();
                let value = value.trim();
                if name.eq_ignore_ascii_case("font-family") {
                    if is_wide(value) {
                        continue;
                    }
                    push_family_list(value, &mut lists);
                } else if name.eq_ignore_ascii_case("font") {
                    if is_wide(value)
                        || SYSTEM_FONT_KEYWORDS
                            .iter()
                            .any(|word| value.eq_ignore_ascii_case(word))
                    {
                        continue;
                    }
                    if let Some(rest) = shorthand_family(value) {
                        push_family_list(rest, &mut lists);
                    }
                }
            }
        }
        lists
    }

    /// Returns the font families declared by an `@font-face` rule of a style
    /// block. A local `@font-face` is loaded by the runner, so a family it
    /// names is drawable and not an unknown family.
    fn declared_families(&self) -> Vec<String> {
        let mut families = Vec::new();
        for source in self.style_sources() {
            let cleaned = strip_css_comments(source);
            let mut rest = cleaned.as_str();
            while let Some(at) = find_ci(rest, "@font-face") {
                let after = &rest[at + "@font-face".len()..];
                let Some(open) = after.find('{') else {
                    break;
                };
                let body = &after[open + 1..];
                let Some(close) = body.find('}') else {
                    break;
                };
                for part in body[..close].split(';') {
                    let Some((name, value)) = part.split_once(':') else {
                        continue;
                    };
                    if !name.trim().eq_ignore_ascii_case("font-family") {
                        continue;
                    }
                    for family in value.split(',') {
                        let family = family.trim().trim_matches(['"', '\'']).trim();
                        if !family.is_empty() {
                            families.push(family.to_owned());
                        }
                    }
                }
                rest = &body[close + 1..];
            }
        }
        families
    }
}

/// How one family list resolves.
#[derive(Debug, PartialEq, Eq)]
enum Resolved {
    /// The list draws with Ahem.
    Ahem,
    /// The list draws with a face the runner registered.
    Drawable,
    /// The list ends in a generic family, which draws with the default face.
    Generic,
    /// Every family of the list falls through to the fallback face.
    Unknown,
}

/// Resolves one comma-separated family list against the faces the runner has.
fn resolve_list(list: &[String], declared: &[String], installed: &[String]) -> Resolved {
    for family in list {
        let lower = family.to_ascii_lowercase();
        if lower == "ahem" {
            return Resolved::Ahem;
        }
        if GENERIC_FAMILIES.contains(&lower.as_str()) {
            return Resolved::Generic;
        }
        if declared
            .iter()
            .any(|name| name.eq_ignore_ascii_case(&lower))
            || installed.iter().any(|name| name == &lower)
        {
            return Resolved::Drawable;
        }
    }
    Resolved::Unknown
}

/// Reports whether a value is a wide keyword rather than a family list.
fn is_wide(value: &str) -> bool {
    WIDE_KEYWORDS
        .iter()
        .any(|keyword| value.eq_ignore_ascii_case(keyword))
}

/// Pushes the families of one comma-separated list, with quotes and a trailing
/// `!important` removed.
fn push_family_list(value: &str, lists: &mut Vec<Vec<String>>) {
    let mut list = Vec::new();
    for entry in value.split(',') {
        let entry = strip_important(entry);
        let family = entry.trim().trim_matches(['"', '\'']).trim();
        if family.is_empty() || is_wide(family) {
            continue;
        }
        list.push(family.to_owned());
    }
    if !list.is_empty() {
        lists.push(list);
    }
}

/// Returns `entry` without a trailing `!important`.
fn strip_important(entry: &str) -> &str {
    let trimmed = entry.trim_end();
    let lower = trimmed.to_ascii_lowercase();
    if let Some(prefix) = lower.strip_suffix("!important") {
        &trimmed[..prefix.len()]
    } else {
        trimmed
    }
}

/// Returns the family part of a `font` shorthand, which starts after the size.
fn shorthand_family(value: &str) -> Option<&str> {
    let bytes = value.as_bytes();
    let mut index = 0usize;
    while index < bytes.len() {
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        let start = index;
        let mut parens = 0i32;
        while index < bytes.len() {
            let byte = bytes[index];
            if byte == b'(' {
                parens += 1;
            } else if byte == b')' {
                parens -= 1;
            } else if (byte as char).is_ascii_whitespace() && parens == 0 {
                break;
            }
            index += 1;
        }
        let token = &value[start..index];
        let lower = token.to_ascii_lowercase();
        let angle = lower.ends_with("deg")
            || lower.ends_with("turn")
            || lower.ends_with("rad")
            || lower.ends_with("grad");
        let function_size = ["calc(", "clamp(", "min(", "max(", "var(", "fit-content("]
            .iter()
            .any(|name| lower.starts_with(name));
        // A bare number is a weight; a size carries a unit, a percentage, or
        // is the zero length.
        let head = lower.split('/').next().unwrap_or(lower.as_str());
        let numeric = head
            .chars()
            .next()
            .is_some_and(|first| first.is_ascii_digit() || first == '.');
        let unit =
            numeric && (head == "0" || head.chars().any(|c| !c.is_ascii_digit() && c != '.'));
        let size = !angle && (unit || FONT_SIZE_KEYWORDS.contains(&head) || function_size);
        if size {
            let rest = value[index..].trim_start();
            let rest = if token.ends_with('/') {
                skip_token(rest)
            } else if let Some(after) = rest.strip_prefix('/') {
                skip_token(after)
            } else {
                rest
            };
            return if rest.is_empty() { None } else { Some(rest) };
        }
    }
    None
}

/// Skips one whitespace-delimited token, keeping balanced parentheses
/// together, and returns the rest without its leading spaces.
fn skip_token(value: &str) -> &str {
    let value = value.trim_start();
    let bytes = value.as_bytes();
    let mut index = 0usize;
    let mut parens = 0i32;
    while index < bytes.len() {
        let byte = bytes[index];
        if byte == b'(' {
            parens += 1;
        } else if byte == b')' {
            parens -= 1;
        } else if (byte as char).is_ascii_whitespace() && parens == 0 {
            break;
        }
        index += 1;
    }
    value[index..].trim_start()
}

/// Returns `source` with every CSS comment replaced by a single space.
fn strip_css_comments(source: &str) -> String {
    let mut out = String::with_capacity(source.len());
    let mut rest = source;
    while let Some(at) = rest.find("/*") {
        out.push_str(&rest[..at]);
        out.push(' ');
        match rest[at + 2..].find("*/") {
            Some(end) => rest = &rest[at + 2 + end + 2..],
            None => return out,
        }
    }
    out.push_str(rest);
    out
}

/// Returns the index of `needle` in `haystack`, ignoring ASCII case.
fn find_ci(haystack: &str, needle: &str) -> Option<usize> {
    let lower = haystack.to_ascii_lowercase();
    lower.find(&needle.to_ascii_lowercase())
}
