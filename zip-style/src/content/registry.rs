//! Parsed `@counter-style` rules of the current document.
//!
//! The custom styles are kept in a thread-local list because the cascade and
//! layout read them while they format markers and `counter()` values. The list
//! is rebuilt from the `<style>` elements at the start of each document walk.

use std::cell::RefCell;

/// One `@counter-style` definition as written, with descriptors parsed.
#[derive(Clone, Debug, Default)]
pub(super) struct CustomStyle {
    /// The counter style name, case-sensitive.
    pub(super) name: String,
    /// The `system` keyword and its argument, when declared.
    pub(super) system: Option<CustomSystem>,
    /// The `symbols` list, when declared.
    pub(super) symbols: Option<Vec<String>>,
    /// The `additive-symbols` tuples, when declared.
    pub(super) additive: Option<Vec<(i32, String)>>,
    /// The `range` list, when declared.
    pub(super) range: Option<Vec<(i32, i32)>>,
    /// The `negative` prefix and suffix, when declared.
    pub(super) negative: Option<(String, String)>,
    /// The `fallback` name, when declared.
    pub(super) fallback: Option<String>,
    /// The `pad` width and symbol, when declared.
    pub(super) pad: Option<(u32, String)>,
    /// The `prefix` text, when declared.
    pub(super) prefix: Option<String>,
    /// The `suffix` text, when declared.
    pub(super) suffix: Option<String>,
}

/// The `system` descriptor of one custom counter style.
#[derive(Clone, Debug)]
pub(super) enum CustomSystem {
    /// `cyclic`
    Cyclic,
    /// `fixed`, with its start value.
    Fixed(i32),
    /// `symbolic`
    Symbolic,
    /// `alphabetic`
    Alphabetic,
    /// `numeric`
    Numeric,
    /// `additive`
    Additive,
    /// `extends`, with the parent style name.
    Extends(String),
}

thread_local! {
    static STYLES: RefCell<Vec<CustomStyle>> = const { RefCell::new(Vec::new()) };
    static MARKER_RULES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Reports whether the document style sheets have a `::marker` rule with `content`.
pub(super) fn has_marker_rules() -> bool {
    MARKER_RULES.with(|flag| flag.get())
}

/// Removes all custom styles of the previous document.
pub(super) fn clear() {
    STYLES.with(|styles| styles.borrow_mut().clear());
    MARKER_RULES.with(|flag| flag.set(false));
}

/// Adds one parsed custom style, replacing an earlier style of the same name.
pub(super) fn define(style: CustomStyle) {
    STYLES.with(|styles| {
        let mut styles = styles.borrow_mut();
        if let Some(existing) = styles.iter_mut().find(|entry| entry.name == style.name) {
            *existing = style;
        } else {
            styles.push(style);
        }
    });
}

/// Returns one custom style by name, comparing names case-sensitively.
pub(super) fn lookup(name: &str) -> Option<CustomStyle> {
    let name = name.trim();
    STYLES.with(|styles| {
        styles
            .borrow()
            .iter()
            .find(|style| style.name == name)
            .cloned()
    })
}

/// Reads the text of every `<style>` child of a node.
fn style_text(document: &zip_dom::Document, node: zip_dom::NodeId, out: &mut String) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(element) = current.as_element()
        && !element.qualified_name().eq_ignore_ascii_case("style")
    {
        return;
    }
    if let Some(text) = current
        .data()
        .as_text()
        .or_else(|| current.data().as_cdata())
    {
        out.push_str(text);
        return;
    }
    for child in current.children() {
        style_text(document, *child, out);
    }
}

/// Rebuilds the custom style list from the `<style>` elements of `document`.
pub(super) fn scan_document(document: &zip_dom::Document) {
    clear();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let Some(element) = current.as_element() {
            if element.qualified_name().eq_ignore_ascii_case("style") {
                let mut text = String::new();
                style_text(document, node, &mut text);
                if marker_content_rule(&text) {
                    MARKER_RULES.with(|flag| flag.set(true));
                }
                parse_stylesheet(&text);
                continue;
            }
        }
        for child in current.children() {
            stack.push(*child);
        }
    }
}

