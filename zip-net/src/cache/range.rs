use super::*;

pub(super) fn ranged_response(
    headers: &[(String, String)],
    body: &[u8],
    offset: u64,
    value: &str,
    total: Option<u64>,
) -> Option<HttpResponse> {
    if body.is_empty() {
        return None;
    }
    let total = total.unwrap_or(offset + body.len() as u64);
    let (start, end) = parse_byte_range(value, total)?;
    let last = offset + body.len() as u64 - 1;
    // A range that starts after what the entry holds asks for the tail of a
    // partial response, which the entry keeps as its last byte.
    let start = start.max(offset).min(last);
    let end = end.min(last);
    if start > end {
        return None;
    }
    let from = (start - offset) as usize;
    let to = (end - offset) as usize;
    let slice = body.get(from..=to)?;
    let mut fields: Vec<(String, String)> = headers
        .iter()
        .filter(|(field, _)| {
            !field.eq_ignore_ascii_case("content-length")
                && !field.eq_ignore_ascii_case("content-range")
        })
        .cloned()
        .collect();
    fields.push((
        "Content-Range".to_owned(),
        format!("bytes {start}-{end}/{total}"),
    ));
    fields.push(("Content-Length".to_owned(), slice.len().to_string()));
    Some(HttpResponse {
        status: 206,
        status_text: "Partial Content".to_owned(),
        headers: fields,
        body: slice.to_vec(),
    })
}

/// Reads a `Range` field such as `bytes=0-1` against a representation length.
pub(super) fn parse_byte_range(value: &str, total: u64) -> Option<(u64, u64)> {
    if total == 0 {
        return None;
    }
    let spec = value.trim().strip_prefix("bytes=")?;
    let (first, last) = spec.split_once('-')?;
    if first.trim().is_empty() {
        let suffix: u64 = last.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        return Some((total.saturating_sub(suffix), total - 1));
    }
    let start: u64 = first.trim().parse().ok()?;
    let end = if last.trim().is_empty() {
        total - 1
    } else {
        last.trim().parse::<u64>().ok()?.min(total - 1)
    };
    (start <= end).then_some((start, end))
}

/// Reads a `Content-Range` field such as `bytes 4-9/10`.
pub(super) fn parse_content_range(value: &str) -> Option<ByteRange> {
    let spec = value.trim().strip_prefix("bytes ")?;
    let (span, total) = spec.split_once('/')?;
    let (start, end) = span.split_once('-')?;
    let start = start.trim().parse().ok()?;
    let end = end.trim().parse::<u64>().ok()?;
    let total = total.trim();
    let total = if total == "*" {
        None
    } else {
        Some(total.parse().ok()?)
    };
    (start <= end).then_some(ByteRange { start, total })
}
