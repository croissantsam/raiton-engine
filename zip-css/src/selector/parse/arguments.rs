use super::Parser;
use crate::decode_escapes;
use crate::selector::error::SelectorError;
use crate::selector::simple::{
    AnPlusB, CompoundSelector, HasSelector, PseudoClass, SimpleSelector, Specificity,
};
use crate::selector::{Combinator, Selector, SelectorList};
use crate::token::{Token, TokenKind};

/// Parses the `An+B` argument of `:nth-child()` or `:nth-of-type()`.
pub(super) fn parse_an_plus_b(items: &[Token<'_>]) -> Result<AnPlusB, SelectorError> {
    // Keep one space for each run of whitespace, so `n + 1` and `n+ 1` stay
    // valid while `+ n` and `12 n` are rejected. Comments act as nothing.
    let mut text = String::new();
    let mut space = false;
    for token in items {
        match token.kind {
            TokenKind::Whitespace => space = true,
            TokenKind::Comment => {}
            _ => {
                if space && !text.is_empty() {
                    text.push(' ');
                }
                space = false;
                text.push_str(token.text);
            }
        }
    }
    AnPlusB::parse(&text).ok_or(SelectorError::UnexpectedToken)
}

/// Parses `An+B [of S]` for `:nth-child()` and `:nth-last-child()`.
pub(super) fn parse_nth(
    items: &[Token<'_>],
    in_has: bool,
    strict: bool,
) -> Result<(AnPlusB, Option<SelectorList>), SelectorError> {
    let mut depth = 0_usize;
    let mut of = None;
    for (index, token) in items.iter().enumerate() {
        match token.kind {
            TokenKind::Function | TokenKind::LeftParen => depth += 1,
            TokenKind::RightParen => depth = depth.saturating_sub(1),
            TokenKind::Ident if depth == 0 && token.text.eq_ignore_ascii_case("of") => {
                of = Some(index);
                break;
            }
            _ => {}
        }
    }
    let Some(index) = of else {
        return Ok((parse_an_plus_b(items)?, None));
    };
    let an_plus_b = parse_an_plus_b(&items[..index])?;
    let list = parse_arguments(&items[index + 1..], false, in_has, strict)?;
    if list.selectors().is_empty() {
        return Err(SelectorError::EmptySelector);
    }
    Ok((an_plus_b, Some(list)))
}

/// Parses the argument of `::scroll-button()`: one direction or `*`.
pub(super) fn parse_scroll_button(items: &[Token<'_>]) -> Result<String, SelectorError> {
    let mut value = None;
    for token in items {
        match token.kind {
            TokenKind::Whitespace | TokenKind::Comment => {}
            TokenKind::Ident if value.is_none() => {
                let word = decode_ident(token.text).to_ascii_lowercase();
                if !matches!(
                    word.as_str(),
                    "up" | "down"
                        | "left"
                        | "right"
                        | "block-start"
                        | "inline-start"
                        | "inline-end"
                        | "block-end"
                ) {
                    return Err(SelectorError::UnexpectedToken);
                }
                value = Some(word);
            }
            TokenKind::Delim('*') if value.is_none() => value = Some("*".to_owned()),
            _ => return Err(SelectorError::UnexpectedToken),
        }
    }
    value.ok_or(SelectorError::EmptySelector)
}

/// Parses the argument of `:state()`: exactly one identifier.
pub(super) fn parse_state(items: &[Token<'_>]) -> Result<String, SelectorError> {
    let mut value = None;
    for token in items {
        match token.kind {
            TokenKind::Whitespace | TokenKind::Comment => {}
            TokenKind::Ident if value.is_none() => value = Some(decode_ident(token.text)),
            _ => return Err(SelectorError::UnexpectedToken),
        }
    }
    value.ok_or(SelectorError::EmptySelector)
}

/// Parses the argument of `:heading()`: a comma-separated list of integers.
///
/// Returns the canonical text, with one space after each comma.
pub(super) fn parse_heading(items: &[Token<'_>]) -> Result<String, SelectorError> {
    let mut values: Vec<&str> = Vec::new();
    let mut current_empty = true;
    for token in items {
        match token.kind {
            TokenKind::Whitespace | TokenKind::Comment => {}
            TokenKind::Number { integer: true } => {
                values.push(token.text);
                current_empty = false;
            }
            TokenKind::Comma => {
                if current_empty {
                    return Err(SelectorError::UnexpectedToken);
                }
                current_empty = true;
            }
            _ => return Err(SelectorError::UnexpectedToken),
        }
    }
    if values.is_empty() || current_empty {
        Err(SelectorError::EmptySelector)
    } else {
        Ok(values.join(", "))
    }
}

/// Parses the argument of `:has-slotted()`.
///
/// One compound selector, optionally chained with the sibling combinators
/// `+` and `~`. A descendant or child combinator and a selector list are
/// invalid. Returns the canonical text.
pub(super) fn parse_has_slotted(
    items: &[Token<'_>],
    in_has: bool,
    strict: bool,
) -> Result<String, SelectorError> {
    let list = parse_arguments(items, false, in_has, strict)?;
    if list.len() != 1 {
        return Err(SelectorError::UnexpectedToken);
    }
    let selector = &list.selectors()[0];
    if selector.compounds().is_empty() {
        return Err(SelectorError::EmptySelector);
    }
    for combinator in selector.combinators() {
        if matches!(combinator, Combinator::Descendant | Combinator::Child) {
            return Err(SelectorError::UnexpectedToken);
        }
    }
    for compound in selector.compounds() {
        if compound.simples().iter().any(|simple| {
            matches!(
                simple,
                SimpleSelector::Pseudo(
                    PseudoClass::PseudoElement(_) | PseudoClass::PseudoElementNamed { .. }
                )
            )
        }) {
            return Err(SelectorError::UnexpectedToken);
        }
    }
    Ok(list.to_css())
}

/// Parses the ident list of `::part()`: one or more identifiers separated by
/// whitespace, such as `foo bar`. Returns the canonical text.
pub(super) fn parse_part(items: &[Token<'_>]) -> Result<String, SelectorError> {
    let mut names: Vec<String> = Vec::new();
    for token in items {
        match token.kind {
            TokenKind::Whitespace | TokenKind::Comment => {}
            TokenKind::Ident => names.push(decode_ident(token.text)),
            _ => return Err(SelectorError::UnexpectedToken),
        }
    }
    if names.is_empty() {
        Err(SelectorError::EmptySelector)
    } else {
        Ok(names.join(" "))
    }
}

/// Parses the argument of `::picker()`: the single identifier `select`,
/// returned in lowercase. Any other argument is invalid.
pub(super) fn parse_picker(items: &[Token<'_>]) -> Result<String, SelectorError> {
    let mut name: Option<String> = None;
    for token in items {
        match token.kind {
            TokenKind::Whitespace | TokenKind::Comment => {}
            TokenKind::Ident => {
                if name.is_some() {
                    return Err(SelectorError::UnexpectedToken);
                }
                name = Some(decode_ident(token.text).to_ascii_lowercase());
            }
            _ => return Err(SelectorError::UnexpectedToken),
        }
    }
    match name.as_deref() {
        Some("select") => Ok("select".to_owned()),
        _ => Err(SelectorError::UnsupportedPseudo),
    }
}

/// Parses the argument of `::slotted()`: one compound selector.
pub(super) fn parse_slotted(
    items: &[Token<'_>],
    in_has: bool,
    strict: bool,
) -> Result<String, SelectorError> {
    let list = parse_arguments(items, false, in_has, strict)?;
    if list.len() != 1 {
        return Err(SelectorError::UnexpectedToken);
    }
    let selector = &list.selectors()[0];
    if selector.compounds().len() != 1 {
        return Err(SelectorError::UnexpectedToken);
    }
    Ok(list.to_css())
}

/// Checks the argument of `:host()` and `:host-context()`: one compound
/// selector, with no complex selector nested inside an unforgiving logical
/// pseudo-class.
pub(super) fn validate_host(list: &SelectorList, strict: bool) -> Result<(), SelectorError> {
    for selector in list.selectors() {
        if selector.compounds().len() != 1 {
            return Err(SelectorError::UnexpectedToken);
        }
        for compound in selector.compounds() {
            for simple in compound.simples() {
                let SimpleSelector::Pseudo(pseudo) = simple else {
                    continue;
                };
                match pseudo {
                    PseudoClass::Is(inner) | PseudoClass::Where(inner) => {
                        if strict {
                            require_compound_list(inner)?;
                        }
                    }
                    PseudoClass::Not(inner) => require_compound_list(inner)?,
                    PseudoClass::PseudoElement(_) | PseudoClass::PseudoElementNamed { .. } => {
                        return Err(SelectorError::UnexpectedToken);
                    }
                    _ => {}
                }
            }
        }
    }
    Ok(())
}

/// Requires every selector of a list to be one compound selector, checked
/// recursively.
fn require_compound_list(list: &SelectorList) -> Result<(), SelectorError> {
    for selector in list.selectors() {
        if selector.compounds().len() != 1 {
            return Err(SelectorError::UnexpectedToken);
        }
        for compound in selector.compounds() {
            for simple in compound.simples() {
                if let SimpleSelector::Pseudo(pseudo) = simple {
                    match pseudo {
                        PseudoClass::Is(inner) | PseudoClass::Where(inner) => {
                            require_compound_list(inner)?;
                        }
                        PseudoClass::Not(inner) => require_compound_list(inner)?,
                        PseudoClass::PseudoElement(_) | PseudoClass::PseudoElementNamed { .. } => {
                            return Err(SelectorError::UnexpectedToken);
                        }
                        _ => {}
                    }
                }
            }
        }
    }
    Ok(())
}

/// Parses the arguments of a logical pseudo-class.
///
/// A forgiving list drops the argument that fails to parse, as `:is()` and
/// `:where()` require. `:not()` passes `false`, so one bad argument makes the
/// whole list invalid.
pub(super) fn parse_arguments(
    items: &[Token<'_>],
    forgiving: bool,
    in_has: bool,
    strict: bool,
) -> Result<SelectorList, SelectorError> {
    let forgiving = forgiving && !strict;
    let mut selectors = Vec::new();
    let mut raw_parts: Vec<String> = Vec::new();
    let mut start = 0;
    let mut depth = 0_usize;
    let mut index = 0;
    while index <= items.len() {
        let boundary = index == items.len();
        let kind = items.get(index).map(|token| token.kind);
        match kind {
            Some(TokenKind::Function | TokenKind::LeftParen) => depth += 1,
            Some(TokenKind::RightParen) => depth = depth.saturating_sub(1),
            _ => {}
        }
        if boundary || (depth == 0 && kind == Some(TokenKind::Comma)) {
            let parsed = Parser {
                items: &items[start..index],
                in_has,
                strict,
                in_arguments: true,
            }
            .parse_list();
            if forgiving {
                let mut raw = String::new();
                for token in &items[start..index] {
                    raw.push_str(token.text);
                }
                raw_parts.push(raw.trim().to_owned());
            }
            match parsed {
                Ok(list) => selectors.extend(list.selectors().iter().cloned()),
                Err(_) if forgiving => {}
                Err(error) => return Err(error),
            }
            if boundary {
                break;
            }
            start = index + 1;
        }
        index += 1;
    }
    // A forgiving list with no valid argument matches nothing, and is not an
    // error: `:is(ns|div)` with an undeclared prefix selects no element.
    let list = SelectorList::new(selectors);
    if forgiving {
        Ok(list.with_serialized(raw_parts.join(", ")))
    } else {
        Ok(list)
    }
}

/// Parses the language list of `:lang()`, lowercased for comparison.
///
/// A language is an identifier or a string, and a comma separates the values.
pub(super) fn parse_language(items: &[Token<'_>]) -> Result<Vec<String>, SelectorError> {
    let mut values = Vec::new();
    for token in items {
        match token.kind {
            TokenKind::Whitespace | TokenKind::Comment | TokenKind::Comma => {}
            TokenKind::Ident => values.push(decode_ident(token.text).to_ascii_lowercase()),
            TokenKind::String { unclosed: false } => {
                let text = token.text.get(1..token.text.len() - 1).unwrap_or("");
                values.push(decode_escapes(text).to_ascii_lowercase());
            }
            _ => return Err(SelectorError::UnexpectedToken),
        }
    }
    if values.is_empty() {
        return Err(SelectorError::EmptySelector);
    }
    Ok(values)
}

/// Parses the argument of `:dir()`: one direction keyword.
pub(super) fn parse_dir(items: &[Token<'_>]) -> Result<String, SelectorError> {
    let mut value = None;
    for token in items {
        match token.kind {
            TokenKind::Whitespace | TokenKind::Comment => {}
            TokenKind::Ident if value.is_none() => {
                value = Some(decode_ident(token.text).to_ascii_lowercase());
            }
            _ => return Err(SelectorError::UnexpectedToken),
        }
    }
    value.ok_or(SelectorError::EmptySelector)
}

/// Parses the relative selector list of `:has()`.
///
/// Each argument is anchored to the subject, so `:has(> a)` becomes
/// `:scope > a`. The matcher then runs the usual engine over the subtree and
/// the following siblings of the subject.
pub(super) fn parse_has(items: &[Token<'_>], strict: bool) -> Result<HasSelector, SelectorError> {
    let mut selectors = Vec::new();
    let mut specificity = Specificity::default();
    for argument in split_arguments(items) {
        if argument.is_empty() {
            return Err(SelectorError::EmptySelector);
        }
        let parser = Parser {
            items: argument,
            in_has: true,
            strict,
            in_arguments: true,
        };
        let (combinator, start) = parser.leading_combinator()?;
        let (selector, end) = parser.parse_complex(start)?;
        if parser.skip_trivia(end).0 != argument.len() {
            return Err(SelectorError::UnexpectedToken);
        }
        specificity = specificity.max(selector.specificity());
        selectors.push(anchor(combinator, selector));
    }
    if selectors.is_empty() {
        return Err(SelectorError::EmptySelector);
    }
    Ok(HasSelector::new(selectors, specificity))
}

/// Adds a `:scope` compound in front of `selector`, joined by `combinator`.
pub(super) fn anchor(combinator: Combinator, selector: Selector) -> Selector {
    let scope = CompoundSelector::new(vec![SimpleSelector::Pseudo(PseudoClass::HasAnchor)]);
    let mut compounds = Vec::with_capacity(selector.compounds().len() + 1);
    compounds.push(scope);
    compounds.extend(selector.compounds().iter().cloned());
    let mut combinators = Vec::with_capacity(selector.combinators().len() + 1);
    combinators.push(combinator);
    combinators.extend(selector.combinators().iter().copied());
    Selector::new(compounds, combinators)
}

/// Splits a token slice at the commas that are outside any function.
pub(super) fn split_arguments<'t, 'a>(items: &'t [Token<'a>]) -> Vec<&'t [Token<'a>]> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut depth = 0_usize;
    for (index, token) in items.iter().enumerate() {
        match token.kind {
            TokenKind::Function | TokenKind::LeftParen => depth += 1,
            TokenKind::RightParen => depth = depth.saturating_sub(1),
            TokenKind::Comma if depth == 0 => {
                parts.push(&items[start..index]);
                start = index + 1;
            }
            _ => {}
        }
    }
    parts.push(&items[start..]);
    parts
}

/// Decodes the escapes of one identifier only when it holds a backslash.
pub(super) fn decode_ident(text: &str) -> String {
    if text.contains('\\') {
        decode_escapes(text)
    } else {
        text.to_owned()
    }
}