/// Reports whether a style sheet has a `::marker` rule that sets `content`.
fn marker_content_rule(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    let mut index = 0;
    while let Some(offset) = lower[index..].find("::marker") {
        let at = index + offset + "::marker".len();
        if let Some(open_rel) = lower[at..].find('{') {
            let open = at + open_rel;
            if let Some(close_rel) = lower[open..].find('}') {
                let block = &lower[open + 1..open + close_rel];
                if block_has_content(block) {
                    return true;
                }
                index = open + close_rel + 1;
                continue;
            }
        }
        index = at;
    }
    false
}

/// Reports whether a declaration block sets the `content` property.
fn block_has_content(block: &str) -> bool {
    let bytes = block.as_bytes();
    let mut index = 0;
    while let Some(offset) = block[index..].find("content") {
        let start = index + offset;
        let before_ok = start == 0
            || !(bytes[start - 1].is_ascii_alphanumeric()
                || bytes[start - 1] == b'-'
                || bytes[start - 1] == b'_');
        let mut after = start + "content".len();
        while after < bytes.len() && bytes[after].is_ascii_whitespace() {
            after += 1;
        }
        if before_ok && bytes.get(after) == Some(&b':') {
            return true;
        }
        index = start + "content".len();
    }
    false
}

/// Parses every `@counter-style` rule in one style sheet text.
fn parse_stylesheet(text: &str) {
    let lower = text.to_ascii_lowercase();
    let needle = "@counter-style";
    let mut index = 0;
    while let Some(offset) = lower[index..].find(needle) {
        let start = index + offset + needle.len();
        let Some((name, after_name)) = read_ident(text, start) else {
            index = start;
            continue;
        };
        let Some(open) = text[after_name..].find('{').map(|at| after_name + at) else {
            break;
        };
        let Some(close) = block_end(text, open) else {
            break;
        };
        let block = &text[open + 1..close];
        if !reserved_counter_name(&name)
            && let Some(style) = parse_rule(&name, block)
        {
            define(style);
        }
        index = close + 1;
    }
}

/// Reports whether a name cannot name an `@counter-style` rule.
fn reserved_counter_name(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "none"
            | "initial"
            | "inherit"
            | "unset"
            | "default"
            | "revert"
            | "revert-layer"
            | "decimal"
            | "disc"
            | "square"
            | "circle"
            | "disclosure-open"
            | "disclosure-closed"
    )
}

/// Parses the descriptor block of one `@counter-style` rule.
fn parse_rule(name: &str, block: &str) -> Option<CustomStyle> {
    let mut style = CustomStyle {
        name: name.trim().to_owned(),
        ..CustomStyle::default()
    };
    for declaration in split_declarations(block) {
        let Some(colon) = declaration.find(':') else {
            continue;
        };
        let descriptor = declaration[..colon].trim().to_ascii_lowercase();
        let value = declaration[colon + 1..].trim();
        match descriptor.as_str() {
            "system" => {
                if let Some(system) = parse_system(value) {
                    style.system = Some(system);
                }
            }
            "symbols" => {
                if let Some(list) = parse_symbol_list(value) {
                    style.symbols = Some(list);
                }
            }
            "additive-symbols" => {
                if let Some(list) = parse_additive(value) {
                    style.additive = Some(list);
                }
            }
            "range" => {
                if let Some(range) = parse_range(value) {
                    style.range = Some(range);
                }
            }
            "negative" => {
                if let Some(negative) = parse_negative(value) {
                    style.negative = Some(negative);
                }
            }
            "fallback" => {
                if let Some(fallback) = parse_fallback(value) {
                    style.fallback = Some(fallback);
                }
            }
            "pad" => {
                if let Some(pad) = parse_pad(value) {
                    style.pad = Some(pad);
                }
            }
            "prefix" => {
                if let Some(prefix) = parse_symbol_list(value)
                    && prefix.len() == 1
                {
                    style.prefix = Some(prefix[0].clone());
                }
            }
            "suffix" => {
                if let Some(suffix) = parse_symbol_list(value)
                    && suffix.len() == 1
                {
                    style.suffix = Some(suffix[0].clone());
                }
            }
            _ => {}
        }
    }
    rule_is_valid(&style).then_some(style)
}

