//! Reads local stylesheets, resolves their imports and filters Ahem rules.

use std::fs;
use std::path::{Path, PathBuf};

use super::data::data_sheet;
use super::urls::{local_path, rebase_urls};

/// Depth of `@import` resolution inside one sheet.
///
/// A sheet reached from a `<link>` starts at 0, so two levels of import are
/// resolved. A deeper one stays as written, and the page keeps its skip.
const MAX_IMPORT_DEPTH: usize = 2;

/// Resolves the imports of one style block and returns the block unchanged
/// elsewhere.
pub(super) fn style_block(
    suite: &Path,
    base: &Path,
    block: &str,
    stack: &mut Vec<PathBuf>,
) -> String {
    let Some(open) = block.find('>') else {
        return block.to_owned();
    };
    let inner = open + 1;
    let end = find_ci(&block[inner..], "</style").map_or(block.len(), |offset| inner + offset);
    let css = resolve_imports(suite, base, &block[inner..end], stack, 0);
    let css = strip_ahem_font_faces(&css);
    format!("{}{css}{}", &block[..inner], &block[end..])
}

/// Replaces every local `@import` of one sheet with the content of the file.
fn resolve_imports(
    suite: &Path,
    base: &Path,
    css: &str,
    stack: &mut Vec<PathBuf>,
    depth: usize,
) -> String {
    if depth >= MAX_IMPORT_DEPTH {
        return css.to_owned();
    }
    let mut out = String::with_capacity(css.len());
    let mut pos = 0;
    while let Some(at) = scan_import(css, pos) {
        out.push_str(&css[pos..at]);
        let Some(end) = statement_end(&css[at..]) else {
            pos = at;
            break;
        };
        let end = at + end;
        let statement = &css[at..end];
        match import_target(statement) {
            Some((_, Media::DoesNotApply)) => {}
            Some((href, Media::Applies)) => {
                let nested = read_sheet(suite, base, &href, stack, depth + 1);
                out.push_str(nested.as_deref().unwrap_or(statement));
            }
            Some((_, Media::Unknown)) | None => out.push_str(statement),
        }
        pos = end;
    }
    out.push_str(css.get(pos..).unwrap_or_default());
    out
}

/// Reports whether a sheet holds a top-level `@import` rule.
///
/// An `@import` inside a block, as in `@media { @import ... }` or inside a
/// declaration block, is invalid and a browser drops it. A malformed rule,
/// such as `@import url ("a.css")` with a space, is dropped too. Neither keeps
/// a page out of the comparison.
pub(crate) fn has_import(css: &str) -> bool {
    let mut pos = 0;
    while let Some(at) = scan_import(css, pos) {
        let Some(end) = statement_end(&css[at..]) else {
            return true;
        };
        if import_target(&css[at..at + end]).is_some() {
            return true;
        }
        pos = at + end;
    }
    false
}

/// Returns the index of the next top-level `@import` at the start of a
/// statement, skipping comments, strings and nested blocks.
fn scan_import(css: &str, from: usize) -> Option<usize> {
    let rest = css.get(from..)?;
    let mut depth = 0usize;
    let mut quote = None;
    let mut statement_start = true;
    let mut at = 0usize;
    while let Some(character) = rest.get(at..)?.chars().next() {
        let next = at + character.len_utf8();
        if let Some(open) = quote {
            if character == '\\' {
                let escaped = rest.get(next..)?.chars().next()?;
                at = next + escaped.len_utf8();
                continue;
            }
            if character == open {
                quote = None;
            }
            at = next;
            continue;
        }
        if rest.get(at..).is_some_and(|tail| tail.starts_with("/*")) {
            let inner = rest.get(at + 2..)?;
            let close = inner.find("*/")?;
            at += 2 + close + 2;
            continue;
        }
        match character {
            '"' | '\'' => {
                quote = Some(character);
                statement_start = false;
            }
            '\\' => {
                let escaped = rest.get(next..)?.chars().next()?;
                at = next + escaped.len_utf8();
                continue;
            }
            '{' => {
                depth += 1;
                statement_start = false;
            }
            '}' => {
                depth = depth.saturating_sub(1);
                statement_start = depth == 0;
            }
            ';' if depth == 0 => statement_start = true,
            '@' if depth == 0 && statement_start => {
                let after = rest.get(at + 1..).unwrap_or_default();
                if after
                    .get(..6)
                    .is_some_and(|head| head.eq_ignore_ascii_case("import"))
                    && !after
                        .get(6..7)
                        .and_then(|tail| tail.chars().next())
                        .is_some_and(|tail| {
                            tail.is_ascii_alphanumeric() || tail == '-' || tail == '_'
                        })
                {
                    return Some(from + at);
                }
                statement_start = false;
            }
            character if character.is_ascii_whitespace() => {}
            _ => statement_start = false,
        }
        at = next;
    }
    None
}

