//! The HTML variants the harness also tries for one document.

/// Returns the query variants a document declares with `<meta name="variant">`.
pub(super) fn html_variants(html: &str) -> Vec<String> {
    let lower = html.to_ascii_lowercase();
    let mut variants = Vec::new();
    let mut at = 0;
    while let Some(found) = lower[at..].find("<meta") {
        let start = at + found;
        let Some(end_offset) = lower[start..].find('>') else {
            break;
        };
        let end = start + end_offset;
        let tag = &html[start..end];
        let lower_tag = &lower[start..end];
        let mut name = None;
        let mut content = None;
        let mut cursor = 0;
        while cursor < lower_tag.len() {
            let Some(eq) = lower_tag[cursor..].find('=') else {
                break;
            };
            let key_end = cursor + eq;
            let key = lower_tag[cursor..key_end]
                .trim()
                .trim_start_matches(|c: char| {
                    c.is_whitespace() || c == '<' || c == 'm' || c == 'e' || c == 't' || c == 'a'
                });
            let mut value_start = key_end + 1;
            while value_start < tag.len() && tag.as_bytes()[value_start].is_ascii_whitespace() {
                value_start += 1;
            }
            if value_start >= tag.len() {
                break;
            }
            let quote = tag.as_bytes()[value_start];
            let (value, next) = if quote == b'"' || quote == b'\'' {
                let rest = &tag[value_start + 1..];
                match rest.find(quote as char) {
                    Some(close) => (&rest[..close], value_start + 1 + close + 1),
                    None => (rest, tag.len()),
                }
            } else {
                let rest = &tag[value_start..];
                let close = rest
                    .find(|c: char| c.is_ascii_whitespace())
                    .unwrap_or(rest.len());
                (&rest[..close], value_start + close)
            };
            if key.eq_ignore_ascii_case("name") {
                name = Some(value);
            } else if key.eq_ignore_ascii_case("content") {
                content = Some(value);
            }
            cursor = next;
        }
        if name.is_some_and(|value| value.eq_ignore_ascii_case("variant"))
            && let Some(content) = content
            && content.starts_with('?')
        {
            variants.push(content.to_owned());
        }
        at = end + 1;
    }
    variants
}