/// Reports whether a parsed rule defines a counter style.
fn rule_is_valid(style: &CustomStyle) -> bool {
    match &style.system {
        Some(CustomSystem::Extends(_)) => style.symbols.is_none() && style.additive.is_none(),
        Some(CustomSystem::Cyclic)
        | Some(CustomSystem::Fixed(_))
        | Some(CustomSystem::Symbolic) => {
            style.symbols.as_ref().is_some_and(|list| !list.is_empty())
        }
        Some(CustomSystem::Alphabetic) | Some(CustomSystem::Numeric) => {
            style.symbols.as_ref().is_some_and(|list| list.len() >= 2)
        }
        Some(CustomSystem::Additive) => {
            style.additive.as_ref().is_some_and(|list| !list.is_empty())
        }
        None => {
            if style.additive.is_some() {
                style.additive.as_ref().is_some_and(|list| !list.is_empty())
            } else {
                style.symbols.as_ref().is_some_and(|list| !list.is_empty())
            }
        }
    }
}

/// Reads the `system` value.
fn parse_system(value: &str) -> Option<CustomSystem> {
    let mut tokens = Tokenizer::new(value);
    let (first, _) = tokens.ident()?;
    let system = match first.to_ascii_lowercase().as_str() {
        "cyclic" => CustomSystem::Cyclic,
        "symbolic" => CustomSystem::Symbolic,
        "alphabetic" => CustomSystem::Alphabetic,
        "numeric" => CustomSystem::Numeric,
        "additive" => CustomSystem::Additive,
        "fixed" => {
            tokens.skip_whitespace();
            let start = if tokens.peek_is_integer() {
                tokens.integer().unwrap_or(1)
            } else {
                1
            };
            CustomSystem::Fixed(start)
        }
        "extends" => {
            let (parent, _) = tokens.ident()?;
            CustomSystem::Extends(parent)
        }
        _ => return None,
    };
    tokens.skip_whitespace();
    if !tokens.at_end() {
        return None;
    }
    Some(system)
}

/// Splits a descriptor block at top-level semicolons.
fn split_declarations(block: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut start = 0;
    let mut depth = 0usize;
    let mut quote: Option<char> = None;
    let mut chars = block.char_indices().peekable();
    while let Some((index, character)) = chars.next() {
        if let Some(current) = quote {
            if character == '\\' {
                chars.next();
            } else if character == current {
                quote = None;
            }
            continue;
        }
        match character {
            '"' | '\'' => quote = Some(character),
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth = depth.saturating_sub(1),
            ';' if depth == 0 => {
                out.push(block[start..index].to_owned());
                start = index + 1;
            }
            _ => {}
        }
    }
    let tail = block[start..].trim();
    if !tail.is_empty() {
        out.push(tail.to_owned());
    }
    out
}

/// Returns the index of the brace that closes the block opened at `open`.
fn block_end(text: &str, open: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut quote: Option<char> = None;
    let mut chars = text[open..].char_indices().peekable();
    while let Some((offset, character)) = chars.next() {
        if let Some(current) = quote {
            if character == '\\' {
                chars.next();
            } else if character == current {
                quote = None;
            }
            continue;
        }
        match character {
            '"' | '\'' => quote = Some(character),
            '{' => depth += 1,
            '}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(open + offset);
                }
            }
            _ => {}
        }
    }
    None
}

/// Reads one identifier at `start` and returns it with the next position.
fn read_ident(text: &str, start: usize) -> Option<(String, usize)> {
    let mut tokenizer = Tokenizer::new(text);
    tokenizer.skip_whitespace_to(start)?;
    tokenizer.ident()
}

/// Unescapes CSS backslash escapes in one identifier or string body.
fn unescape_css(text: &str) -> String {
    let mut out = String::new();
    let mut chars = text.chars().peekable();
    while let Some(character) = chars.next() {
        if character != '\\' {
            out.push(character);
            continue;
        }
        let mut hex = String::new();
        while hex.len() < 6 && chars.peek().is_some_and(|next| next.is_ascii_hexdigit()) {
            if let Some(next) = chars.next() {
                hex.push(next);
            }
        }
        if !hex.is_empty() {
            if let Ok(value) = u32::from_str_radix(&hex, 16)
                && let Some(decoded) = char::from_u32(value)
            {
                out.push(decoded);
            }
            if chars.peek().is_some_and(|next| next.is_whitespace()) {
                chars.next();
            }
        } else if let Some(escaped) = chars.next() {
            out.push(escaped);
        }
    }
    out
}

