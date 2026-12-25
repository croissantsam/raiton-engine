//! Counter style formatting.

use super::registry::{self, CustomStyle, CustomSystem};
use super::styles::{self, StyleDef, System};

/// One counter style resolved for formatting.
#[derive(Clone, Debug)]
struct RuntimeStyle {
    name: String,
    system: System,
    symbols: Vec<String>,
    additive: Vec<(i32, String)>,
    range: Vec<(i32, i32)>,
    negative: (String, String),
    fallback: String,
    pad: (u32, String),
    prefix: String,
    suffix: String,
}

/// Returns the marker suffix of a built-in style.
fn builtin_suffix(name: &str) -> &'static str {
    match name {
        "cjk-decimal"
        | "cjk-earthly-branch"
        | "cjk-heavenly-stem"
        | "cjk-ideographic"
        | "hiragana"
        | "hiragana-iroha"
        | "katakana"
        | "katakana-iroha"
        | "japanese"
        | "japanese-formal"
        | "japanese-informal"
        | "simp-chinese"
        | "simp-chinese-formal"
        | "simp-chinese-informal"
        | "trad-chinese"
        | "trad-chinese-formal"
        | "trad-chinese-informal" => "、",
        "korean-hangul"
        | "korean-hangul-formal"
        | "korean-hanja"
        | "korean-hanja-formal"
        | "korean-hanja-informal" => ", ",
        "disc" | "circle" | "square" | "disclosure-open" | "disclosure-closed" | "tally-mark"
        | "cjk-tally-mark" => " ",
        "ethiopic-numeric" => "/ ",
        "nko-ordinal" => " - ",
        _ => ". ",
    }
}

/// Converts one built-in style definition into a runtime style.
fn from_builtin(def: &StyleDef) -> RuntimeStyle {
    RuntimeStyle {
        name: def.name.to_owned(),
        system: def.system,
        symbols: def
            .symbols
            .iter()
            .map(|symbol| (*symbol).to_owned())
            .collect(),
        additive: def
            .additive
            .iter()
            .map(|(amount, symbol)| (*amount, (*symbol).to_owned()))
            .collect(),
        range: def.range.to_vec(),
        negative: (def.negative.0.to_owned(), def.negative.1.to_owned()),
        fallback: def.fallback.to_owned(),
        pad: (def.pad.0, def.pad.1.to_owned()),
        prefix: String::new(),
        suffix: builtin_suffix(def.name).to_owned(),
    }
}

/// Reports whether a custom style takes part in an `extends` cycle.
fn extends_cycle(name: &str) -> bool {
    let mut current = name.to_owned();
    for _ in 0..16 {
        let Some(custom) = registry::lookup(&current) else {
            return false;
        };
        match &custom.system {
            Some(CustomSystem::Extends(parent)) => {
                if parent == name {
                    return true;
                }
                current = parent.clone();
            }
            _ => return false,
        }
    }
    false
}

/// Resolves one style name, custom first and built-in second.
fn resolve_style(name: &str) -> Option<RuntimeStyle> {
    resolve_depth(name.trim(), 0)
}

/// Resolves one style name with a recursion depth limit for `extends`.
fn resolve_depth(name: &str, depth: usize) -> Option<RuntimeStyle> {
    if depth > 8 {
        return None;
    }
    if let Some(custom) = registry::lookup(name) {
        return resolve_custom(&custom, depth);
    }
    styles::lookup(name).map(from_builtin)
}