/// Returns the href of an `@import` statement and how its media list applies.
///
/// A statement that carries a layer or a condition after the href reads as
/// [`Media::Unknown`], so it stays as written and the page keeps its skip. A
/// statement that names no sheet returns `None`.
fn import_target(statement: &str) -> Option<(String, Media)> {
    let statement = statement.trim_end();
    let statement = statement.strip_suffix(';').unwrap_or(statement).trim_end();
    if !statement
        .get(..7)
        .is_some_and(|head| head.eq_ignore_ascii_case("@import"))
    {
        return None;
    }
    let rest = statement.get(7..)?.trim_start();
    if rest.len() >= 4
        && rest
            .get(..4)
            .is_some_and(|head| head.eq_ignore_ascii_case("url("))
    {
        let inner = rest.get(4..)?;
        let trimmed = inner.trim_start();
        if let Some(quote) = trimmed.chars().next().filter(|c| *c == '"' || *c == '\'') {
            let after = trimmed.get(1..)?;
            return match after.find(quote) {
                Some(close) => {
                    let href = after.get(..close)?;
                    let tail = after
                        .get(close + quote.len_utf8()..)?
                        .trim_start()
                        .strip_prefix(')')
                        .unwrap_or_else(|| {
                            after.get(close + quote.len_utf8()..).unwrap_or_default()
                        });
                    Some((href.to_owned(), media_list(tail)))
                }
                // CSS closes an open string at the end of the input, so the
                // import is still valid when the quote is never closed.
                None => Some((after.trim_end().to_owned(), Media::Applies)),
            };
        }
        // An unquoted URL may hold backslash-escaped parentheses, as the data
        // URLs of the cascade-import cases do. The token ends at the first `)`
        // that is not escaped.
        let mut href = String::new();
        let mut end = None;
        let mut characters = trimmed.char_indices();
        while let Some((index, character)) = characters.next() {
            match character {
                ')' => {
                    end = Some(index);
                    break;
                }
                '\\' => {
                    let (_, escaped) = characters.next()?;
                    href.push(escaped);
                }
                character => href.push(character),
            }
        }
        let media = match end {
            Some(close) => trimmed.get(close + 1..)?,
            None => "",
        };
        let href = href.trim();
        if href.is_empty() {
            return None;
        }
        Some((href.to_owned(), media_list(media)))
    } else {
        let quote = rest.chars().next()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        let inner = rest.get(1..)?;
        match inner.find(quote) {
            Some(close) => {
                let href = inner.get(..close)?;
                let media = inner.get(close + quote.len_utf8()..)?;
                Some((href.to_owned(), media_list(media)))
            }
            None => Some((inner.trim_end().to_owned(), Media::Applies)),
        }
    }
}

/// How a media query list applies to the render the runner makes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Media {
    /// At least one query applies: the sheet or the import is used.
    Applies,
    /// No query applies: the sheet or the import is dropped.
    DoesNotApply,
    /// A query this reader does not evaluate: the tag stays as written.
    Unknown,
}

