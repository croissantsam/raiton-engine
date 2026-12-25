use super::errors::*;
use super::*;

/// Checks the URL part against the URL datatype.
pub(super) fn check_url(url: &str) -> Result<(), String> {
    if let Some(failure) = url::check_iri_ref(url, false) {
        return Err(format!(
            "Bad image-candidate URL: “{url}”: {}",
            failure.message
        ));
    }
    Ok(())
}

/// Handles a trailing comma and errors on repeated commas.
pub(super) fn comma_handler(text: &str) -> Result<usize, String> {
    if !text.ends_with(',') {
        return Ok(text.len());
    }
    let chars: Vec<char> = text.chars().collect();
    let mut index = chars.len() as isize - 2;
    while index > 0 {
        if chars[index as usize] != ',' {
            break;
        }
        err_empty(text)?;
        index -= 1;
    }
    Ok(chars.len() - 1)
}

/// Returns true when the URL ends with a comma.
pub(super) fn ends_with_comma(text: &str) -> Result<bool, String> {
    let end = comma_handler(text)?;
    Ok(end == text.chars().count() - 1)
}

/// One descriptor token being checked, and the state of the scan that made it.
pub(super) struct Token<'a> {
    /// The descriptor token.
    pub(super) tok: &'a str,
    /// The value read so far, used in error messages.
    pub(super) extract: &'a str,
    /// The URLs already read from the value.
    pub(super) urls: &'a [String],
    /// The index of the candidate string in the value.
    pub(super) ix: usize,
    /// True when the element has a `sizes` attribute.
    pub(super) width_required: bool,
}

/// Checks one descriptor token.
pub(super) fn check_token(
    token: Token<'_>,
    widths: &mut Vec<i32>,
    denses: &mut Vec<f32>,
) -> Result<(), String> {
    let Token {
        tok,
        extract,
        urls,
        ix,
        width_required,
    } = token;
    if tok.is_empty() {
        return Ok(());
    }
    if widths.len() > ix || denses.len() > ix {
        return Err(format!(
            "Expected single descriptor but found extraneous descriptor {} at {}.",
            code(tok),
            clip(extract)
        ));
    }
    let first = tok.chars().next().unwrap_or('\0');
    let last = tok.chars().last().unwrap_or('\0');
    if last != 'w' && width_required {
        return err_not_width(tok, extract);
    }
    if last != 'w' && last != 'x' {
        return Err(format!(
            "Expected number followed by {} or {} but found {} at {}.",
            code("w"),
            code("x"),
            code(tok),
            clip(extract)
        ));
    }
    let num: String = tok.chars().take(tok.chars().count() - 1).collect();
    if first == '-' {
        return err_not_gt_zero(&num, extract);
    }
    if first == '+' {
        return Err(format!(
            "Expected number without leading plus sign but found {} at {}.",
            code(&num),
            clip(extract)
        ));
    }
    if last == 'w' {
        let width = match num.parse::<i32>() {
            Ok(width) => width,
            Err(_) => {
                return Err(format!(
                    "Expected integer but found {} at {}.",
                    code(&num),
                    clip(extract)
                ));
            }
        };
        if width <= 0 {
            return err_not_gt_zero(&num, extract);
        }
        if let Some(pos) = widths.iter().position(|w| *w == width) {
            let other = urls.get(pos).map(String::as_str).unwrap_or("");
            return err_same_width(urls.get(ix).map(String::as_str).unwrap_or(""), other);
        }
        widths.push(width);
        denses.push(NO_DENSITY);
    }
    if last == 'x' {
        if let Err(message) = check_positive_float(&num) {
            return err_from_other(
                &format!("Bad positive floating point number: {message}"),
                extract,
            );
        }
        let density: f32 = num.parse().unwrap_or(f32::NAN);
        if let Some(pos) = denses.iter().position(|d| *d == density) {
            let other = urls.get(pos).map(String::as_str).unwrap_or("");
            return err_same_density(urls.get(ix).map(String::as_str).unwrap_or(""), other);
        }
        denses.push(density);
        widths.push(NO_WIDTH);
    }
    Ok(())
}

/// The error for a descriptor that is not a width descriptor.
pub(super) fn err_not_width(tok: &str, extract: &str) -> Result<(), String> {
    Err(format!(
        "Expected width descriptor but found {} at {}. (When the “sizes” attribute is present, all image candidate strings must specify a width.)",
        code(tok),
        clip(extract)
    ))
}

/// Checks that widths are all present or all absent.
pub(super) fn check_widths(widths: &[i32], urls: &[String]) -> Result<(), String> {
    let no_width_count = widths.iter().filter(|w| **w == NO_WIDTH).count();
    if no_width_count != 0 && no_width_count != widths.len() {
        let no_width = widths.iter().position(|w| *w == NO_WIDTH).unwrap_or(0);
        let max_index = widths
            .iter()
            .enumerate()
            .max_by_key(|(_, w)| **w)
            .map(|(index, _)| index)
            .unwrap_or(0);
        let url1 = urls.get(no_width).map(String::as_str).unwrap_or("");
        let url2 = urls.get(max_index).map(String::as_str).unwrap_or("");
        return err_no_width(url1, Some(url2));
    }
    Ok(())
}

/// Adds the implicit density when one candidate has none.
pub(super) fn adjust_widths(
    urls: &[String],
    widths: &mut Vec<i32>,
    ix: usize,
    width_required: bool,
) -> Result<(), String> {
    let missing = widths.len() == ix
        || (!widths.is_empty() && widths.len() > ix && widths.get(ix) == Some(&NO_WIDTH));
    if missing {
        if width_required {
            return err_no_width(urls.get(ix).map(String::as_str).unwrap_or(""), None);
        } else if widths.len() == ix {
            widths.push(NO_WIDTH);
        }
    }
    Ok(())
}

/// Adds the default density of one when a candidate has none.
pub(super) fn adjust_denses(
    urls: &[String],
    denses: &mut Vec<f32>,
    ix: usize,
) -> Result<(), String> {
    if denses.len() == ix {
        if let Some(pos) = denses.iter().position(|d| *d == ONE) {
            let other = urls.get(pos).map(String::as_str).unwrap_or("");
            return err_same_density(urls.get(ix).map(String::as_str).unwrap_or(""), other);
        }
        denses.push(ONE);
    }
    Ok(())
}
