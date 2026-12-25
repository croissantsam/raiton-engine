//! Relative color syntax: `rgb(from <color> r g b)` and its family.
//!
//! A relative color names a source color, converts it to the space of the
//! function, reads three channels as keywords (`r`, `g`, `b`, `h`, `s`, `l`,
//! `a`, `c`, `w`, `x`, `y`, `z`, `none`) or as numbers and percentages, and
//! converts the result back to 8-bit sRGB. The source color is read by the
//! parent module, so `currentcolor`, `color-mix()` and the named colors all
//! work as sources. The spaces are the ones CSS Color 4 names; a space or a
//! channel form the reader does not know gives `None`, and the box paints
//! nothing.
pub(super) mod convert;
mod space;

use super::parse_with;
use super::syntax::split_values;
use space::Space;

/// Reads one relative color function: `<fn>(from <color> <channels> [/ <alpha>])`.
pub(super) fn parse(function: &str, args: &str, current: Option<[u8; 4]>) -> Option<[u8; 4]> {
    if !starts_from(args) {
        if function.eq_ignore_ascii_case("color") {
            return parse_color(args);
        }
        return parse_absolute(function, args);
    }
    let rest = strip_from(args.trim())?;
    let (source_text, channels) = split_source(rest)?;
    let source = parse_with(source_text, current)?;
    let (main, alpha_text) = match channels.split_once('/') {
        Some((main, alpha)) => (main.trim(), Some(alpha.trim())),
        None => (channels.trim(), None),
    };
    let alpha = match alpha_text {
        Some(text) => read_alpha(text)?,
        None => source[3],
    };
    let words: Vec<&str> = split_values(main);
    let (space, values) = if function.eq_ignore_ascii_case("color") {
        let (name, values) = words.split_first()?;
        (Space::read(name)?, values)
    } else {
        (Space::read(function)?, words.as_slice())
    };
    if values.len() != 3 {
        return None;
    }
    let from = space.channels(source);
    let keys = space.keywords();
    let scales = space.scales();
    let mut out = [0.0_f64; 3];
    for (index, slot) in out.iter_mut().enumerate() {
        let token = values.get(index)?.trim();
        if token.eq_ignore_ascii_case("none") {
            continue;
        }
        // A keyword names a source channel, so `rgb(from C g r b)` swaps red
        // and green: the order of the tokens is the order of the result.
        if token.len() == 1 {
            let byte = token.as_bytes()[0];
            if let Some(position) = keys
                .iter()
                .position(|key| key.as_bytes()[0].eq_ignore_ascii_case(&byte))
            {
                *slot = from[position];
                continue;
            }
        }
        let (percent_base, number_base) = scales[index];
        let value: f64 = match token.strip_suffix('%') {
            Some(number) => number.trim().parse::<f64>().ok()? / 100.0 * percent_base,
            None => token.parse::<f64>().ok()? * number_base,
        };
        if !value.is_finite() {
            return None;
        }
        *slot = value;
    }
    let rgb = space.to_srgb(out);
    Some([
        channel_byte(rgb[0]),
        channel_byte(rgb[1]),
        channel_byte(rgb[2]),
        alpha,
    ])
}

/// Reports whether an argument list opens with `from `.
fn starts_from(args: &str) -> bool {
    let args = args.trim_start();
    args.len() > 5
        && args
            .get(..5)
            .is_some_and(|head| head.eq_ignore_ascii_case("from "))
}

/// Reads one absolute color function such as `hwb()`, `lab()` or `oklch()`.
fn parse_absolute(function: &str, args: &str) -> Option<[u8; 4]> {
    let space = Space::read(function)?;
    let (main, alpha_text) = match args.split_once('/') {
        Some((main, alpha)) => (main.trim(), Some(alpha.trim())),
        None => (args.trim(), None),
    };
    let values: Vec<&str> = split_values(main);
    if values.len() != 3 {
        return None;
    }
    let scales = space.scales();
    let mut channels = [0.0_f64; 3];
    for (index, token) in values.iter().enumerate() {
        channels[index] = absolute_value(token, scales[index])?;
    }
    let alpha = match alpha_text {
        Some(text) => read_alpha(text)?,
        None => 255,
    };
    let rgb = space.to_srgb(channels);
    Some([
        channel_byte(rgb[0]),
        channel_byte(rgb[1]),
        channel_byte(rgb[2]),
        alpha,
    ])
}