/// Parses a whitespace-separated list of symbols, or `None` when malformed.
pub(super) fn parse_symbol_list(value: &str) -> Option<Vec<String>> {
    let mut tokenizer = Tokenizer::new(value);
    let mut out = Vec::new();
    loop {
        tokenizer.skip_whitespace();
        if tokenizer.at_end() {
            break;
        }
        let (symbol, _) = tokenizer.symbol()?;
        out.push(symbol);
    }
    (!out.is_empty()).then_some(out)
}

/// Parses an `additive-symbols` value into amount and symbol pairs.
fn parse_additive(value: &str) -> Option<Vec<(i32, String)>> {
    let mut tokenizer = Tokenizer::new(value);
    let mut out = Vec::new();
    loop {
        tokenizer.skip_whitespace_and_commas();
        if tokenizer.at_end() {
            break;
        }
        let save = tokenizer.position();
        let pair = if tokenizer.peek_is_integer() {
            let amount = tokenizer.integer()?;
            tokenizer.skip_whitespace();
            let (symbol, _) = tokenizer.symbol()?;
            Some((amount, symbol))
        } else {
            tokenizer.seek(save);
            let (symbol, _) = tokenizer.symbol()?;
            tokenizer.skip_whitespace();
            let amount = tokenizer.integer()?;
            Some((amount, symbol))
        };
        let (amount, symbol) = pair?;
        if amount < 0 {
            return None;
        }
        if let Some((previous, _)) = out.last()
            && amount >= *previous
        {
            return None;
        }
        out.push((amount, symbol));
    }
    (!out.is_empty()).then_some(out)
}

/// Parses a `range` value into low and high pairs.
fn parse_range(value: &str) -> Option<Vec<(i32, i32)>> {
    let trimmed = value.trim();
    if trimmed.eq_ignore_ascii_case("auto") {
        return Some(Vec::new());
    }
    let mut out = Vec::new();
    for part in trimmed.split(',') {
        let mut words = part.split_whitespace();
        let low_word = words.next()?;
        let high_word = words.next()?;
        if words.next().is_some() {
            return None;
        }
        let low = bound(low_word, true)?;
        let high = bound(high_word, false)?;
        if low > high {
            return None;
        }
        out.push((low, high));
    }
    (!out.is_empty()).then_some(out)
}

/// Reads one range bound, where `infinite` is the largest range bound.
fn bound(word: &str, low: bool) -> Option<i32> {
    if word.eq_ignore_ascii_case("infinite") {
        let infinite = super::styles::INFINITE;
        Some(if low { -infinite } else { infinite })
    } else {
        word.parse::<i32>().ok()
    }
}

/// Parses a `negative` value: one prefix and an optional suffix.
fn parse_negative(value: &str) -> Option<(String, String)> {
    let list = parse_symbol_list(value)?;
    match list.len() {
        1 => Some((list[0].clone(), String::new())),
        2 => Some((list[0].clone(), list[1].clone())),
        _ => None,
    }
}

/// Parses a `fallback` value: one counter style name.
fn parse_fallback(value: &str) -> Option<String> {
    let mut tokenizer = Tokenizer::new(value);
    let (name, _) = tokenizer.ident()?;
    tokenizer.skip_whitespace();
    if !tokenizer.at_end() {
        return None;
    }
    Some(name)
}

/// Parses a `pad` value: a width and one symbol, in either order.
fn parse_pad(value: &str) -> Option<(u32, String)> {
    let mut tokenizer = Tokenizer::new(value);
    let mut width: Option<u32> = None;
    let mut symbol: Option<String> = None;
    loop {
        tokenizer.skip_whitespace();
        if tokenizer.at_end() {
            break;
        }
        if tokenizer.peek_is_integer() {
            if width.is_some() {
                return None;
            }
            let amount = tokenizer.integer()?;
            if amount < 0 {
                return None;
            }
            width = Some(u32::try_from(amount).ok()?);
        } else {
            if symbol.is_some() {
                return None;
            }
            let (parsed, _) = tokenizer.symbol()?;
            symbol = Some(parsed);
        }
    }
    Some((width?, symbol?))
}

/// A reader over one CSS descriptor value.
struct Tokenizer<'a> {
    text: &'a str,
    pos: usize,
}

impl<'a> Tokenizer<'a> {
    /// Creates a reader at the start of `text`.
    fn new(text: &'a str) -> Self {
        Self { text, pos: 0 }
    }

