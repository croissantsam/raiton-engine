//! Parsing selectors from a rule prelude.

mod arguments;
mod attribute;

use crate::selector::error::SelectorError;
use crate::selector::simple::{
    CompoundSelector, Namespace, PseudoClass, PseudoElement, SimpleSelector, TypeSelector,
};
use crate::selector::{Combinator, MAX_COMPOUNDS, Selector, SelectorList};
use crate::token::{Token, TokenKind};
use crate::tokenize;

use arguments::{
    decode_ident, parse_an_plus_b, parse_arguments, parse_dir, parse_has, parse_has_slotted,
    parse_heading, parse_language, parse_nth, parse_part, parse_picker, parse_scroll_button,
    parse_slotted, parse_state, validate_host,
};

/// A namespace prefix that nobody declares, a pseudo-element the matcher does
/// not know and a malformed term make the list invalid.
pub fn parse_selector_list(input: &str) -> Result<SelectorList, SelectorError> {
    parse_with(input, false)
}

/// Parses a selector list for a strict context such as `CSS.supports()`
/// and `@supports selector()`.
///
/// Forgiving lists (`:is()`, `:where()`) and forgiving relative selectors
/// do not drop invalid arguments here: one invalid argument invalidates the
/// whole input. A `:has()` nested in another `:has()` is always invalid.
pub fn parse_selector_list_strict(input: &str) -> Result<SelectorList, SelectorError> {
    parse_with(input, true)
}

/// Runs one selector-list parse in normal or strict mode.
fn parse_with(input: &str, strict: bool) -> Result<SelectorList, SelectorError> {
    // CSS preprocessing turns a NUL into U+FFFD before tokenizing.
    let cleaned;
    let source = if input.contains('\0') {
        cleaned = input.replace('\0', "\u{fffd}");
        &cleaned
    } else {
        input
    };
    let tokens = tokenize(source);
    Parser {
        items: tokens.as_slice(),
        in_has: false,
        strict,
        in_arguments: false,
    }
    .parse_list()
}

/// Token cursor for one selector list.
struct Parser<'t, 'a> {
    items: &'t [Token<'a>],
    /// True inside the arguments of a `:has()`, where another `:has()` is
    /// invalid.
    in_has: bool,
    /// True for a context that refuses to drop invalid forgiving arguments.
    strict: bool,
    /// True inside the argument of a functional pseudo-class, where a
    /// pseudo-element is invalid.
    in_arguments: bool,
}

impl<'t, 'a> Parser<'t, 'a> {
    /// Parses the whole list.
    fn parse_list(&self) -> Result<SelectorList, SelectorError> {
        let mut selectors = Vec::new();
        let (mut index, _) = self.skip_trivia(0);
        if index >= self.items.len() {
            return Err(SelectorError::EmptySelector);
        }
        loop {
            let (selector, next) = self.parse_complex(index)?;
            selectors.push(selector);
            index = self.skip_trivia(next).0;
            match self.items.get(index).map(|token| token.kind) {
                None => break,
                Some(TokenKind::Comma) => {
                    index = self.skip_trivia(index + 1).0;
                    if index >= self.items.len() {
                        return Err(SelectorError::EmptySelector);
                    }
                }
                Some(_) => return Err(SelectorError::UnexpectedToken),
            }
        }
        Ok(SelectorList::new(selectors))
    }