/// Reads a media query list for a screen render of 800 by 600.
///
/// The reader knows the media types `all`, `screen` and `print`, the `not` and
/// `only` prefixes, the `and` combinator, and the width and height range
/// features in absolute or font-relative units. A media type other than the
/// three known ones never matches a screen, so a list like
/// `(min-width: 1px), nonsense` still applies. A feature this reader does not
/// evaluate is unknown, which keeps the page honest instead of guessing.
pub(super) fn media_list(list: &str) -> Media {
    let list = strip_comments(list);
    let list = list.trim();
    if list.is_empty() {
        return Media::Applies;
    }
    let mut applies = false;
    let mut unknown = false;
    for query in split_queries(list) {
        match media_query(query) {
            Media::Applies => applies = true,
            Media::Unknown => unknown = true,
            Media::DoesNotApply => {}
        }
    }
    if applies {
        Media::Applies
    } else if unknown {
        Media::Unknown
    } else {
        Media::DoesNotApply
    }
}

/// Replaces every CSS comment of a media query list with one space.
fn strip_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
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

/// Splits a media query list on its top-level commas.
fn split_queries(list: &str) -> Vec<&str> {
    let mut queries = Vec::new();
    let mut depth = 0usize;
    let mut start = 0;
    for (index, character) in list.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            ',' if depth == 0 => {
                queries.push(&list[start..index]);
                start = index + 1;
            }
            _ => {}
        }
    }
    queries.push(list.get(start..).unwrap_or_default());
    queries
}

/// Evaluates one media query of the list.
fn media_query(query: &str) -> Media {
    let mut query = query.trim();
    let mut negate = false;
    if let Some(rest) = strip_word(query, "not") {
        negate = true;
        query = rest.trim_start();
    } else if let Some(rest) = strip_word(query, "only") {
        query = rest.trim_start();
    }
    let mut combined = Media::Applies;
    let mut first = true;
    let mut rest = query;
    loop {
        let rest_trimmed = rest.trim_start();
        let (clause, tail) = match split_and(rest_trimmed) {
            Some((clause, tail)) => (clause, Some(tail)),
            None => (rest_trimmed, None),
        };
        let result = match clause_value(clause) {
            Some(value) => {
                if value {
                    Media::Applies
                } else {
                    Media::DoesNotApply
                }
            }
            None => Media::Unknown,
        };
        if first {
            combined = result;
            first = false;
        } else {
            combined = match (combined, result) {
                (Media::DoesNotApply, _) | (_, Media::DoesNotApply) => Media::DoesNotApply,
                (Media::Unknown, _) | (_, Media::Unknown) => Media::Unknown,
                _ => Media::Applies,
            };
        }
        match tail {
            Some(next) => rest = next,
            None => break,
        }
    }
    if first {
        return Media::Unknown;
    }
    if negate {
        match combined {
            Media::Applies => Media::DoesNotApply,
            Media::DoesNotApply => Media::Applies,
            Media::Unknown => Media::Unknown,
        }
    } else {
        combined
    }
}

/// Strips a media type word at the start of `text` followed by whitespace or
/// the end.
fn strip_word<'a>(text: &'a str, word: &str) -> Option<&'a str> {
    let head = text.get(..word.len())?;
    if !head.eq_ignore_ascii_case(word) {
        return None;
    }
    let rest = text.get(word.len()..)?;
    if rest.is_empty() || rest.starts_with(|c: char| c.is_ascii_whitespace()) {
        Some(rest)
    } else {
        None
    }
}

