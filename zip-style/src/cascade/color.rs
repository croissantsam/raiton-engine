//! Recognition of CSS color text for the cascade.

/// Reports whether a word is a color, as `attr(x type(<color>))` casts it.
///
/// Hexadecimal colors, the color functions and the named colors count. Invalid
/// forms such as a five digit hex value or an `rgb()` that mixes numbers and
/// percentages in the comma syntax do not count.
pub fn is_color(text: &str) -> bool {
    let cleaned = strip_comments(text);
    let text = cleaned.trim();
    if text.is_empty() {
        return false;
    }
    if let Some(hex) = text.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8)
            && hex.chars().all(|character| character.is_ascii_hexdigit());
    }
    if let Some(open) = text.find('(') {
        let name = text.get(..open).unwrap_or("").trim();
        let Some(inner) = text.get(open + 1..).and_then(|rest| rest.strip_suffix(')')) else {
            return false;
        };
        if !balanced(inner) {
            return false;
        }
        let lower = name.to_ascii_lowercase();
        return match lower.as_str() {
            "rgb" | "rgba" => valid_rgb(inner),
            "hsl" | "hsla" => valid_hsl(inner),
            "hwb" | "lab" | "lch" | "oklab" | "oklch" | "color" | "device-cmyk"
            | "contrast-color" => !inner.trim().is_empty(),
            "color-mix" => valid_color_mix(inner),
            "light-dark" => {
                let args = split_commas(inner);
                args.len() == 2 && args.iter().all(|part| is_color(part))
            }
            _ => false,
        };
    }
    COLOR_NAMES
        .split_whitespace()
        .any(|name| name.eq_ignore_ascii_case(text))
}

/// Removes CSS comments, turning each one into a single space.
fn strip_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("/*") {
        out.push_str(&rest[..start]);
        out.push(' ');
        let after = &rest[start + 2..];
        match after.find("*/") {
            Some(end) => rest = &after[end + 2..],
            None => return out,
        }
    }
    out.push_str(rest);
    out
}

/// Reports whether every parenthesis in `text` is closed.
fn balanced(text: &str) -> bool {
    let mut depth = 0_i32;
    for character in text.chars() {
        match character {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth < 0 {
                    return false;
                }
            }
            _ => {}
        }
    }
    depth == 0
}

/// Splits function arguments at top-level commas, keeping empty parts.
fn split_commas(inner: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut start = 0;
    let mut depth = 0_i32;
    for (index, character) in inner.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                out.push(inner[start..index].trim());
                start = index + 1;
            }
            _ => {}
        }
    }
    out.push(inner[start..].trim());
    out
}

/// Splits space-syntax arguments into components, with `/` as its own part.
fn split_spaces(inner: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let mut depth = 0_i32;
    for character in inner.chars() {
        match character {
            '(' => {
                depth += 1;
                current.push(character);
            }
            ')' => {
                depth -= 1;
                current.push(character);
            }
            '/' if depth == 0 => {
                if !current.trim().is_empty() {
                    out.push(current.trim().to_owned());
                }
                current.clear();
                if !out.last().is_some_and(|part| part == "/") {
                    out.push("/".to_owned());
                }
            }
            c if c.is_whitespace() && depth == 0 => {
                if !current.trim().is_empty() {
                    out.push(current.trim().to_owned());
                    current.clear();
                }
            }
            _ => current.push(character),
        }
    }
    if !current.trim().is_empty() {
        out.push(current.trim().to_owned());
    }
    out
}

/// Reports whether a token is a plain number or a `calc()`-like function.
fn number(token: &str) -> bool {
    if token.eq_ignore_ascii_case("none") {
        return true;
    }
    if let Some(open) = token.find('(') {
        return token.ends_with(')') && token[..open].trim().eq_ignore_ascii_case("calc");
    }
    token.parse::<f32>().is_ok_and(|value| value.is_finite())
}

/// Reports whether a token is a percentage.
fn percentage(token: &str) -> bool {
    token.strip_suffix('%').is_some_and(|body| {
        body.trim()
            .parse::<f32>()
            .is_ok_and(|value| value.is_finite())
    })
}

/// Reports whether a token is an angle or a plain number.
fn hue(token: &str) -> bool {
    if token.eq_ignore_ascii_case("none") {
        return true;
    }
    if let Some(open) = token.find('(') {
        return token.ends_with(')') && token[..open].trim().eq_ignore_ascii_case("calc");
    }
    let lower = token.to_ascii_lowercase();
    let body = ["deg", "grad", "rad", "turn"]
        .iter()
        .find_map(|unit| lower.strip_suffix(unit))
        .unwrap_or(lower.as_str());
    body.trim()
        .parse::<f32>()
        .is_ok_and(|value| value.is_finite())
}

/// Reports whether an RGB channel is a number without a percent sign.
fn plain_number(token: &str) -> bool {
    if token.eq_ignore_ascii_case("none") {
        return false;
    }
    if let Some(open) = token.find('(') {
        return token.ends_with(')') && token[..open].trim().eq_ignore_ascii_case("calc");
    }
    token.parse::<f32>().is_ok_and(|value| value.is_finite())
}