    /// Parses one complex selector: compounds joined by combinators.
    fn parse_complex(&self, start: usize) -> Result<(Selector, usize), SelectorError> {
        let mut compounds = Vec::new();
        let mut combinators = Vec::new();
        let (compound, mut index) = self.parse_compound(start)?;
        compounds.push(compound);
        loop {
            let (after_trivia, saw_space) = self.skip_trivia(index);
            let (combinator, next) = match self.items.get(after_trivia).map(|token| token.kind) {
                None | Some(TokenKind::Comma) => break,
                // `>>` is the legacy spelling of the descendant combinator, and
                // a suite case still uses it.
                Some(TokenKind::Delim('>')) => {
                    let next = self.skip_trivia(after_trivia + 1).0;
                    if self
                        .items
                        .get(next)
                        .is_some_and(|token| token.kind == TokenKind::Delim('>'))
                    {
                        (Combinator::Descendant, self.skip_trivia(next + 1).0)
                    } else {
                        (Combinator::Child, after_trivia + 1)
                    }
                }
                Some(TokenKind::Delim('+')) => (Combinator::NextSibling, after_trivia + 1),
                Some(TokenKind::Delim('~')) => (Combinator::SubsequentSibling, after_trivia + 1),
                Some(_) if saw_space => (Combinator::Descendant, after_trivia),
                Some(_) => return Err(SelectorError::UnexpectedToken),
            };
            if compounds.len() >= MAX_COMPOUNDS {
                return Err(SelectorError::MaxCompounds {
                    limit: MAX_COMPOUNDS,
                });
            }
            if let Some(previous) = compounds.last()
                && ends_with_pseudo_element(previous)
            {
                return Err(SelectorError::UnexpectedToken);
            }
            let (compound, after_compound) = self.parse_compound(next)?;
            combinators.push(combinator);
            compounds.push(compound);
            index = after_compound;
        }
        Ok((Selector::new(compounds, combinators), index))
    }

