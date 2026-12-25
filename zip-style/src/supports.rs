//! Evaluation of `@supports` conditions.
//!
//! Only the conditions a local render can decide are evaluated: a declaration
//! whose syntax this engine accepts, `not`, `and`, `or` and parentheses around
//! them. An unknown function or selector condition is false.

use crate::property::PropertyId;
use zip_css::{Token, TokenKind, decode_escapes, tokenize};

/// Reports whether one `@supports` prelude holds for this engine.
pub(crate) fn condition_applies(prelude: &str) -> bool {
    let tokens = tokenize(prelude);
    let items = tokens.as_slice();
    let mut parser = ConditionParser { items };
    let Some(value) = parser.parse_or(0) else {
        return false;
    };
    let (value, next) = value;
    skip_trivia(items, next) == items.len() && value
}

/// One token block inside a declaration value.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Block {
    Function,
    Paren,
    Bracket,
    Brace,
}

struct ConditionParser<'a> {
    items: &'a [Token<'a>],
}

impl ConditionParser<'_> {
    /// Parses an `or` condition.
    ///
    /// `and` and `or` must not mix at one nesting level without parentheses;
    /// such a condition is invalid and makes the whole prelude false.
    fn parse_or(&mut self, mut index: usize) -> Option<(bool, usize)> {
        let (mut value, mut next, used_and, left_not) = self.parse_and(index)?;
        if (used_and || left_not) && self.keyword(skip_trivia(self.items, next), "or") {
            return None;
        }
        index = next;
        loop {
            next = skip_trivia(self.items, index);
            if !self.keyword(next, "or") {
                return Some((value, index));
            }
            let (right, after, right_and, right_not) = self.parse_and(next + 1)?;
            if right_and || right_not {
                return None;
            }
            value = value || right;
            index = after;
        }
    }

    /// Parses an `and` condition, reporting whether it used `and` or `not` at
    /// this nesting level.
    fn parse_and(&mut self, mut index: usize) -> Option<(bool, usize, bool, bool)> {
        let (mut value, mut next, left_not) = self.parse_unary(index)?;
        let mut used = false;
        index = next;
        loop {
            next = skip_trivia(self.items, index);
            if !self.keyword(next, "and") {
                return Some((value, index, used, left_not));
            }
            if left_not {
                return None;
            }
            let (right, after, right_not) = self.parse_unary(next + 1)?;
            if right_not {
                return None;
            }
            value = value && right;
            used = true;
            index = after;
        }
    }

    /// Parses `not <in-parens>` or one `<in-parens>`, reporting whether it
    /// used `not`.
    fn parse_unary(&mut self, index: usize) -> Option<(bool, usize, bool)> {
        let next = skip_trivia(self.items, index);
        if self.keyword(next, "not") {
            let (value, after) = self.parse_in_parens(next + 1)?;
            return Some((!value, after, true));
        }
        let (value, after) = self.parse_in_parens(next)?;
        Some((value, after, false))
    }

    /// Parses one parenthesized condition, declaration or function condition.
    fn parse_in_parens(&mut self, index: usize) -> Option<(bool, usize)> {
        let next = skip_trivia(self.items, index);
        let token = self.items.get(next)?;
        if token.kind == TokenKind::Function {
            let close = matching_close(
                self.items,
                next,
                TokenKind::LeftParen,
                TokenKind::RightParen,
            )?;
            let name = token
                .text
                .strip_suffix('(')
                .unwrap_or(token.text)
                .to_ascii_lowercase();
            let inner = &self.items[next + 1..close];
            let value = match name.as_str() {
                "selector" => {
                    let body: String = inner.iter().map(|item| item.text).collect();
                    zip_css::parse_selector_list_strict(&body).is_ok_and(|list| list.len() == 1)
                }
                "at-rule" => {
                    let start = skip_trivia(inner, 0);
                    inner.get(start).is_some_and(|item| {
                        item.kind == TokenKind::AtKeyword && {
                            let decoded = decode_escapes(item.text);
                            let name = decoded.strip_prefix('@').unwrap_or(&decoded);
                            at_rule_supported(name)
                        }
                    }) && skip_trivia(inner, start + 1) == inner.len()
                }
                // Any other function is a valid general-enclosed condition,
                // which is false.
                _ => false,
            };
            return Some((value, close + 1));
        }
        if token.kind != TokenKind::LeftParen {
            return None;
        }
        let close = matching_close(
            self.items,
            next,
            TokenKind::LeftParen,
            TokenKind::RightParen,
        )?;
        let inner = &self.items[next + 1..close];
        let first = skip_trivia(inner, 0);
        let is_condition = inner.get(first).is_some_and(|token| {
            token.kind == TokenKind::LeftParen
                || (token.kind == TokenKind::Ident && token.text.eq_ignore_ascii_case("not"))
        });
        let value = if is_condition {
            let mut parser = ConditionParser { items: inner };
            match parser.parse_or(0) {
                Some((value, end)) if skip_trivia(inner, end) == inner.len() => value,
                // An unexpected token or an invalid nesting makes the block a
                // general-enclosed condition, which is false.
                _ => false,
            }
        } else {
            match declaration_supported(inner) {
                Some(value) => value,
                // A parenthesized block that is neither a condition nor a
                // declaration is a general-enclosed condition, which is false.
                None => {
                    let empty = inner.get(first).is_none();
                    let general = empty
                        || inner.get(first).is_some_and(|token| {
                            matches!(
                                token.kind,
                                TokenKind::Ident | TokenKind::LeftParen | TokenKind::Function
                            )
                        });
                    if general {
                        false
                    } else {
                        return None;
                    }
                }
            }
        };
        Some((value, close + 1))
    }

    /// Reports whether the token at `index` is the given keyword.
    fn keyword(&self, index: usize, keyword: &str) -> bool {
        self.items.get(index).is_some_and(|token| {
            token.kind == TokenKind::Ident && token.text.eq_ignore_ascii_case(keyword)
        })
    }
}