/// Reports whether a token is a valid alpha value.
fn alpha(token: &str) -> bool {
    if token.eq_ignore_ascii_case("none") {
        return true;
    }
    if let Some(open) = token.find('(') {
        return token.ends_with(')') && token[..open].trim().eq_ignore_ascii_case("calc");
    }
    let body = token.strip_suffix('%').unwrap_or(token);
    body.trim()
        .parse::<f32>()
        .is_ok_and(|value| value.is_finite())
}

/// Checks the arguments of `rgb()` or `rgba()`.
fn valid_rgb(inner: &str) -> bool {
    let inner = inner.trim();
    if inner.is_empty() {
        return false;
    }
    if starts_with_from(inner) {
        return true;
    }
    if inner.contains(',') {
        if inner.contains('/') {
            return false;
        }
        let parts = split_commas(inner);
        if parts.len() != 3 && parts.len() != 4 {
            return false;
        }
        let first_three = &parts[..3];
        if first_three
            .iter()
            .any(|part| part.is_empty() || part.contains(char::is_whitespace))
        {
            return false;
        }
        let all_percent = first_three.iter().all(|part| percentage(part));
        let all_plain = first_three.iter().all(|part| plain_number(part));
        if !all_percent && !all_plain {
            return false;
        }
        return parts.len() == 3 || (!parts[3].eq_ignore_ascii_case("none") && alpha(parts[3]));
    }
    let parts = split_spaces(inner);
    let (channels, slash) = match parts.iter().position(|part| part == "/") {
        Some(index) => (&parts[..index], Some(index)),
        None => (&parts[..], None),
    };
    if channels.len() != 3 {
        return false;
    }
    if channels
        .iter()
        .any(|part| !(number(part) || percentage(part)))
    {
        return false;
    }
    match slash {
        Some(index) => index == 3 && parts.len() == 5 && alpha(&parts[index + 1]),
        None => parts.len() == 3,
    }
}

/// Checks the arguments of `hsl()` or `hsla()`.
fn valid_hsl(inner: &str) -> bool {
    let inner = inner.trim();
    if inner.is_empty() {
        return false;
    }
    if starts_with_from(inner) {
        return true;
    }
    if inner.contains(',') {
        if inner.contains('/') {
            return false;
        }
        let parts = split_commas(inner);
        if parts.len() != 3 && parts.len() != 4 {
            return false;
        }
        if parts
            .iter()
            .any(|part| part.is_empty() || part.contains(char::is_whitespace))
        {
            return false;
        }
        if !hue(parts[0]) || !percentage(parts[1]) || !percentage(parts[2]) {
            return false;
        }
        return parts.len() == 3 || (!parts[3].eq_ignore_ascii_case("none") && alpha(parts[3]));
    }
    let parts = split_spaces(inner);
    let (channels, has_slash) = match parts.iter().position(|part| part == "/") {
        Some(index) => (&parts[..index], true),
        None => (&parts[..], false),
    };
    if channels.len() != 3 {
        return false;
    }
    let second = |token: &str| percentage(token) || token.eq_ignore_ascii_case("none");
    if !hue(&channels[0]) || !second(&channels[1]) || !second(&channels[2]) {
        return false;
    }
    if has_slash {
        parts.len() == 5 && alpha(&parts[4])
    } else {
        parts.len() == 3
    }
}

/// Reports whether function arguments open the relative color `from` syntax.
fn starts_with_from(inner: &str) -> bool {
    inner.len() > 5
        && inner.as_bytes()[..4].eq_ignore_ascii_case(b"from")
        && inner.as_bytes()[4].is_ascii_whitespace()
}

/// Checks `color-mix()`: an interpolation method and at least two colors.
fn valid_color_mix(inner: &str) -> bool {
    let parts = split_commas(inner);
    if parts.len() < 3 {
        return false;
    }
    let method = parts[0].trim().to_ascii_lowercase();
    if !method.starts_with("in ") || method.len() <= 3 {
        return false;
    }
    parts[1..].iter().all(|part| !part.trim().is_empty())
}

/// The named colors of CSS Color 4 and the system colors, plus `transparent`
/// and `currentcolor`.
///
/// The list mirrors the table of `zip-layout::color`, which reads colors for
/// the painter; `zip-style` cannot depend on that crate.
const COLOR_NAMES: &str = "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor activeborder activecaption appworkspace background buttonface buttonhighlight buttonshadow buttontext captiontext canvas canvastext field fieldtext graytext highlight highlighttext inactiveborder inactivecaption inactivecaptiontext infobackground infotext linktext mark marktext menu menutext scrollbar selecteditem selecteditemtext threeddarkshadow threedface threedhighlight threedlightshadow threedshadow visitedtext window windowframe windowtext accentcolor accentcolortext";