    /// Parses one compound selector that starts at `start`.
    fn parse_compound(&self, start: usize) -> Result<(CompoundSelector, usize), SelectorError> {
        let mut simples = Vec::new();
        let mut first = true;
        // True once the compound holds a pseudo-element. Only some pseudo-elements
        // let pseudo-classes or one more pseudo-element follow.
        let mut pseudo_element = false;
        let mut after_part = false;
        let mut after_file_selector_button = false;
        let mut after_scroll_button = false;
        let mut after_highlight = false;
        let mut after_tree_abiding = false;
        let mut after_column = false;
        let (mut index, _) = self.skip_trivia(start);
        loop {
            index = self.skip_comments(index);
            let Some(token) = self.items.get(index) else {
                break;
            };
            if pseudo_element && token.kind != TokenKind::Colon {
                if token.kind == TokenKind::Comma {
                    break;
                }
                return Err(SelectorError::UnexpectedToken);
            }
            match token.kind {
                TokenKind::Ident | TokenKind::Delim('*') | TokenKind::Delim('|') if first => {
                    let (selector, next) = self.parse_type(index)?;
                    simples.push(SimpleSelector::Type(selector));
                    index = next;
                }
                TokenKind::Hash { id: true } => {
                    simples.push(SimpleSelector::Id(decode_ident(
                        token.hash_name().unwrap_or(token.text),
                    )));
                    index += 1;
                }
                TokenKind::Delim('.') => {
                    let name_index = self.skip_comments(index + 1);
                    let Some(name) = self.items.get(name_index) else {
                        return Err(SelectorError::UnexpectedEnd);
                    };
                    if name.kind != TokenKind::Ident {
                        return Err(SelectorError::UnexpectedToken);
                    }
                    let mut class = decode_ident(name.text);
                    let mut next = name_index + 1;
                    // A class prefix selector ends a dash-terminated name
                    // with `*`, as in `.foo-*`.
                    if class.ends_with('-')
                        && self
                            .items
                            .get(next)
                            .is_some_and(|token| token.kind == TokenKind::Delim('*'))
                    {
                        class.push('*');
                        next += 1;
                    }
                    simples.push(SimpleSelector::Class(class));
                    index = next;
                }
                TokenKind::LeftBracket => {
                    let (attribute, next) = self.parse_attribute(index + 1)?;
                    simples.push(SimpleSelector::Attribute(attribute));
                    index = next;
                }
                TokenKind::Colon => {
                    let (pseudo, next) = self.parse_pseudo(index)?;
                    let is_pseudo_element = matches!(
                        pseudo,
                        PseudoClass::PseudoElement(_) | PseudoClass::PseudoElementNamed { .. }
                    );
                    if is_pseudo_element && self.in_arguments {
                        return Err(SelectorError::UnexpectedToken);
                    }
                    if pseudo_element {
                        // `:has()` may never follow a pseudo-element.
                        if matches!(pseudo, PseudoClass::Has(_)) {
                            return Err(SelectorError::UnexpectedToken);
                        }
                        if is_pseudo_element {
                            let tree_follow = after_tree_abiding
                                && (is_named_pseudo_element_value(&pseudo, "marker")
                                    || is_named_pseudo_element_value(&pseudo, "column"));
                            let column_marker = after_column
                                && is_named_pseudo_element_value(&pseudo, "scroll-marker");
                            let allowed = after_part || tree_follow || column_marker;
                            if !allowed
                                || after_file_selector_button
                                || after_scroll_button
                                || after_highlight
                            {
                                return Err(SelectorError::UnexpectedToken);
                            }
                            after_part = false;
                            after_file_selector_button = is_file_selector_button_element(&pseudo);
                            after_scroll_button = is_scroll_button_element(&pseudo);
                            after_highlight = is_search_text_element(&pseudo);
                            after_tree_abiding = false;
                            after_column = is_named_pseudo_element_value(&pseudo, "column");
                        } else if after_scroll_button {
                            if !is_scroll_button_pseudo(&pseudo) {
                                return Err(SelectorError::UnexpectedToken);
                            }
                        } else if after_file_selector_button {
                            if !is_file_selector_button_pseudo(&pseudo) {
                                return Err(SelectorError::UnexpectedToken);
                            }
                        } else if after_highlight {
                            if !is_search_text_pseudo(&pseudo) {
                                return Err(SelectorError::UnexpectedToken);
                            }
                        } else if after_part {
                            if self.strict && is_logical_pseudo(&pseudo) {
                                require_pseudo_only_arguments(&pseudo)?;
                            }
                        } else {
                            return Err(SelectorError::UnexpectedToken);
                        }
                    } else if is_pseudo_element {
                        pseudo_element = true;
                        after_part = is_part_pseudo(&pseudo)
                            || is_slotted_pseudo(&pseudo)
                            || is_picker_pseudo(&pseudo);
                        after_file_selector_button = is_file_selector_button_element(&pseudo);
                        after_scroll_button = is_scroll_button_element(&pseudo);
                        after_highlight = is_search_text_element(&pseudo);
                        after_tree_abiding = is_tree_abiding_element(&pseudo);
                        after_column = is_named_pseudo_element_value(&pseudo, "column");
                    }
                    simples.push(SimpleSelector::Pseudo(pseudo));
                    index = next;
                }
                _ => break,
            }
            first = false;
        }
        if simples.is_empty() {
            return Err(match self.items.get(index) {
                None => SelectorError::UnexpectedEnd,
                Some(_) => SelectorError::UnexpectedToken,
            });
        }
        Ok((CompoundSelector::new(simples), index))
    }