/// Resolves one custom style, folding the `extends` base when present.
fn resolve_custom(custom: &CustomStyle, depth: usize) -> Option<RuntimeStyle> {
    let extends = match &custom.system {
        Some(CustomSystem::Extends(parent)) => {
            if extends_cycle(&custom.name) {
                Some("decimal".to_owned())
            } else {
                Some(parent.clone())
            }
        }
        _ => None,
    };
    let mut base = if let Some(parent) = &extends {
        resolve_depth(parent, depth + 1).or_else(|| styles::lookup("decimal").map(from_builtin))?
    } else {
        RuntimeStyle {
            name: custom.name.clone(),
            system: System::Symbolic,
            symbols: Vec::new(),
            additive: Vec::new(),
            range: Vec::new(),
            negative: ("-".to_owned(), String::new()),
            fallback: "decimal".to_owned(),
            pad: (0, String::new()),
            prefix: String::new(),
            suffix: ". ".to_owned(),
        }
    };
    base.name = custom.name.clone();
    if let Some(system) = &custom.system {
        base.system = match system {
            CustomSystem::Cyclic => System::Cyclic,
            CustomSystem::Fixed(start) => System::Fixed(*start),
            CustomSystem::Symbolic => System::Symbolic,
            CustomSystem::Alphabetic => System::Alphabetic,
            CustomSystem::Numeric => System::Numeric,
            CustomSystem::Additive => System::Additive,
            CustomSystem::Extends(_) => base.system,
        };
    } else if custom.additive.is_some() {
        base.system = System::Additive;
    } else if custom.symbols.is_some() && extends.is_none() {
        base.system = System::Symbolic;
    }
    if let Some(symbols) = &custom.symbols {
        base.symbols = symbols.clone();
    }
    if let Some(additive) = &custom.additive {
        base.additive = additive.clone();
    }
    if let Some(range) = &custom.range {
        base.range = range.clone();
    }
    if let Some(negative) = &custom.negative {
        base.negative = negative.clone();
    }
    if let Some(fallback) = &custom.fallback {
        base.fallback = fallback.clone();
    }
    if let Some(pad) = &custom.pad {
        base.pad = pad.clone();
    }
    if let Some(prefix) = &custom.prefix {
        base.prefix = prefix.clone();
    }
    if let Some(suffix) = &custom.suffix {
        base.suffix = suffix.clone();
    }
    Some(base)
}

/// Reports whether a style uses the negative sign.
fn uses_negative(style: &RuntimeStyle) -> bool {
    matches!(
        style.system,
        System::Numeric
            | System::Alphabetic
            | System::Symbolic
            | System::Additive
            | System::ComplexCjk
            | System::Ethiopic
    )
}

/// Returns the value ranges of a style, using the auto range when empty.
fn ranges(style: &RuntimeStyle) -> Vec<(i32, i32)> {
    if !style.range.is_empty() {
        return style.range.clone();
    }
    let infinite = styles::INFINITE;
    match style.system {
        System::Cyclic | System::Fixed(_) | System::Numeric => vec![(-infinite, infinite)],
        System::Alphabetic | System::Symbolic => vec![(1, infinite)],
        System::Additive => vec![(0, infinite)],
        System::ComplexCjk => vec![(i32::MIN, i32::MAX)],
        System::Ethiopic => vec![(1, i32::MAX)],
    }
}

/// Reports whether a value is inside the ranges of a style.
fn in_range(style: &RuntimeStyle, value: i32) -> bool {
    ranges(style)
        .iter()
        .any(|(low, high)| value >= *low && value <= *high)
}

/// Parses the `symbols()` function notation into a runtime style, if present.
fn symbols_function_style(raw: &str) -> Option<RuntimeStyle> {
    let lower = raw.to_ascii_lowercase();
    let rest = lower.strip_prefix("symbols(")?;
    if !rest.ends_with(')') {
        return None;
    }
    let open = raw.find('(')?;
    let close = raw.rfind(')')?;
    if close <= open || !raw[close + 1..].trim().is_empty() {
        return None;
    }
    Some(parse_symbols_function(&raw[open + 1..close]))
}

/// Formats a counter value in one counter style, without prefix or suffix.
pub(super) fn format_counter(value: i32, style: &str) -> String {
    let raw = style.trim();

    let mut current = match symbols_function_style(raw) {
        Some(style) => style,
        None => match resolve_style(raw) {
            Some(style) => style,
            None => match resolve_style("decimal") {
                Some(style) => style,
                None => return value.to_string(),
            },
        },
    };
    for _ in 0..16 {
        if in_range(&current, value) {
            if let Some(text) = format_style(&current, value) {
                return text;
            }
        }
        let next = current.fallback.clone();
        if next == current.name {
            break;
        }
        let Some(style) = resolve_style(&next) else {
            break;
        };
        current = style;
    }
    value.to_string()
}