/// Splits on the first top-level ` and `, returning the clause before it and
/// the text after it.
fn split_and(text: &str) -> Option<(&str, &str)> {
    let lower = text.to_ascii_lowercase();
    let mut depth = 0usize;
    let mut index = 0;
    while index < text.len() {
        let character = text[index..].chars().next()?;
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            ' ' if depth == 0
                && lower.get(index..).is_some_and(|rest| {
                    rest.starts_with(" and ") || rest.starts_with(" and\t")
                }) =>
            {
                let after = text.get(index + 4..)?;
                return Some((&text[..index], after));
            }
            _ => {}
        }
        index += character.len_utf8();
    }
    None
}

/// Evaluates one media type or one parenthesised feature; `None` is unknown.
fn clause_value(clause: &str) -> Option<bool> {
    let clause = clause.trim();
    if let Some(inner) = clause
        .strip_prefix('(')
        .and_then(|rest| rest.strip_suffix(')'))
    {
        return feature_value(inner.trim());
    }
    let word = clause.to_ascii_lowercase();
    if word.is_empty()
        || !word
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return None;
    }
    Some(matches!(word.as_str(), "all" | "screen"))
}

/// Evaluates one media feature of the render, or `None` when unknown.
fn feature_value(feature: &str) -> Option<bool> {
    let (name, value) = feature.split_once(':')?;
    let name = name.trim().to_ascii_lowercase();
    let value = value.trim().to_ascii_lowercase();
    if name == "orientation" {
        return match value.as_str() {
            "landscape" => Some(MEDIA_WIDTH >= MEDIA_HEIGHT),
            "portrait" => Some(MEDIA_HEIGHT > MEDIA_WIDTH),
            _ => None,
        };
    }
    let target = match name.as_str() {
        "width" | "min-width" | "max-width" => MEDIA_WIDTH,
        "height" | "min-height" | "max-height" => MEDIA_HEIGHT,
        _ => return None,
    };
    let value = css_length(&value)?;
    Some(match name.as_str() {
        "width" | "height" => (target - value).abs() < 0.01,
        "min-width" | "min-height" => target >= value,
        "max-width" | "max-height" => target <= value,
        _ => return None,
    })
}

/// Width of the render the runner makes, in CSS pixels.
const MEDIA_WIDTH: f32 = 800.0;
/// Height of the render the runner makes, in CSS pixels.
const MEDIA_HEIGHT: f32 = 600.0;

/// Reads a CSS length of a media query in pixels of the render.
fn css_length(value: &str) -> Option<f32> {
    let split = value
        .char_indices()
        .find(|(_, c)| !(c.is_ascii_digit() || *c == '.' || *c == '+' || *c == '-'))
        .map_or(value.len(), |(index, _)| index);
    let number: f32 = value.get(..split)?.parse().ok()?;
    let unit = value.get(split..).unwrap_or_default().trim();
    let factor = match unit {
        "" | "px" => 1.0,
        "in" => 96.0,
        "cm" => 96.0 / 2.54,
        "mm" => 96.0 / 25.4,
        "q" => 96.0 / 101.6,
        "pt" => 96.0 / 72.0,
        "pc" => 16.0,
        "em" | "rem" => 16.0,
        "ex" | "ch" => 16.0 * 0.5,
        _ => return None,
    };
    Some(number * factor)
}

/// Returns the index after the `;` that ends the `@import` statement at the
/// start of `text`, skipping strings, comments and parenthesised url tokens.
fn statement_end(text: &str) -> Option<usize> {
    let mut depth = 0usize;
    let mut quote = None;
    let mut at = 0;
    while let Some(character) = text.get(at..)?.chars().next() {
        let next = at + character.len_utf8();
        if let Some(open) = quote {
            if character == '\\' {
                let escaped = text.get(next..)?.chars().next()?;
                at = next + escaped.len_utf8();
                continue;
            }
            if character == open {
                quote = None;
            }
        } else {
            match character {
                '"' | '\'' => quote = Some(character),
                '\\' => {
                    let escaped = text.get(next..)?.chars().next()?;
                    at = next + escaped.len_utf8();
                    continue;
                }
                '(' => depth += 1,
                ')' => depth = depth.saturating_sub(1),
                ';' if depth == 0 => return Some(next),
                _ => {}
            }
        }
        at = next;
    }
    Some(text.len())
}