/// Returns the index of the token that closes the block opened at `open`.
fn matching_close(
    items: &[Token<'_>],
    open: usize,
    opener: TokenKind,
    closer: TokenKind,
) -> Option<usize> {
    let mut depth = 0usize;
    let mut index = open;
    while index < items.len() {
        let kind = items[index].kind;
        let matches_open = if opener == TokenKind::LeftParen {
            kind == TokenKind::LeftParen || kind == TokenKind::Function
        } else {
            kind == opener
        };
        if matches_open {
            depth += 1;
        } else if kind == closer {
            depth -= 1;
            if depth == 0 {
                return Some(index);
            }
        }
        index += 1;
    }
    None
}

/// Evaluates one `property: value` condition.
fn declaration_supported(tokens: &[Token<'_>]) -> Option<bool> {
    let start = skip_trivia(tokens, 0);
    let name_token = tokens.get(start)?;
    if name_token.kind != TokenKind::Ident {
        return Some(false);
    }
    let after_name = skip_trivia(tokens, start + 1);
    if tokens.get(after_name).map(|token| token.kind) != Some(TokenKind::Colon) {
        return Some(false);
    }
    let decoded = decode_escapes(name_token.text);
    let custom = decoded.starts_with("--") && decoded.len() > 2;
    if !custom && decoded.starts_with("--") {
        return Some(false);
    }
    let value = &tokens[after_name + 1..];
    if custom {
        let value = strip_important(value);
        if value.is_empty() {
            return Some(true);
        }
        return Some(value_valid(value, true));
    }
    if !known_property(&decoded) {
        return Some(false);
    }
    let value = strip_important(value);
    if value.is_empty() || !value_valid(value, false) {
        return Some(false);
    }
    if !env_functions_valid(value) {
        return Some(false);
    }
    if is_color_property(&decoded) {
        let text: String = value.iter().map(|token| token.text).collect();
        let text = text.trim();
        let wide = ["inherit", "initial", "unset", "revert", "revert-rule"]
            .iter()
            .any(|keyword| text.eq_ignore_ascii_case(keyword));
        // A `var()` or `env()` substitution is assumed valid at parse time.
        let deferred = text.contains("var(") || text.contains("env(");
        if !wide && !deferred && !crate::cascade::color::is_color(text) {
            return Some(false);
        }
    }
    Some(true)
}

/// Removes one trailing `!important` from a declaration value.
fn strip_important<'a>(tokens: &'a [Token<'a>]) -> &'a [Token<'a>] {
    let mut last = tokens.len();
    while last > 0 && is_trivia(tokens[last - 1].kind) {
        last -= 1;
    }
    if last == 0 {
        return tokens;
    }
    if tokens[last - 1].kind != TokenKind::Ident
        || !tokens[last - 1].text.eq_ignore_ascii_case("important")
    {
        return tokens;
    }
    let mut bang = last - 1;
    while bang > 0 && is_trivia(tokens[bang - 1].kind) {
        bang -= 1;
    }
    if bang == 0 || tokens[bang - 1].kind != TokenKind::Delim('!') {
        return tokens;
    }
    &tokens[..bang - 1]
}

/// Reports whether a declaration value has valid declaration tokens.
fn value_valid(tokens: &[Token<'_>], custom: bool) -> bool {
    let mut stack: Vec<(TokenKind, Block)> = Vec::new();
    let mut has_content = false;
    for token in tokens {
        if !matches!(token.kind, TokenKind::Whitespace | TokenKind::Comment) {
            has_content = true;
        }
        match token.kind {
            TokenKind::BadString | TokenKind::BadUrl => return false,
            TokenKind::Function => stack.push((TokenKind::RightParen, Block::Function)),
            TokenKind::LeftParen => stack.push((TokenKind::RightParen, Block::Paren)),
            TokenKind::LeftBracket => stack.push((TokenKind::RightBracket, Block::Bracket)),
            TokenKind::LeftBrace => stack.push((TokenKind::RightBrace, Block::Brace)),
            TokenKind::Semicolon | TokenKind::Delim('!') => {
                if matches!(stack.last(), None | Some((_, Block::Function))) {
                    return false;
                }
            }
            TokenKind::Colon => {
                // A top-level colon cannot be part of one declaration value;
                // it separates two declarations, as in `(width: 0 or
                // height: 0)`, which is not a declaration.
                if !custom && matches!(stack.last(), None | Some((_, Block::Function))) {
                    return false;
                }
            }
            TokenKind::RightParen | TokenKind::RightBracket | TokenKind::RightBrace => {
                let Some((closer, _)) = stack.pop() else {
                    return false;
                };
                if closer != token.kind {
                    return false;
                }
            }
            _ => {}
        }
    }
    if !stack.is_empty() {
        return false;
    }
    if !custom && !has_content {
        return false;
    }
    true
}

/// Reports whether a property takes one color value.
fn is_color_property(name: &str) -> bool {
    [
        "color",
        "-webkit-text-fill-color",
        "background-color",
        "outline-color",
        "text-decoration-color",
        "border-color",
        "border-top-color",
        "border-right-color",
        "border-bottom-color",
        "border-left-color",
        "border-block-color",
        "border-inline-color",
        "column-rule-color",
        "row-rule-color",
        "rule-color",
        "text-emphasis-color",
        "caret-color",
        "accent-color",
        "flood-color",
        "lighting-color",
        "stop-color",
    ]
    .iter()
    .any(|property| property.eq_ignore_ascii_case(name))
}

/// Reports whether the engine supports an at-rule named in `at-rule()`.
fn at_rule_supported(name: &str) -> bool {
    [
        "supports",
        "media",
        "import",
        "charset",
        "namespace",
        "font-face",
        "keyframes",
        "page",
        "layer",
        "container",
        "property",
        "counter-style",
        "font-feature-values",
        "starting-style",
        "scope",
        "view-transition",
        "position-try",
        "font-palette-values",
    ]
    .iter()
    .any(|rule| rule.eq_ignore_ascii_case(name))
}

/// Reports whether the engine knows a property name.
fn known_property(name: &str) -> bool {
    if PropertyId::from_name(name).is_some() {
        return true;
    }
    [
        "margin",
        "padding",
        "background",
        "border",
        "border-top",
        "border-right",
        "border-bottom",
        "border-left",
        "border-radius",
        "border-width",
        "border-style",
        "border-color",
        "text-decoration",
        "outline",
        "inset",
        "overflow",
        "font",
        "gap",
        "grid-gap",
        "grid-row-gap",
        "grid-column-gap",
        "grid-column",
        "grid-row",
        "grid-area",
        "grid-template",
        "grid",
        "flex",
        "flex-flow",
        "columns",
        "place-items",
        "place-self",
        "place-content",
        "rule",
        "row-rule",
        "column-rule",
        "rule-inset",
        "row-rule-inset",
        "column-rule-inset",
        "rule-break",
        "row-rule-break",
        "column-rule-break",
        "inline-size",
        "block-size",
        "overflow-x",
        "overflow-y",
    ]
    .iter()
    .any(|property| property.eq_ignore_ascii_case(name))
}

/// Reports whether every `env()` function has a valid argument.
///
/// The argument is a <declaration-value> at parse time: the name must not be
/// empty or hold a brace block, and a brace-wrapped fallback cannot be
/// followed by more tokens.
fn env_functions_valid(tokens: &[Token<'_>]) -> bool {
    let mut index = 0;
    while index < tokens.len() {
        let token = &tokens[index];
        if token.kind == TokenKind::Function {
            let name = token.text.strip_suffix('(').unwrap_or(token.text);
            if name.eq_ignore_ascii_case("env") {
                let Some(close) =
                    matching_close(tokens, index, TokenKind::LeftParen, TokenKind::RightParen)
                else {
                    return false;
                };
                let inner = &tokens[index + 1..close];
                if !env_argument_valid(inner) || !env_functions_valid(inner) {
                    return false;
                }
                index = close + 1;
                continue;
            }
        }
        index += 1;
    }
    true
}

/// Checks the tokens inside one `env()` call.
fn env_argument_valid(tokens: &[Token<'_>]) -> bool {
    let mut depth = 0usize;
    let mut comma = None;
    for (index, token) in tokens.iter().enumerate() {
        match token.kind {
            TokenKind::Function
            | TokenKind::LeftParen
            | TokenKind::LeftBracket
            | TokenKind::LeftBrace => depth += 1,
            TokenKind::RightParen | TokenKind::RightBracket | TokenKind::RightBrace => {
                depth = depth.saturating_sub(1);
            }
            TokenKind::Comma if depth == 0 => {
                comma = Some(index);
                break;
            }
            _ => {}
        }
    }
    let name = match comma {
        Some(index) => &tokens[..index],
        None => tokens,
    };
    let mut name_start = 0;
    while name_start < name.len() && is_trivia(name[name_start].kind) {
        name_start += 1;
    }
    let mut name_end = name.len();
    while name_end > name_start && is_trivia(name[name_end - 1].kind) {
        name_end -= 1;
    }
    if name_start >= name_end {
        return false;
    }
    if name[name_start..name_end]
        .iter()
        .any(|token| matches!(token.kind, TokenKind::LeftBrace | TokenKind::RightBrace))
    {
        return false;
    }
    let Some(comma) = comma else {
        return true;
    };
    let fallback = &tokens[comma + 1..];
    let mut start = 0;
    while start < fallback.len() && is_trivia(fallback[start].kind) {
        start += 1;
    }
    if fallback.get(start).map(|token| token.kind) == Some(TokenKind::LeftBrace) {
        let Some(close) =
            matching_close(fallback, start, TokenKind::LeftBrace, TokenKind::RightBrace)
        else {
            return false;
        };
        if fallback[close + 1..]
            .iter()
            .any(|token| !is_trivia(token.kind))
        {
            return false;
        }
    }
    true
}

/// Skips whitespace and comment tokens from `index`.
fn skip_trivia(items: &[Token<'_>], mut index: usize) -> usize {
    while items.get(index).is_some_and(|token| is_trivia(token.kind)) {
        index += 1;
    }
    index
}

fn is_trivia(kind: TokenKind) -> bool {
    matches!(kind, TokenKind::Whitespace | TokenKind::Comment)
}