/// Parses the `symbols()` function notation into a runtime counter style.
fn parse_symbols_function(body: &str) -> RuntimeStyle {
    let mut system = System::Symbolic;
    let mut rest = body.trim();
    if let Some((word, next)) = first_word(rest) {
        match word.to_ascii_lowercase().as_str() {
            "cyclic" => {
                system = System::Cyclic;
                rest = next.trim_start();
            }
            "fixed" => {
                system = System::Fixed(1);
                rest = next.trim_start();
            }
            "symbolic" => {
                system = System::Symbolic;
                rest = next.trim_start();
            }
            "alphabetic" => {
                system = System::Alphabetic;
                rest = next.trim_start();
            }
            "numeric" => {
                system = System::Numeric;
                rest = next.trim_start();
            }
            "additive" => {
                system = System::Additive;
                rest = next.trim_start();
            }
            _ => {}
        }
    }
    RuntimeStyle {
        name: "symbols()".to_owned(),
        system,
        symbols: registry::parse_symbol_list(rest).unwrap_or_default(),
        additive: Vec::new(),
        range: Vec::new(),
        negative: ("-".to_owned(), String::new()),
        fallback: "decimal".to_owned(),
        pad: (0, String::new()),
        prefix: String::new(),
        suffix: " ".to_owned(),
    }
}

/// Splits the first whitespace-delimited word from text.
fn first_word(text: &str) -> Option<(&str, &str)> {
    let text = text.trim_start();
    if text.is_empty() {
        return None;
    }
    let end = text.find(char::is_whitespace).unwrap_or(text.len());
    Some((&text[..end], &text[end..]))
}

/// Formats one list marker: the style text with its prefix and suffix.
pub(super) fn format_marker(value: i32, style: &str) -> String {
    let raw = style.trim();
    if raw.starts_with('"') || raw.starts_with('\'') {
        if let Some((decoded, end)) = super::scan::read_string(raw, 0)
            && raw[end..].trim().is_empty()
        {
            return decoded;
        }
        return String::new();
    }
    let resolved = symbols_function_style(raw).or_else(|| resolve_style(raw));
    let (prefix, suffix) = resolved
        .as_ref()
        .map_or(("".to_owned(), ". ".to_owned()), |style| {
            (style.prefix.clone(), style.suffix.clone())
        });
    let core = format_counter(value, raw);
    format!("{prefix}{core}{suffix}")
}

/// Formats one value with the algorithm and descriptors of one style.
fn format_style(style: &RuntimeStyle, value: i32) -> Option<String> {
    let negative = value < 0 && uses_negative(style);
    let magnitude: i64 = if negative {
        i64::from(value).abs()
    } else {
        i64::from(value)
    };
    let mut text = match style.system {
        System::Cyclic => cyclic(style, value)?,
        System::Fixed(start) => fixed(style, value, start)?,
        System::Symbolic => symbolic(style, magnitude)?,
        System::Alphabetic => alphabetic(style, magnitude)?,
        System::Numeric => numeric(style, magnitude)?,
        System::Additive => additive(style, magnitude)?,
        System::ComplexCjk => complex_cjk(&style.name, magnitude)?,
        System::Ethiopic => ethiopic(magnitude)?,
    };
    if style.name == "nko-ordinal" {
        if magnitude % 10 == 1 {
            text.push('\u{0307}');
        } else {
            text.push('\u{0323}');
        }
    }
    let pad_length = style.pad.0 as usize;
    if pad_length > 0 && !style.pad.1.is_empty() {
        let mut width = display_length(&text);
        if negative {
            width += display_length(&style.negative.0) + display_length(&style.negative.1);
        }
        if width < pad_length {
            let mut padded = style.pad.1.repeat(pad_length - width);
            padded.push_str(&text);
            text = padded;
        }
    }
    if negative {
        text = format!("{}{}{}", style.negative.0, text, style.negative.1);
    }
    Some(text)
}