/// Reads one local sheet, resolves its imports and guards against a cycle.
///
/// `depth` is the import depth of the sheet that names it. A file already open
/// in `stack` is left as written, so `a.css` importing `a.css` stops.
pub(super) fn read_sheet(
    suite: &Path,
    base: &Path,
    href: &str,
    stack: &mut Vec<PathBuf>,
    depth: usize,
) -> Option<String> {
    // A `data:text/css` URL is its own source, and its text may hold a `#` or a
    // `?`, so it is read before the fragment split.
    if let Some(css) = data_sheet(href) {
        return Some(resolve_imports(suite, base, &css, stack, depth));
    }
    let href = href.split(['#', '?']).next()?.trim();
    if href.is_empty()
        || href.contains("://")
        || href.starts_with("//")
        || href
            .get(..5)
            .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return None;
    }
    let path = local_path(suite, base, href)?;
    if stack.iter().any(|open| open == &path) {
        return None;
    }
    let bytes = fs::read(&path).ok()?;
    let css = String::from_utf8_lossy(&bytes);
    // The sheet becomes a `style` block of the page, where a relative `url()`
    // resolves against the page and not the sheet. Rebase every local `url()`
    // to the suite root first, so the page and the engine find the file.
    let css = rebase_urls(suite, &path, &css);
    stack.push(path.clone());
    let parent = path
        .parent()
        .map_or_else(|| base.to_path_buf(), Path::to_path_buf);
    let resolved = resolve_imports(suite, &parent, &css, stack, depth);
    stack.pop();
    Some(strip_ahem_font_faces(&resolved))
}

/// Removes every `@font-face` rule that names Ahem from one sheet.
///
/// The engine draws Ahem from its own metrics, so the font file the rule names
/// is never needed, and its `url()` must not count as a missing resource. A
/// rule of another family is kept as written.
fn strip_ahem_font_faces(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut pos = 0;
    while let Some(offset) = find_ci(&css[pos..], "@font-face") {
        let at = pos + offset;
        out.push_str(&css[pos..at]);
        let Some(open) = css[at..].find('{') else {
            out.push_str(&css[at..]);
            return out;
        };
        let body = at + open;
        let Some(close) = css[body..].find('}') else {
            out.push_str(&css[at..]);
            return out;
        };
        let end = body + close + 1;
        if !names_ahem_family(&css[body..end]) {
            out.push_str(&css[at..end]);
        }
        pos = end;
    }
    out.push_str(css.get(pos..).unwrap_or_default());
    out
}

/// Reports whether the body of one `@font-face` rule names Ahem.
fn names_ahem_family(body: &str) -> bool {
    for part in body.split(';') {
        let part = part.rsplit_once('{').map_or(part, |(_, rule)| rule);
        let Some((name, value)) = part.split_once(':') else {
            continue;
        };
        if !name
            .trim()
            .trim_start_matches('{')
            .eq_ignore_ascii_case("font-family")
        {
            continue;
        }
        return value
            .split(['"', '\'', ',', ' ', '\n', '\t'])
            .any(|family| family.eq_ignore_ascii_case("ahem"));
    }
    false
}

/// Returns the index of `needle` in `haystack`, ignoring ASCII case.
fn find_ci(haystack: &str, needle: &str) -> Option<usize> {
    let first = needle.chars().next()?;
    let mut pos = 0;
    while let Some(offset) = haystack[pos..].find(first) {
        let at = pos + offset;
        if haystack
            .get(at..at + needle.len())
            .is_some_and(|window| window.eq_ignore_ascii_case(needle))
        {
            return Some(at);
        }
        pos = at + first.len_utf8();
    }
    None
}