    /// Parses a type selector that starts at `start`, with its namespace.
    ///
    /// The three bare forms are `div`, `*|div` and `|div`. A prefix that looks
    /// like a declared namespace is rejected, because Zip declares none.
    fn parse_type(&self, start: usize) -> Result<(TypeSelector, usize), SelectorError> {
        let (namespace, index) = self.parse_namespace(start)?;
        let Some(token) = self.items.get(index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        let (local_name, next) = match token.kind {
            TokenKind::Ident => (Some(decode_ident(token.text)), index + 1),
            TokenKind::Delim('*') => (None, index + 1),
            _ => return Err(SelectorError::UnexpectedToken),
        };
        Ok((TypeSelector::new(namespace, local_name), next))
    }

    /// Parses an optional namespace prefix before a type or attribute name.
    ///
    /// The forms are `*|name` (any namespace), `|name` (no namespace) and
    /// `prefix|name` (a declared namespace, which stays an error because Zip
    /// declares none). A pipe that starts an operator (`|=`) names no
    /// namespace. Each form needs an identifier or `*` as its name.
    fn parse_namespace(&self, start: usize) -> Result<(Namespace, usize), SelectorError> {
        let Some(token) = self.items.get(start) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        let pipe = self.items.get(start + 1).map(|token| token.kind);
        let name_after_pipe = matches!(pipe, Some(TokenKind::Ident | TokenKind::Delim('*')));
        let after_pipe = self.items.get(start + 2).map(|token| token.kind);
        let name_after_two = matches!(after_pipe, Some(TokenKind::Ident | TokenKind::Delim('*')));
        match token.kind {
            // `*|name`: the name sits two tokens after the `*`.
            TokenKind::Delim('*') if pipe == Some(TokenKind::Delim('|')) && name_after_two => {
                Ok((Namespace::Any, start + 2))
            }
            // `|name`: the name sits right after the pipe.
            TokenKind::Delim('|') if name_after_pipe => Ok((Namespace::None, start + 1)),
            // `prefix|name`: the prefix is a name, so nobody declares it.
            TokenKind::Ident if pipe == Some(TokenKind::Delim('|')) && name_after_two => {
                Err(SelectorError::UnsupportedNamespace)
            }
            _ => Ok((Namespace::Default, start)),
        }
    }

    /// Parses a pseudo-class or pseudo-element after its `:`.
    fn parse_pseudo(&self, colon: usize) -> Result<(PseudoClass, usize), SelectorError> {
        let Some(token) = self.items.get(colon + 1) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        // A two-colon form names a pseudo-element. Known pseudo-elements keep
        // their kind; the others hold their lowercase name and canonical
        // arguments, so a serialization can return them.
        if token.kind == TokenKind::Colon {
            let Some(name) = self.items.get(colon + 2) else {
                return Err(SelectorError::UnexpectedEnd);
            };
            if name.kind == TokenKind::Ident {
                let decoded = decode_ident(name.text).to_ascii_lowercase();
                let known = match decoded.as_str() {
                    "before" => Some(PseudoElement::Before),
                    "after" => Some(PseudoElement::After),
                    "first-line" => Some(PseudoElement::FirstLine),
                    "first-letter" => Some(PseudoElement::FirstLetter),
                    "selection" => Some(PseudoElement::Selection),
                    _ => None,
                };
                if let Some(kind) = known {
                    return Ok((PseudoClass::PseudoElement(kind), colon + 3));
                }
                if is_named_pseudo_element(&decoded) {
                    return Ok((
                        PseudoClass::PseudoElementNamed {
                            name: decoded,
                            arguments: None,
                        },
                        colon + 3,
                    ));
                }
            }
            if name.kind == TokenKind::Function {
                let function = name
                    .function_name()
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if is_function_pseudo_element(&function) {
                    let body = self.function_body(colon + 2);
                    let (start, closing) = match body {
                        Ok((start, closing)) => (start, closing),
                        Err(_) => return Err(SelectorError::UnexpectedEnd),
                    };
                    if function == "scroll-button" && closing >= self.items.len() {
                        return Err(SelectorError::UnexpectedEnd);
                    }
                    let arguments = &self.items[start..closing];
                    let canonical = match function.as_str() {
                        "scroll-button" => parse_scroll_button(arguments)?,
                        "part" => parse_part(arguments)?,
                        "slotted" => parse_slotted(arguments, self.in_has, self.strict)?,
                        "picker" => parse_picker(arguments)?,
                        "cue" | "cue-region" => {
                            parse_arguments(arguments, false, self.in_has, self.strict)?;
                            raw_text(arguments)
                        }
                        _ => raw_text(arguments),
                    };
                    return Ok((
                        PseudoClass::PseudoElementNamed {
                            name: function,
                            arguments: Some(canonical),
                        },
                        closing + 1,
                    ));
                }
            }
            return Err(SelectorError::UnsupportedPseudo);
        }
        if token.kind == TokenKind::Ident {
            let name = decode_ident(token.text).to_ascii_lowercase();
            let pseudo = match name.as_str() {
                "first-child" => PseudoClass::FirstChild,
                "last-child" => PseudoClass::LastChild,
                "first-of-type" => PseudoClass::FirstOfType,
                "last-of-type" => PseudoClass::LastOfType,
                "only-child" => PseudoClass::OnlyChild,
                "only-of-type" => PseudoClass::OnlyOfType,
                "empty" => PseudoClass::Empty,
                "invalid" => PseudoClass::Invalid,
                "required" => PseudoClass::Required,
                "optional" => PseudoClass::Optional,
                "scope" => PseudoClass::Scope,
                "root" => PseudoClass::Root,
                "host" => PseudoClass::Host,
                "link" => PseudoClass::Link(false),
                "any-link" => PseudoClass::Link(true),
                "visited" => PseudoClass::Visited,
                "target" => PseudoClass::Target,
                "enabled" => PseudoClass::Enabled,
                "disabled" => PseudoClass::Disabled,
                "checked" => PseudoClass::Checked,
                "before" => PseudoClass::PseudoElement(PseudoElement::Before),
                "after" => PseudoClass::PseudoElement(PseudoElement::After),
                "first-line" => PseudoClass::PseudoElement(PseudoElement::FirstLine),
                "first-letter" => PseudoClass::PseudoElement(PseudoElement::FirstLetter),
                "current" => PseudoClass::Named {
                    name,
                    arguments: None,
                },
                // User-action, input-state and media state pseudo-classes.
                // They are valid selectors, but Zip tracks no interaction or
                // media state for them, so they match no element yet. Keep
                // the name so the selector serializes back unchanged.
                _ if is_inert_pseudo_class(&name) => PseudoClass::Named {
                    name,
                    arguments: None,
                },
                _ => return Err(SelectorError::UnsupportedPseudo),
            };
            return Ok((pseudo, colon + 2));
        }
        let Some(name) = token.function_name() else {
            return Err(SelectorError::UnsupportedPseudo);
        };
        let lower = name.to_ascii_lowercase();
        let (start, closing) = self.function_body(colon + 1)?;
        let arguments = &self.items[start..closing];
        let pseudo = match lower.as_str() {
            "is" => PseudoClass::Is(parse_arguments(arguments, true, self.in_has, self.strict)?),
            "where" => {
                PseudoClass::Where(parse_arguments(arguments, true, self.in_has, self.strict)?)
            }
            "not" => PseudoClass::Not(parse_arguments(arguments, false, self.in_has, self.strict)?),
            "lang" => PseudoClass::Lang(parse_language(arguments)?),
            "dir" => PseudoClass::Dir(parse_dir(arguments)?),
            "has" => {
                if self.in_has {
                    return Err(SelectorError::NestedHas);
                }
                PseudoClass::Has(parse_has(arguments, self.strict)?)
            }
            "nth-child" => {
                let (an_plus_b, of) = parse_nth(arguments, self.in_has, self.strict)?;
                PseudoClass::NthChild(an_plus_b, of)
            }
            "nth-of-type" => PseudoClass::NthOfType(parse_an_plus_b(arguments)?),
            "nth-last-child" => {
                let (an_plus_b, of) = parse_nth(arguments, self.in_has, self.strict)?;
                PseudoClass::NthLastChild(an_plus_b, of)
            }
            "nth-last-of-type" => PseudoClass::NthLastOfType(parse_an_plus_b(arguments)?),
            "host" | "host-context" => {
                let list = parse_arguments(arguments, false, self.in_has, self.strict)?;
                validate_host(&list, self.strict)?;
                PseudoClass::Named {
                    name: lower,
                    arguments: Some(list.to_css()),
                }
            }
            "state" => {
                let state = parse_state(arguments)?;
                PseudoClass::Named {
                    name: lower,
                    arguments: Some(state),
                }
            }
            "heading" => {
                let heading = parse_heading(arguments)?;
                PseudoClass::Named {
                    name: lower,
                    arguments: Some(heading),
                }
            }
            "has-slotted" => {
                let slotted = parse_has_slotted(arguments, self.in_has, self.strict)?;
                PseudoClass::Named {
                    name: lower,
                    arguments: Some(slotted),
                }
            }
            _ => return Err(SelectorError::UnsupportedPseudo),
        };
        Ok((pseudo, closing + 1))
    }

    /// Returns the token range inside the function that opens at `open`.
    ///
    /// The range excludes both parentheses. A function token opens a
    /// parenthesis, so nesting is counted on `Function` and `(` alike.
    fn function_body(&self, open: usize) -> Result<(usize, usize), SelectorError> {
        let mut depth = 1_usize;
        let mut brackets = 0_usize;
        let mut index = open + 1;
        while let Some(token) = self.items.get(index) {
            match token.kind {
                TokenKind::LeftBracket => brackets += 1,
                TokenKind::RightBracket => brackets = brackets.saturating_sub(1),
                TokenKind::Function | TokenKind::LeftParen if brackets == 0 => depth += 1,
                // A `)` inside an unclosed `[...]` block cannot close the
                // function; the input is broken even when the block ends at
                // the end of input.
                TokenKind::RightParen if brackets > 0 => {
                    return Err(SelectorError::UnexpectedEnd);
                }
                TokenKind::RightParen => {
                    depth -= 1;
                    if depth == 0 {
                        return Ok((open + 1, index));
                    }
                }
                _ => {}
            }
            index += 1;
        }
        // End of input closes an open block, so `:not([class]` is valid.
        Ok((open + 1, self.items.len()))
    }

    /// Reads the combinator that opens a relative selector.
    ///
    /// No combinator means the descendant one, which is what `:has(.a)` asks
    /// for.
    fn leading_combinator(&self) -> Result<(Combinator, usize), SelectorError> {
        let (index, _) = self.skip_trivia(0);
        let Some(token) = self.items.get(index) else {
            return Err(SelectorError::EmptySelector);
        };
        let combinator = match token.kind {
            TokenKind::Delim('>') => Combinator::Child,
            TokenKind::Delim('+') => Combinator::NextSibling,
            TokenKind::Delim('~') => Combinator::SubsequentSibling,
            _ => return Ok((Combinator::Descendant, index)),
        };
        Ok((combinator, index + 1))
    }

    /// Skips comments only.
    fn skip_comments(&self, mut index: usize) -> usize {
        while self
            .items
            .get(index)
            .is_some_and(|token| token.kind == TokenKind::Comment)
        {
            index += 1;
        }
        index
    }

    /// Skips comments and whitespace, and reports whether whitespace was skipped.
    fn skip_trivia(&self, mut index: usize) -> (usize, bool) {
        let mut saw_space = false;
        while let Some(token) = self.items.get(index) {
            match token.kind {
                TokenKind::Comment => {}
                TokenKind::Whitespace => saw_space = true,
                _ => break,
            }
            index += 1;
        }
        (index, saw_space)
    }
}

/// Reports whether a compound selector ends with a pseudo-element.
///
/// A pseudo-element at the end of a compound cannot be followed by a
/// combinator: `::part(a) + ::part(b)` is invalid.
fn ends_with_pseudo_element(compound: &CompoundSelector) -> bool {
    matches!(
        compound.simples().last(),
        Some(SimpleSelector::Pseudo(
            PseudoClass::PseudoElement(_) | PseudoClass::PseudoElementNamed { .. }
        ))
    )
}

/// Reports whether a pseudo-class or pseudo-element is a known named
/// pseudo-element that selects no element of the light tree.
fn is_named_pseudo_element(name: &str) -> bool {
    matches!(
        name,
        "backdrop"
            | "placeholder"
            | "marker"
            | "file-selector-button"
            | "cue"
            | "cue-region"
            | "target-text"
            | "spelling-error"
            | "grammar-error"
            | "view-transition"
            | "view-transition-group"
            | "view-transition-image-pair"
            | "view-transition-old"
            | "view-transition-new"
            | "details-content"
            | "picker-icon"
            | "checkmark"
            | "search-text"
            | "column"
            | "scroll-marker"
            | "scroll-marker-group"
    )
}

/// Reports whether a function-form name is a pseudo-element.
fn is_function_pseudo_element(name: &str) -> bool {
    matches!(
        name,
        "slotted" | "part" | "picker" | "highlight" | "cue" | "cue-region" | "scroll-button"
    )
}

/// Reports whether a pseudo-class parses and matches no element yet.
fn is_inert_pseudo_class(name: &str) -> bool {
    matches!(
        name,
        "hover"
            | "active"
            | "focus"
            | "focus-visible"
            | "focus-within"
            | "valid"
            | "user-valid"
            | "user-invalid"
            | "in-range"
            | "out-of-range"
            | "read-only"
            | "read-write"
            | "placeholder-shown"
            | "indeterminate"
            | "default"
            | "autofill"
            | "-webkit-autofill"
            | "blank"
            | "user-error"
            | "defined"
            | "fullscreen"
            | "modal"
            | "popover-open"
            | "open"
            | "closed"
            | "playing"
            | "paused"
            | "seeking"
            | "buffering"
            | "stalled"
            | "muted"
            | "volume-locked"
            | "picture-in-picture"
            | "active-view-transition"
            | "target-within"
            | "heading"
            | "has-slotted"
    )
}

/// Joins the raw tokens of a function body, trimmed.
fn raw_text(items: &[Token<'_>]) -> String {
    let mut text = String::new();
    for token in items {
        if token.kind != TokenKind::Comment {
            text.push_str(token.text);
        }
    }
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Reports whether a pseudo-class holds a selector list argument.
fn is_logical_pseudo(pseudo: &PseudoClass) -> bool {
    matches!(
        pseudo,
        PseudoClass::Is(_) | PseudoClass::Where(_) | PseudoClass::Not(_)
    )
}

/// Requires the selectors of a logical pseudo-class after `::part(...)` to
/// hold only pseudo-classes, as CSSOM serialization expects.
fn require_pseudo_only_arguments(pseudo: &PseudoClass) -> Result<(), SelectorError> {
    let list = match pseudo {
        PseudoClass::Is(list) | PseudoClass::Where(list) | PseudoClass::Not(list) => list,
        _ => return Ok(()),
    };
    for selector in list.selectors() {
        for compound in selector.compounds() {
            for simple in compound.simples() {
                if !matches!(simple, SimpleSelector::Pseudo(_)) {
                    return Err(SelectorError::UnexpectedToken);
                }
            }
        }
    }
    Ok(())
}

/// Reports whether a pseudo-class is `::part(...)`.
fn is_part_pseudo(pseudo: &PseudoClass) -> bool {
    matches!(
        pseudo,
        PseudoClass::PseudoElementNamed { name, .. } if name == "part"
    )
}

/// Reports whether a pseudo-class is `::slotted(...)`.
fn is_slotted_pseudo(pseudo: &PseudoClass) -> bool {
    matches!(
        pseudo,
        PseudoClass::PseudoElementNamed { name, .. } if name == "slotted"
    )
}

/// Reports whether a pseudo-class is `::picker(select)`.
fn is_picker_pseudo(pseudo: &PseudoClass) -> bool {
    matches!(
        pseudo,
        PseudoClass::PseudoElementNamed { name, arguments } if name == "picker" && arguments.is_some()
    )
}

/// Reports whether a pseudo-element has the given name.
fn is_named_pseudo_element_value(pseudo: &PseudoClass, wanted: &str) -> bool {
    matches!(
        pseudo,
        PseudoClass::PseudoElementNamed { name, .. } if name == wanted
    )
}

/// Reports whether a pseudo-element is `::file-selector-button`.
fn is_file_selector_button_element(pseudo: &PseudoClass) -> bool {
    is_named_pseudo_element_value(pseudo, "file-selector-button")
}

/// Reports whether a pseudo-element is `::scroll-button(...)`.
fn is_scroll_button_element(pseudo: &PseudoClass) -> bool {
    matches!(
        pseudo,
        PseudoClass::PseudoElementNamed { name, arguments } if name == "scroll-button" && arguments.is_some()
    )
}

/// Reports whether a pseudo-class is allowed after `::scroll-button(...)`.
fn is_scroll_button_pseudo(pseudo: &PseudoClass) -> bool {
    match pseudo {
        PseudoClass::Named {
            name,
            arguments: None,
        } => matches!(name.as_str(), "focus" | "disabled" | "enabled"),
        PseudoClass::Disabled | PseudoClass::Enabled => true,
        PseudoClass::Is(list) => list.selectors().iter().all(|selector| {
            selector.compounds().len() == 1
                && selector.compounds()[0].simples().len() == 1
                && selector.compounds()[0]
                    .simples()
                    .iter()
                    .all(|simple| match simple {
                        SimpleSelector::Pseudo(inner) => is_scroll_button_pseudo(inner),
                        _ => false,
                    })
        }),
        _ => false,
    }
}

/// Reports whether a pseudo-element is `::search-text`.
fn is_search_text_element(pseudo: &PseudoClass) -> bool {
    is_named_pseudo_element_value(pseudo, "search-text")
}

/// Reports whether a pseudo-element lets `::marker` follow as a tree-abiding
/// pseudo-element.
fn is_tree_abiding_element(pseudo: &PseudoClass) -> bool {
    matches!(
        pseudo,
        PseudoClass::PseudoElement(PseudoElement::Before | PseudoElement::After)
    )
}

/// Reports whether a pseudo-class is allowed after `::file-selector-button`.
fn is_file_selector_button_pseudo(pseudo: &PseudoClass) -> bool {
    match pseudo {
        PseudoClass::Named {
            name,
            arguments: None,
        } => {
            matches!(name.as_str(), "hover" | "focus" | "active")
        }
        PseudoClass::Is(list) => list.selectors().iter().all(|selector| {
            selector.compounds().len() == 1
                && selector.compounds()[0].simples().len() == 1
                && selector.compounds()[0]
                    .simples()
                    .iter()
                    .all(|simple| match simple {
                        SimpleSelector::Pseudo(inner) => is_file_selector_button_pseudo(inner),
                        _ => false,
                    })
        }),
        _ => false,
    }
}

/// Reports whether a pseudo-class is `:current`.
fn is_current_pseudo(pseudo: &PseudoClass) -> bool {
    matches!(
        pseudo,
        PseudoClass::Named { name, arguments: None } if name == "current"
    )
}

/// Reports whether a pseudo-class is allowed after `::search-text`:
/// `:current` or `:not(:current)`.
fn is_search_text_pseudo(pseudo: &PseudoClass) -> bool {
    if is_current_pseudo(pseudo) {
        return true;
    }
    match pseudo {
        PseudoClass::Not(list) => {
            list.selectors().len() == 1
                && list.selectors()[0].compounds().len() == 1
                && list.selectors()[0].compounds()[0].simples().len() == 1
                && matches!(
                    list.selectors()[0].compounds()[0].simples()[0],
                    SimpleSelector::Pseudo(ref inner) if is_current_pseudo(inner)
                )
        }
        _ => false,
    }
}
