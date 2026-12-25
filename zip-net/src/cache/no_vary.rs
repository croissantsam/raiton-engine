use super::*;

/// Returns the URL without its fragment, as the cache keys an entry.
pub(super) fn without_fragment(url: &str) -> String {
    match url.split_once('#') {
        Some((head, _)) => head.to_owned(),
        None => url.to_owned(),
    }
}

/// Splits a URL into its part before the query and its query.
pub(super) fn split_query(url: &str) -> (&str, &str) {
    match url.split_once('?') {
        Some((base, query)) => (base, query),
        None => (url, ""),
    }
}

/// Reads a `No-Vary-Search` field.
///
/// The field is a structured field dictionary with the members `key-order`,
/// `params` and `except`. A member the cache does not know, a `params` list next
/// to an `except` list, and an `except` without `params` all make the field
/// unreadable, and an unreadable field compares the URLs exactly.
pub(super) fn parse_no_vary_search(value: &str) -> Option<NoVarySearch> {
    let mut key_order = false;
    // `Some(None)` is a bare `params`, `Some(Some(list))` a list of names.
    let mut params: Option<Option<Vec<String>>> = None;
    let mut except: Option<Vec<String>> = None;
    for member in split_members(value) {
        let (name, raw) = match member.split_once('=') {
            Some((name, raw)) => (name.trim(), Some(raw.trim())),
            None => (member.trim(), None),
        };
        match name.to_ascii_lowercase().as_str() {
            "key-order" => {
                key_order = match raw {
                    None | Some("?1") => true,
                    Some("?0") => false,
                    Some(_) => return None,
                };
            }
            "params" => {
                params = Some(match raw {
                    None | Some("?1") => None,
                    // No parameter is ignored, so the URLs must match exactly.
                    Some("?0") => return None,
                    Some(raw) => Some(parse_inner_list(raw)?),
                });
            }
            "except" => except = Some(parse_inner_list(raw?)?),
            _ => return None,
        }
    }
    let params = match (params, except) {
        // `key-order` alone keeps every parameter and ignores their order.
        (None, None) => VaryingParams::Only(Vec::new()),
        (None, Some(_)) => return None,
        (Some(None), except) => VaryingParams::All {
            except: except.unwrap_or_default(),
        },
        (Some(Some(list)), None) => VaryingParams::Only(list),
        (Some(Some(_)), Some(_)) => return None,
    };
    Some(NoVarySearch { key_order, params })
}

/// Splits the members of a structured field dictionary on its commas.
///
/// A comma inside a quoted string or an inner list does not split.
pub(super) fn split_members(value: &str) -> Vec<&str> {
    let mut members = Vec::new();
    let mut depth = 0_usize;
    let mut quoted = false;
    let mut start = 0;
    for (index, byte) in value.bytes().enumerate() {
        match byte {
            b'"' => quoted = !quoted,
            b'(' if !quoted => depth += 1,
            b')' if !quoted => depth = depth.saturating_sub(1),
            b',' if !quoted && depth == 0 => {
                members.push(&value[start..index]);
                start = index + 1;
            }
            _ => {}
        }
    }
    members.push(&value[start..]);
    members
}

/// Reads an inner list such as `("dispatch" "uuid")`.
pub(super) fn parse_inner_list(raw: &str) -> Option<Vec<String>> {
    let inner = raw.strip_prefix('(')?.strip_suffix(')')?;
    let mut items = Vec::new();
    let mut chars = inner.chars().peekable();
    loop {
        while chars.peek().is_some_and(|c| c.is_whitespace()) {
            chars.next();
        }
        match chars.peek() {
            None => break,
            Some('"') => {
                chars.next();
                let mut text = String::new();
                loop {
                    match chars.next()? {
                        '"' => break,
                        '\\' => text.push(chars.next()?),
                        c => text.push(c),
                    }
                }
                items.push(text);
            }
            Some(_) => {
                let mut text = String::new();
                while let Some(&c) = chars.peek() {
                    if c.is_whitespace() {
                        break;
                    }
                    text.push(c);
                    chars.next();
                }
                items.push(text);
            }
        }
    }
    Some(items)
}
