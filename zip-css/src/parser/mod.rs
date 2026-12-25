//! Stylesheet parser built on the tokenizer.
//!
//! The parser recovers from ordinary CSS errors: a rule without a block is
//! dropped, an unclosed block ends at end of input, and a malformed declaration
//! is skipped. The only fatal condition is nesting deeper than
//! [`MAX_NESTING_DEPTH`].
//!
//! Declarations keep slices of the input, so a parsed stylesheet allocates one
//! vector per rule plus one token buffer for the whole stylesheet.

mod declaration;
mod error;
mod rule;

use crate::token::{Token, TokenKind};
use crate::tokenize;

pub use declaration::Declaration;
pub use error::ParseError;
pub use rule::{AtRule, QualifiedRule, Stylesheet};

/// Largest block or bracket nesting the parser tracks.
///
/// Deeper input returns [`ParseError::MaxNestingDepth`] instead of spending
/// unbounded time and memory on it.
pub const MAX_NESTING_DEPTH: usize = 64;

/// Parses a stylesheet.
///
/// Qualified rules keep their selector text and declaration list. At-rules keep
/// their name, prelude and raw block until a later milestone parses them.
pub fn parse_stylesheet(input: &str) -> Result<Stylesheet<'_>, ParseError> {
    let tokens = tokenize(input);
    let items = tokens.as_slice();
    let mut rules = Vec::new();
    let mut at_rules = Vec::new();
    let mut order = 0usize;
    let mut index = 0;
    while index < items.len() {
        if is_trivia(items[index].kind) {
            index += 1;
            continue;
        }
        if items[index].kind == TokenKind::AtKeyword {
            let (at_rule, next) = parse_at_rule(input, items, index, order)?;
            at_rules.push(at_rule);
            order += 1;
            if next <= index {
                break;
            }
            index = next;
            continue;
        }
        let (rule, next) = parse_qualified_rule(input, items, index, order)?;
        if let Some(rule) = rule {
            rules.push(rule);
            order += 1;
        }
        if next <= index {
            break;
        }
        index = next;
    }
    Ok(Stylesheet::new(rules, at_rules))
}

/// Parses a declaration list, as a `style` attribute holds it.
///
/// Returns every well-formed declaration in source order. A malformed segment
/// is skipped, as it is inside a rule block, and declarations keep slices of
/// the input.
pub fn parse_declarations(input: &str) -> Vec<Declaration<'_>> {
    let tokens = tokenize(input);
    let items = tokens.as_slice();
    declaration::parse_declarations(input, items, 0, items.len())
}

/// Parses one style rule that starts at `start`.
///
/// Returns the rule, when it has a prelude, and the index after its block.
fn parse_qualified_rule<'a>(
    input: &'a str,
    items: &[Token<'a>],
    start: usize,
    order: usize,
) -> Result<(Option<QualifiedRule<'a>>, usize), ParseError> {
    let mut depth = 0usize;
    let mut index = start;
    let open = loop {
        let Some(token) = items.get(index) else {
            return Ok((None, items.len()));
        };
        match token.kind {
            TokenKind::Function | TokenKind::LeftParen | TokenKind::LeftBracket => {
                depth += 1;
                check_depth(depth)?;
            }
            TokenKind::RightParen | TokenKind::RightBracket => {
                depth = depth.saturating_sub(1);
            }
            TokenKind::LeftBrace if depth == 0 => break index,
            _ => {}
        }
        index += 1;
    };

    let (close, next) = find_block_end(items, open)?;
    let prelude = trimmed_span(input, items, start, open);
    if prelude.is_empty() {
        return Ok((None, next));
    }
    let declarations = declaration::parse_declarations(input, items, open + 1, close);
    Ok((Some(QualifiedRule::new(prelude, declarations, order)), next))
}