/// Counts the visible characters of a string, ignoring combining marks.
fn display_length(text: &str) -> usize {
    text.chars()
        .filter(|character| !is_combining(*character))
        .count()
}

/// Reports whether a character is a combining mark.
fn is_combining(character: char) -> bool {
    matches!(
        u32::from(character),
        0x0300..=0x036F
            | 0x1AB0..=0x1AFF
            | 0x1DC0..=0x1DFF
            | 0x20D0..=0x20FF
            | 0xFE20..=0xFE2F
    )
}

/// Cycles through the symbols of a style.
fn cyclic(style: &RuntimeStyle, value: i32) -> Option<String> {
    let symbols = &style.symbols;
    if symbols.is_empty() {
        return None;
    }
    let count = i64::from(symbols.len() as i32);
    let index = (i64::from(value) - 1).rem_euclid(count) as usize;
    symbols.get(index).cloned()
}

/// Maps one value to one symbol of a fixed style.
fn fixed(style: &RuntimeStyle, value: i32, start: i32) -> Option<String> {
    let offset = i64::from(value) - i64::from(start);
    if offset < 0 {
        return None;
    }
    let index = usize::try_from(offset).ok()?;
    style.symbols.get(index).cloned()
}

/// Repeats a symbol as the symbolic system says.
fn symbolic(style: &RuntimeStyle, value: i64) -> Option<String> {
    let symbols = &style.symbols;
    if symbols.is_empty() || value <= 0 {
        return None;
    }
    let count = symbols.len() as i64;
    let index = ((value - 1) % count) as usize;
    let rounds = (value - 1) / count + 1;
    if rounds > 1024 {
        return None;
    }
    let symbol = symbols.get(index)?;
    Some(symbol.repeat(rounds as usize))
}

/// Formats a value as bijective digits of an alphabetic style.
fn alphabetic(style: &RuntimeStyle, value: i64) -> Option<String> {
    let symbols = &style.symbols;
    if symbols.is_empty() || value <= 0 {
        return None;
    }
    let count = symbols.len() as i64;
    let mut remaining = value;
    let mut out = String::new();
    for _ in 0..256 {
        if remaining <= 0 {
            break;
        }
        remaining -= 1;
        let index = (remaining % count) as usize;
        let symbol = symbols.get(index)?;
        out.insert_str(0, symbol);
        remaining /= count;
    }
    if remaining > 0 {
        return None;
    }
    Some(out)
}

/// Formats a value as positional digits of a numeric style.
fn numeric(style: &RuntimeStyle, value: i64) -> Option<String> {
    let symbols = &style.symbols;
    if symbols.is_empty() {
        return None;
    }
    if value == 0 {
        return symbols.first().cloned();
    }
    let count = symbols.len() as i64;
    let mut remaining = value;
    let mut out = String::new();
    for _ in 0..256 {
        if remaining <= 0 {
            break;
        }
        let index = (remaining % count) as usize;
        let symbol = symbols.get(index)?;
        out.insert_str(0, symbol);
        remaining /= count;
    }
    if remaining > 0 {
        return None;
    }
    Some(out)
}

/// Formats a value with the additive tuples of a style.
fn additive(style: &RuntimeStyle, value: i64) -> Option<String> {
    let tuples = &style.additive;
    if value == 0 {
        if let Some((_, symbol)) = tuples.iter().find(|(amount, _)| *amount == 0) {
            return Some(symbol.clone());
        }
        return None;
    }
    let mut remaining = value;
    let mut out = String::new();
    for (amount, symbol) in tuples {
        if *amount <= 0 {
            continue;
        }
        let amount = i64::from(*amount);
        while remaining >= amount {
            out.push_str(symbol);
            remaining -= amount;
            if out.len() > 4096 {
                return None;
            }
        }
    }
    if remaining != 0 {
        return None;
    }
    Some(out)
}

/// The separator that marks one hundred in the ethiopic-numeric style.
const ETHIOPIC_HUNDRED: char = '\u{137B}';