/// Reads one channel of an absolute color function.
///
/// The percentage base and the number factor come from the space. A `none`
/// component resolves to zero, and an angle unit converts to degrees.
fn absolute_value(token: &str, (percent_base, number_base): (f64, f64)) -> Option<f64> {
    let token = token.trim();
    if token.eq_ignore_ascii_case("none") {
        return Some(0.0);
    }
    let value = if token.to_ascii_lowercase().starts_with("calc(") {
        super::calc::eval_number(token, 16.0, 19.2)?
    } else if let Some(number) = token.strip_suffix('%') {
        number.trim().parse::<f64>().ok()? / 100.0 * percent_base
    } else if let Some(number) = token.strip_suffix("deg") {
        number.trim().parse::<f64>().ok()?
    } else if let Some(number) = token.strip_suffix("rad") {
        number.trim().parse::<f64>().ok()?.to_degrees()
    } else if let Some(number) = token.strip_suffix("grad") {
        number.trim().parse::<f64>().ok()? * 0.9
    } else if let Some(number) = token.strip_suffix("turn") {
        number.trim().parse::<f64>().ok()? * 360.0
    } else {
        token.parse::<f64>().ok()? * number_base
    };
    value.is_finite().then_some(value)
}

/// Reads the absolute form `color(<space> <c> <c> <c> [/ <alpha>])`.
fn parse_color(args: &str) -> Option<[u8; 4]> {
    let (main, alpha_text) = match args.split_once('/') {
        Some((main, alpha)) => (main.trim(), Some(alpha.trim())),
        None => (args.trim(), None),
    };
    let words: Vec<&str> = split_values(main);
    let (name, values) = words.split_first()?;
    if values.len() != 3 {
        return None;
    }
    let space = Space::read(name)?;
    let mut channels = [0.0_f64; 3];
    for (slot, token) in channels.iter_mut().zip(values) {
        let token = token.trim();
        if token.eq_ignore_ascii_case("none") {
            // A missing component resolves to zero when the color stands alone.
            *slot = 0.0;
            continue;
        }
        let value: f64 = if token.to_ascii_lowercase().starts_with("calc(") {
            super::calc::eval_number(token, 16.0, 19.2)?
        } else {
            match token.strip_suffix('%') {
                Some(number) => number.trim().parse::<f64>().ok()? / 100.0,
                None => token.parse::<f64>().ok()?,
            }
        };
        if !value.is_finite() {
            return None;
        }
        *slot = value;
    }
    let alpha = match alpha_text {
        Some(text) => read_alpha(text)?,
        None => 255,
    };
    let rgb = space.to_srgb(channels);
    Some([
        channel_byte(rgb[0]),
        channel_byte(rgb[1]),
        channel_byte(rgb[2]),
        alpha,
    ])
}

/// Drops the `from ` keyword that opens the arguments.
fn strip_from(args: &str) -> Option<&str> {
    let rest = args.trim_start();
    if rest.len() > 5 && rest.get(..5)?.eq_ignore_ascii_case("from ") {
        Some(rest.get(5..)?.trim_start())
    } else {
        None
    }
}

/// Splits the source color from the channels after it.
///
/// A source is a function call up to its closing parenthesis, or one word such
/// as `red` or `currentColor`.
fn split_source(text: &str) -> Option<(&str, &str)> {
    let first_space = text.find(char::is_whitespace).unwrap_or(text.len());
    if let Some(open) = text.find('(')
        && open < first_space
    {
        let mut depth = 0_usize;
        for (index, character) in text.char_indices() {
            if index < open {
                continue;
            }
            match character {
                '(' => depth += 1,
                ')' => {
                    depth = depth.saturating_sub(1);
                    if depth == 0 {
                        let end = index + 1;
                        return Some((text.get(..end)?, text.get(end..)?.trim()));
                    }
                }
                _ => {}
            }
        }
        return None;
    }
    if first_space == 0 || first_space == text.len() {
        return None;
    }
    Some((text.get(..first_space)?, text.get(first_space..)?.trim()))
}

/// Reads an alpha value: a number from 0 to 1 or a percentage.
fn read_alpha(text: &str) -> Option<u8> {
    let text = text.trim();
    let value: f64 = match text.strip_suffix('%') {
        Some(number) => number.trim().parse::<f64>().ok()? / 100.0,
        None => text.parse::<f64>().ok()?,
    };
    value
        .is_finite()
        .then(|| channel_byte(value.clamp(0.0, 1.0)))
}

/// Rounds a fraction from 0 to 1 into 8 bits, clamping an out-of-gamut value.
fn channel_byte(value: f64) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}