    /// Returns the current byte position.
    fn position(&self) -> usize {
        self.pos
    }

    /// Moves to a byte position.
    fn seek(&mut self, pos: usize) {
        self.pos = pos;
    }

    /// Reports whether the reader is at the end of the value.
    fn at_end(&self) -> bool {
        self.pos >= self.text.len()
    }

    /// Advances past ASCII whitespace.
    fn skip_whitespace(&mut self) {
        let bytes = self.text.as_bytes();
        while self.pos < bytes.len() && bytes[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
    }

    /// Advances past whitespace and commas.
    fn skip_whitespace_and_commas(&mut self) {
        let bytes = self.text.as_bytes();
        while self.pos < bytes.len()
            && (bytes[self.pos].is_ascii_whitespace() || bytes[self.pos] == b',')
        {
            self.pos += 1;
        }
    }

    /// Skips whitespace up to at least `target`.
    fn skip_whitespace_to(&mut self, target: usize) -> Option<()> {
        if target > self.text.len() {
            return None;
        }
        self.pos = target;
        self.skip_whitespace();
        Some(())
    }

    /// Reports whether an integer starts at the current position.
    fn peek_is_integer(&self) -> bool {
        let bytes = self.text.as_bytes();
        let Some(byte) = bytes.get(self.pos) else {
            return false;
        };
        byte.is_ascii_digit()
            || (*byte == b'-' && bytes.get(self.pos + 1).is_some_and(u8::is_ascii_digit))
    }

    /// Reads a signed integer.
    fn integer(&mut self) -> Option<i32> {
        self.skip_whitespace();
        let bytes = self.text.as_bytes();
        let start = self.pos;
        if bytes.get(self.pos) == Some(&b'-') {
            self.pos += 1;
        }
        let digits = self.pos;
        while self.pos < bytes.len() && bytes[self.pos].is_ascii_digit() {
            self.pos += 1;
        }
        if self.pos == digits {
            self.pos = start;
            return None;
        }
        self.text[start..self.pos].parse::<i32>().ok()
    }

    /// Reads one CSS identifier, applying escapes.
    fn ident(&mut self) -> Option<(String, usize)> {
        self.skip_whitespace();
        let bytes = self.text.as_bytes();
        let start = self.pos;
        let first = *bytes.get(self.pos)?;
        let valid_start = first.is_ascii_alphabetic()
            || first == b'_'
            || first >= 0x80
            || first == b'\\'
            || (first == b'-'
                && bytes.get(self.pos + 1).is_some_and(|next| {
                    next.is_ascii_alphabetic() || *next == b'_' || *next == b'-' || *next >= 0x80
                }));
        if !valid_start {
            return None;
        }
        while self.pos < bytes.len() {
            let byte = bytes[self.pos];
            if byte == b'\\' {
                self.pos += 1;
                let mut count = 0;
                while self.pos < bytes.len() && bytes[self.pos].is_ascii_hexdigit() && count < 6 {
                    self.pos += 1;
                    count += 1;
                }
                if count == 0 {
                    if self.pos < bytes.len() {
                        self.pos += 1;
                    }
                } else if self.pos < bytes.len() && bytes[self.pos].is_ascii_whitespace() {
                    self.pos += 1;
                }
                continue;
            }
            if byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_' || byte >= 0x80 {
                self.pos += 1;
            } else {
                break;
            }
        }
        if self.pos == start {
            return None;
        }
        Some((unescape_css(&self.text[start..self.pos]), self.pos))
    }

    /// Reads one quoted string or identifier symbol.
    fn symbol(&mut self) -> Option<(String, usize)> {
        self.skip_whitespace();
        let bytes = self.text.as_bytes();
        let byte = *bytes.get(self.pos)?;
        if byte == b'"' || byte == b'\'' {
            let quote = byte;
            let start = self.pos + 1;
            let mut end = start;
            while end < bytes.len() {
                if bytes[end] == b'\\' {
                    end += 2;
                    continue;
                }
                if bytes[end] == quote {
                    break;
                }
                end += 1;
            }
            if end > bytes.len() {
                return None;
            }
            let body = self.text.get(start..end.min(bytes.len()))?;
            self.pos = (end + 1).min(bytes.len());
            return Some((unescape_css(body), self.pos));
        }
        self.ident()
    }
}