/// The separator that marks ten thousand in the ethiopic-numeric style.
const ETHIOPIC_TEN_THOUSAND: char = '\u{137C}';

/// Formats a positive value in the ethiopic-numeric counter style.
fn ethiopic(value: i64) -> Option<String> {
    if value <= 0 || value > i64::from(i32::MAX) {
        return None;
    }
    if value == 1 {
        return Some("\u{1369}".to_owned());
    }
    let text = value.to_string();
    let bytes = text.as_bytes();
    let mut groups = Vec::new();
    let mut end = bytes.len();
    while end > 0 {
        let start = end.saturating_sub(2);
        let group: i32 = text[start..end].parse().ok()?;
        groups.push(group);
        end = start;
    }
    let last = groups.len() - 1;
    let mut parts = Vec::new();
    for (index, group) in groups.iter().enumerate() {
        let value = *group;
        let mut part = String::new();
        let remove = value == 0 || (index == last && value == 1) || (index % 2 == 1 && value == 1);
        if !remove {
            let tens = (value / 10) as u32;
            let ones = (value % 10) as u32;
            if tens > 0 {
                part.push(char::from_u32(0x1371 + tens)?);
            }
            if ones > 0 {
                part.push(char::from_u32(0x1368 + ones)?);
            }
        }
        if index % 2 == 1 && value != 0 {
            part.push(ETHIOPIC_HUNDRED);
        } else if index % 2 == 0 && index != 0 {
            part.push(ETHIOPIC_TEN_THOUSAND);
        }
        parts.push(part);
    }
    parts.reverse();
    Some(parts.concat())
}

/// The formal or informal East Asian numbering form of one style.
#[derive(Clone, Copy, PartialEq)]
enum CjkForm {
    ChineseInformal,
    ChineseFormal,
    JapaneseInformal,
    JapaneseFormal,
    KoreanHangul,
    KoreanInformal,
    KoreanFormal,
}

