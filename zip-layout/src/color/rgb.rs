//! Readers for hexadecimal, `rgb()`, `rgba()`, `hsl()` and `hsla()` colors.

/// Reads `#rgb`, `#rgba`, `#rrggbb` and `#rrggbbaa`.
pub(super) fn parse_hex(hex: &str) -> Option<[u8; 4]> {
    let bytes = hex.as_bytes();
    match hex.len() {
        3 | 4 => {
            let mut channels = [0_u8, 0, 0, 255];
            for (index, channel) in channels.iter_mut().take(3).enumerate() {
                *channel = nibble(*bytes.get(index)?)? * 17;
            }
            if hex.len() == 4 {
                channels[3] = nibble(*bytes.get(3)?)? * 17;
            }
            Some(channels)
        }
        6 | 8 => {
            let mut channels = [0_u8, 0, 0, 255];
            for (index, channel) in channels.iter_mut().take(3).enumerate() {
                let high = nibble(*bytes.get(index * 2)?)?;
                let low = nibble(*bytes.get(index * 2 + 1)?)?;
                *channel = high * 16 + low;
            }
            if hex.len() == 8 {
                channels[3] = nibble(*bytes.get(6)?)? * 16 + nibble(*bytes.get(7)?)?;
            }
            Some(channels)
        }
        _ => None,
    }
}

/// Splits the arguments of a color function into at most four components.
///
/// Both the comma form `rgb(r, g, b, a)` and the space form `rgb(r g b / a)`
/// are read.
fn split_components(args: &str) -> Option<([&str; 4], usize)> {
    let args = args.trim();
    if args.is_empty() {
        return None;
    }
    let mut parts = [""; 4];
    let mut count = 0;
    let mut depth = 0_usize;
    let mut start = None;
    for (index, character) in args.char_indices() {
        let separator = depth == 0 && (matches!(character, ',' | '/') || character.is_whitespace());
        if separator {
            if let Some(begin) = start.take() {
                *parts.get_mut(count)? = args.get(begin..index)?.trim();
                count += 1;
            }
            continue;
        }
        match character {
            '(' => depth += 1,
            ')' => {
                if depth == 0 {
                    return None;
                }
                depth -= 1;
            }
            _ => {}
        }
        start.get_or_insert(index);
    }
    if depth != 0 {
        return None;
    }
    if let Some(begin) = start {
        *parts.get_mut(count)? = args.get(begin..)?.trim();
        count += 1;
    }
    Some((parts, count))
}

/// Reads `rgb(r, g, b)` and `rgb(r g b / a)`, with numbers or percentages.
pub(super) fn parse_rgb(args: &str) -> Option<[u8; 4]> {
    let (parts, count) = split_components(args)?;
    if count != 3 && count != 4 {
        return None;
    }
    let red = channel(parts[0])?;
    let green = channel(parts[1])?;
    let blue = channel(parts[2])?;
    let alpha = match count {
        4 => alpha(parts[3])?,
        _ => 255,
    };
    Some([red, green, blue, alpha])
}

/// Reads `hsl(h, s%, l%)` and `hsl(h s% l% / a)`.
pub(super) fn parse_hsl(args: &str) -> Option<[u8; 4]> {
    let (parts, count) = split_components(args)?;
    if count != 3 && count != 4 {
        return None;
    }
    let hue = if parts[0].trim().eq_ignore_ascii_case("none") {
        0.0
    } else {
        hue(parts[0])?
    };
    let saturation = fraction_or_zero(parts[1])?;
    let lightness = fraction_or_zero(parts[2])?;
    let alpha = match count {
        4 => alpha(parts[3])?,
        _ => 255,
    };
    let [red, green, blue] = hsl_to_rgb(hue, saturation, lightness);
    Some([red, green, blue, alpha])
}

/// Reads one color channel, as a number in 0 to 255 or a percentage.
///
/// A value past the end of the range clamps, as CSS clamps it.
fn channel(text: &str) -> Option<u8> {
    let text = text.trim();
    if text.eq_ignore_ascii_case("none") {
        return Some(0);
    }
    if let Some(inner) = text.strip_prefix("calc(") {
        let value = crate::color::calc::eval_number(&format!("calc({inner}"), 16.0, 19.2)?;
        return Some(value.clamp(0.0, 255.0).round() as u8);
    }
    let value = match text.strip_suffix('%') {
        Some(number) => number.trim().parse::<f32>().ok()? * 255.0 / 100.0,
        None => text.parse::<f32>().ok()?,
    };
    value
        .is_finite()
        .then(|| value.clamp(0.0, 255.0).round() as u8)
}

/// Reads one alpha component, as a number in 0 to 1 or a percentage.
fn alpha(text: &str) -> Option<u8> {
    let value = fraction(text)?;
    Some((value * 255.0).round() as u8)
}

/// Reads a saturation or a lightness, as a fraction from 0 to 1.
fn fraction(text: &str) -> Option<f32> {
    let text = text.trim();
    if let Some(inner) = text.strip_prefix("calc(") {
        let value = crate::color::calc::eval_number(&format!("calc({inner}"), 16.0, 19.2)?;
        return Some((value / 100.0).clamp(0.0, 1.0) as f32);
    }
    let value = match text.strip_suffix('%') {
        Some(number) => number.trim().parse::<f32>().ok()? / 100.0,
        None => text.parse::<f32>().ok()?,
    };
    value.is_finite().then(|| value.clamp(0.0, 1.0))
}

/// Reads a saturation or a lightness, where `none` counts as zero.
fn fraction_or_zero(text: &str) -> Option<f32> {
    if text.trim().eq_ignore_ascii_case("none") {
        return Some(0.0);
    }
    fraction(text)
}

/// Reads a hue in degrees, from `120` or `120deg`, wrapped to one turn.
fn hue(text: &str) -> Option<f32> {
    let text = text.trim();
    if text.to_ascii_lowercase().starts_with("calc(") {
        let value = crate::color::calc::eval_number(text, 16.0, 19.2)?;
        return Some(value.rem_euclid(360.0) as f32);
    }
    let number = if text.len() > 3
        && text
            .get(text.len() - 3..)
            .is_some_and(|unit| unit.eq_ignore_ascii_case("deg"))
    {
        text.get(..text.len() - 3)?
    } else {
        text
    };
    let value: f32 = number.trim().parse().ok()?;
    value.is_finite().then(|| value.rem_euclid(360.0))
}

/// Converts one hue, saturation and lightness into three 8-bit channels.
fn hsl_to_rgb(hue: f32, saturation: f32, lightness: f32) -> [u8; 3] {
    let chroma = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    let sector = hue.rem_euclid(360.0) / 60.0;
    let second = chroma * (1.0 - (sector.rem_euclid(2.0) - 1.0).abs());
    let (red, green, blue) = match sector as u32 {
        0 => (chroma, second, 0.0),
        1 => (second, chroma, 0.0),
        2 => (0.0, chroma, second),
        3 => (0.0, second, chroma),
        4 => (second, 0.0, chroma),
        _ => (chroma, 0.0, second),
    };
    let base = lightness - chroma / 2.0;
    [
        to_channel(red + base),
        to_channel(green + base),
        to_channel(blue + base),
    ]
}

/// Rounds one channel of a fraction from 0 to 1 into 8 bits.
fn to_channel(value: f32) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// Reads one hexadecimal digit.
fn nibble(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}