/// Parses one at-rule that starts at the at-keyword token `start`.
fn parse_at_rule<'a>(
    input: &'a str,
    items: &[Token<'a>],
    start: usize,
    order: usize,
) -> Result<(AtRule<'a>, usize), ParseError> {
    let name = items[start].at_keyword_name().unwrap_or("");
    let mut depth = 0usize;
    let mut index = start + 1;
    let prelude_end = loop {
        let Some(token) = items.get(index) else {
            break index;
        };
        match token.kind {
            TokenKind::Function | TokenKind::LeftParen | TokenKind::LeftBracket => {
                depth += 1;
                check_depth(depth)?;
            }
            TokenKind::RightParen | TokenKind::RightBracket => {
                depth = depth.saturating_sub(1);
            }
            TokenKind::Semicolon | TokenKind::LeftBrace if depth == 0 => break index,
            _ => {}
        }
        index += 1;
    };
    let prelude = trimmed_span(input, items, start + 1, prelude_end);

    match items.get(prelude_end).map(|token| token.kind) {
        None => Ok((AtRule::new(name, prelude, None, order), items.len())),
        Some(TokenKind::Semicolon) => {
            Ok((AtRule::new(name, prelude, None, order), prelude_end + 1))
        }
        Some(_) => {
            let (close, next) = find_block_end(items, prelude_end)?;
            let block = inner_span(input, items, prelude_end, close);
            Ok((AtRule::new(name, prelude, Some(block), order), next))
        }
    }
}

/// Returns the index of the brace that closes the block opened at `open`, and
/// the index after it. An unclosed block ends at the end of the token list.
fn find_block_end(items: &[Token<'_>], open: usize) -> Result<(usize, usize), ParseError> {
    let mut depth = 1usize;
    let mut index = open + 1;
    while let Some(token) = items.get(index) {
        match token.kind {
            TokenKind::LeftBrace => {
                depth += 1;
                check_depth(depth)?;
            }
            TokenKind::RightBrace => {
                depth -= 1;
                if depth == 0 {
                    return Ok((index, index + 1));
                }
            }
            _ => {}
        }
        index += 1;
    }
    Ok((items.len(), items.len()))
}

/// Returns the text between the brace at `open` and the brace at `close`.
fn inner_span<'a>(input: &'a str, items: &[Token<'a>], open: usize, close: usize) -> &'a str {
    let Some(open_token) = items.get(open) else {
        return "";
    };
    let start = open_token.end();
    let end = match items.get(close) {
        Some(token) => token.start,
        None => input.len(),
    };
    &input[start.min(end)..end]
}

/// Returns the source text of the token range with edge trivia removed.
pub(crate) fn trimmed_span<'a>(
    input: &'a str,
    items: &[Token<'a>],
    from: usize,
    to: usize,
) -> &'a str {
    trimmed_span_with(input, items, from, to, is_trivia)
}

/// Returns the source text of a declaration part with edge space removed.
///
/// CDO and CDC tokens are kept: inside a declaration value they are real
/// tokens, not ignored trivia as they are between rules.
pub(crate) fn trimmed_value_span<'a>(
    input: &'a str,
    items: &[Token<'a>],
    from: usize,
    to: usize,
) -> &'a str {
    trimmed_span_with(input, items, from, to, |kind| {
        matches!(kind, TokenKind::Whitespace | TokenKind::Comment)
    })
}

fn trimmed_span_with<'a>(
    input: &'a str,
    items: &[Token<'a>],
    from: usize,
    to: usize,
    trivia: fn(TokenKind) -> bool,
) -> &'a str {
    let mut first = from;
    while first < to && trivia(items[first].kind) {
        first += 1;
    }
    let mut last = to.min(items.len());
    while last > first && trivia(items[last - 1].kind) {
        last -= 1;
    }
    if first >= last || first >= items.len() {
        return "";
    }
    let start = items[first].start;
    let end = items[last - 1].end();
    &input[start..end]
}

/// Returns true for tokens that carry no syntax: whitespace, comments, CDO and CDC.
pub(crate) fn is_trivia(kind: TokenKind) -> bool {
    matches!(
        kind,
        TokenKind::Whitespace | TokenKind::Comment | TokenKind::Cdo | TokenKind::Cdc
    )
}

/// Rejects nesting deeper than [`MAX_NESTING_DEPTH`].
fn check_depth(depth: usize) -> Result<(), ParseError> {
    if depth > MAX_NESTING_DEPTH {
        return Err(ParseError::MaxNestingDepth {
            limit: MAX_NESTING_DEPTH,
        });
    }
    Ok(())
}