/// The characters of one East Asian style.
struct CjkCharacters {
    digits: [&'static str; 10],
    markers: [&'static str; 3],
    groups: [&'static str; 3],
}

/// Returns the character table of one East Asian style.
fn cjk_characters(name: &str) -> Option<(CjkForm, CjkCharacters)> {
    const SIMP_INFORMAL: [&str; 10] = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
    const SIMP_FORMAL: [&str; 10] = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"];
    const TRAD_FORMAL: [&str; 10] = ["零", "壹", "貳", "參", "肆", "伍", "陸", "柒", "捌", "玖"];
    const JAPANESE_INFORMAL: [&str; 10] =
        ["〇", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
    const JAPANESE_FORMAL: [&str; 10] =
        ["零", "壱", "弐", "参", "四", "伍", "六", "七", "八", "九"];
    const HANGUL: [&str; 10] = ["영", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
    const INFORMAL_MARKERS: [&str; 3] = ["十", "百", "千"];
    const FORMAL_MARKERS: [&str; 3] = ["拾", "佰", "仟"];
    const JAPANESE_FORMAL_MARKERS: [&str; 3] = ["拾", "百", "阡"];
    const SIMP_GROUPS: [&str; 3] = ["万", "亿", "万亿"];
    const TRAD_GROUPS: [&str; 3] = ["萬", "億", "兆"];
    const JAPANESE_GROUPS: [&str; 3] = ["万", "億", "兆"];
    const HANGUL_GROUPS: [&str; 3] = ["만", "억", "조"];
    let (form, digits, markers, groups) = match name {
        "simp-chinese" | "simp-chinese-informal" => (
            CjkForm::ChineseInformal,
            SIMP_INFORMAL,
            INFORMAL_MARKERS,
            SIMP_GROUPS,
        ),
        "simp-chinese-formal" => (
            CjkForm::ChineseFormal,
            SIMP_FORMAL,
            FORMAL_MARKERS,
            SIMP_GROUPS,
        ),
        "trad-chinese" | "trad-chinese-informal" | "cjk-ideographic" => (
            CjkForm::ChineseInformal,
            SIMP_INFORMAL,
            INFORMAL_MARKERS,
            TRAD_GROUPS,
        ),
        "trad-chinese-formal" => (
            CjkForm::ChineseFormal,
            TRAD_FORMAL,
            FORMAL_MARKERS,
            TRAD_GROUPS,
        ),
        "japanese" | "japanese-informal" => (
            CjkForm::JapaneseInformal,
            JAPANESE_INFORMAL,
            INFORMAL_MARKERS,
            JAPANESE_GROUPS,
        ),
        "japanese-formal" => (
            CjkForm::JapaneseFormal,
            JAPANESE_FORMAL,
            JAPANESE_FORMAL_MARKERS,
            JAPANESE_GROUPS,
        ),
        "korean-hangul" | "korean-hangul-formal" => (
            CjkForm::KoreanHangul,
            HANGUL,
            INFORMAL_MARKERS,
            HANGUL_GROUPS,
        ),
        "korean-hanja" | "korean-hanja-informal" => (
            CjkForm::KoreanInformal,
            SIMP_INFORMAL,
            INFORMAL_MARKERS,
            TRAD_GROUPS,
        ),
        "korean-hanja-formal" => (
            CjkForm::KoreanFormal,
            TRAD_FORMAL,
            INFORMAL_MARKERS,
            TRAD_GROUPS,
        ),
        _ => return None,
    };
    Some((
        form,
        CjkCharacters {
            digits,
            markers,
            groups,
        },
    ))
}

/// Formats a value with the extended East Asian algorithm.
fn complex_cjk(name: &str, value: i64) -> Option<String> {
    let (form, characters) = cjk_characters(name)?;
    if value == 0 {
        return Some(characters.digits[0].to_owned());
    }
    let mut groups = Vec::new();
    let mut remaining = value;
    while remaining > 0 {
        groups.push(remaining % 10000);
        remaining /= 10000;
    }
    if groups.len() > 4 {
        return None;
    }
    let korean = matches!(
        form,
        CjkForm::KoreanHangul | CjkForm::KoreanInformal | CjkForm::KoreanFormal
    );
    let mut parts = Vec::new();
    let length = groups.len();
    for group_index in (0..length).rev() {
        let group_value = groups[group_index];
        let mut digits = Vec::new();
        let mut rest = group_value;
        while rest > 0 {
            digits.push((rest % 10) as u8);
            rest /= 10;
        }
        if group_index != length - 1 {
            while digits.len() < 4 {
                digits.push(0);
            }
        }
        let mut part = String::new();
        for digit_index in (0..digits.len()).rev() {
            let digit = digits[digit_index];
            let mut drop = false;
            if form == CjkForm::ChineseInformal {
                drop |= (10..20).contains(&group_value) && digit_index == 1;
            }
            if matches!(form, CjkForm::JapaneseInformal | CjkForm::KoreanInformal) {
                drop |= digit == 1 && digit_index != 0;
            }
            if form == CjkForm::KoreanInformal {
                drop |= group_index == 1 && group_value == 1 && digit_index == 0;
            }
            if matches!(
                form,
                CjkForm::JapaneseInformal
                    | CjkForm::JapaneseFormal
                    | CjkForm::KoreanHangul
                    | CjkForm::KoreanInformal
                    | CjkForm::KoreanFormal
            ) {
                drop |= digit == 0;
            }
            if matches!(form, CjkForm::ChineseInformal | CjkForm::ChineseFormal) {
                let all_zero_lower = digits[..=digit_index].iter().all(|entry| *entry == 0);
                drop |= all_zero_lower;
                drop |= digit == 0 && digit_index != 3 && digits.get(digit_index + 1) == Some(&0);
            }
            if !drop {
                part.push_str(characters.digits[usize::from(digit)]);
            }
            if digit != 0 && digit_index != 0 {
                part.push_str(characters.markers[digit_index - 1]);
            }
        }
        if group_value != 0 && group_index != 0 {
            part.push_str(characters.groups[group_index - 1]);
        }
        if !part.is_empty() {
            parts.push(part);
        }
    }
    if korean {
        Some(parts.join(" "))
    } else {
        Some(parts.concat())
    }
}
