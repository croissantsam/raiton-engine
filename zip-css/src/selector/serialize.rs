//! Canonical serialization of selectors, as CSSOM `selectorText` reports it.

use crate::selector::simple::{
    AttributeCase, AttributeOperator, AttributeSelector, CompoundSelector, Namespace, PseudoClass,
    PseudoElement, SimpleSelector, TypeSelector,
};
use crate::selector::{Combinator, Selector, SelectorList};

/// Serializes a selector list, keeping saved text of forgiving lists.
pub(crate) fn selector_list(list: &SelectorList) -> String {
    if let Some(text) = list.serialized() {
        return text.to_owned();
    }
    list.selectors()
        .iter()
        .map(selector)
        .collect::<Vec<_>>()
        .join(", ")
}

/// Serializes one complex selector.
fn selector(value: &Selector) -> String {
    let compounds = value.compounds();
    let combinators = value.combinators();
    let mut text = String::new();
    for (index, compound) in compounds.iter().enumerate() {
        if let Some(combinator) = index.checked_sub(1).and_then(|at| combinators.get(at)) {
            text.push_str(combinator_css(*combinator));
        }
        text.push_str(&compound_css(compound));
    }
    text
}

/// Serializes one relative selector of `:has()`.
fn relative_selector(value: &Selector) -> String {
    let compounds = value.compounds();
    let combinators = value.combinators();
    let anchored = compounds.first().is_some_and(|compound| {
        compound.simples().len() == 1
            && matches!(
                compound.simples()[0],
                SimpleSelector::Pseudo(PseudoClass::HasAnchor)
            )
    });
    if !anchored {
        return selector(value);
    }
    let mut text = match combinators.first() {
        Some(Combinator::Child) => "> ".to_owned(),
        Some(Combinator::NextSibling) => "+ ".to_owned(),
        Some(Combinator::SubsequentSibling) => "~ ".to_owned(),
        _ => String::new(),
    };
    for (index, compound) in compounds.iter().enumerate().skip(1) {
        if let Some(combinator) = index.checked_sub(2).and_then(|at| combinators.get(at + 1)) {
            text.push_str(combinator_css(*combinator));
        } else if index > 1 {
            text.push(' ');
        }
        text.push_str(&compound_css(compound));
    }
    text
}

/// Returns the text a combinator takes in canonical form.
fn combinator_css(combinator: Combinator) -> &'static str {
    match combinator {
        Combinator::Descendant => " ",
        Combinator::Child => " > ",
        Combinator::NextSibling => " + ",
        Combinator::SubsequentSibling => " ~ ",
    }
}

/// Serializes one compound selector.
fn compound_css(compound: &CompoundSelector) -> String {
    let simples = compound.simples();
    let has_other = simples
        .iter()
        .any(|simple| !matches!(simple, SimpleSelector::Type(_)));
    let mut text = String::new();
    for simple in simples {
        match simple {
            SimpleSelector::Type(kind) => {
                text.push_str(&type_css(kind, has_other));
            }
            SimpleSelector::Id(id) => {
                text.push('#');
                text.push_str(&ident_css(id));
            }
            SimpleSelector::Class(class) => {
                text.push('.');
                text.push_str(&class_css(class));
            }
            SimpleSelector::Attribute(attribute) => {
                text.push_str(&attribute_css(attribute));
            }
            SimpleSelector::Pseudo(pseudo) => {
                text.push_str(&pseudo_css(pseudo));
            }
        }
    }
    text
}

/// Serializes a type selector. A universal selector is omitted when the
/// compound holds another simple selector, and `*|*` is just `*`.
fn type_css(kind: &TypeSelector, has_other: bool) -> String {
    let namespace = match kind.namespace() {
        Namespace::Any => "*|",
        Namespace::None => "|",
        Namespace::Named(prefix) => {
            let mut text = prefix.clone();
            text.push('|');
            return type_with_namespace(&text, kind, has_other);
        }
        Namespace::Default => "",
    };
    let Some(name) = kind.local_name() else {
        if has_other {
            return String::new();
        }
        if matches!(kind.namespace(), Namespace::None) {
            return "|*".to_owned();
        }
        return "*".to_owned();
    };
    format!("{namespace}{}", ident_css(name))
}

/// Formats a type selector with a namespace prefix.
fn type_with_namespace(prefix: &str, kind: &TypeSelector, has_other: bool) -> String {
    match kind.local_name() {
        Some(name) => format!("{prefix}{}", ident_css(name)),
        None if has_other => String::new(),
        None => format!("{prefix}*"),
    }
}

/// Serializes an attribute selector: values are always double quoted.
fn attribute_css(attribute: &AttributeSelector) -> String {
    let mut text = String::from("[");
    match attribute.namespace() {
        Namespace::Any => text.push_str("*|"),
        Namespace::Named(prefix) => {
            text.push_str(prefix);
            text.push('|');
        }
        Namespace::Default | Namespace::None => {}
    }
    text.push_str(&ident_css(attribute.name()));
    let operator = match attribute.operator() {
        AttributeOperator::Exists => None,
        AttributeOperator::Equals => Some("="),
        AttributeOperator::Includes => Some("~="),
        AttributeOperator::DashMatch => Some("|="),
        AttributeOperator::Prefix => Some("^="),
        AttributeOperator::Suffix => Some("$="),
        AttributeOperator::Substring => Some("*="),
    };
    if let Some(operator) = operator {
        text.push_str(operator);
        text.push('"');
        text.push_str(&string_css(attribute.value()));
        text.push('"');
        match attribute.case() {
            AttributeCase::Default => {}
            AttributeCase::Sensitive => text.push_str(" s"),
            AttributeCase::Insensitive => text.push_str(" i"),
        }
    }
    text.push(']');
    text
}

/// Serializes a pseudo-class.
fn pseudo_css(pseudo: &PseudoClass) -> String {
    match pseudo {
        PseudoClass::Is(list) => format!(":is({})", selector_list(list)),
        PseudoClass::Not(list) => format!(":not({})", selector_list(list)),
        PseudoClass::Where(list) => format!(":where({})", selector_list(list)),
        PseudoClass::FirstChild => ":first-child".to_owned(),
        PseudoClass::LastChild => ":last-child".to_owned(),
        PseudoClass::NthChild(an_plus_b, of) => {
            format!(":nth-child({}{})", an_plus_b.to_css(), of_css(of.as_ref()))
        }
        PseudoClass::NthOfType(an_plus_b) => {
            format!(":nth-of-type({})", an_plus_b.to_css())
        }
        PseudoClass::NthLastChild(an_plus_b, of) => {
            format!(
                ":nth-last-child({}{})",
                an_plus_b.to_css(),
                of_css(of.as_ref())
            )
        }
        PseudoClass::NthLastOfType(an_plus_b) => {
            format!(":nth-last-of-type({})", an_plus_b.to_css())
        }
        PseudoClass::FirstOfType => ":first-of-type".to_owned(),
        PseudoClass::LastOfType => ":last-of-type".to_owned(),
        PseudoClass::OnlyChild => ":only-child".to_owned(),
        PseudoClass::OnlyOfType => ":only-of-type".to_owned(),
        PseudoClass::Enabled => ":enabled".to_owned(),
        PseudoClass::Disabled => ":disabled".to_owned(),
        PseudoClass::Checked => ":checked".to_owned(),
        PseudoClass::Root => ":root".to_owned(),
        PseudoClass::Host => ":host".to_owned(),
        PseudoClass::Link(any) => {
            if *any {
                ":any-link".to_owned()
            } else {
                ":link".to_owned()
            }
        }
        PseudoClass::Visited => ":visited".to_owned(),
        PseudoClass::Target => ":target".to_owned(),
        PseudoClass::Dir(direction) => format!(":dir({direction})"),
        PseudoClass::Lang(languages) => format!(":lang({})", languages.join(", ")),
        PseudoClass::PseudoElement(kind) => pseudo_element_css(*kind),
        PseudoClass::Has(has) => {
            let parts: Vec<String> = has.selectors().iter().map(relative_selector).collect();
            format!(":has({})", parts.join(", "))
        }
        PseudoClass::Empty => ":empty".to_owned(),
        PseudoClass::Invalid => ":invalid".to_owned(),
        PseudoClass::Required => ":required".to_owned(),
        PseudoClass::Optional => ":optional".to_owned(),
        PseudoClass::HasAnchor => ":scope".to_owned(),
        PseudoClass::Scope => ":scope".to_owned(),
        PseudoClass::Named { name, arguments } => match arguments {
            Some(arguments) => format!(":{name}({arguments})"),
            None => format!(":{name}"),
        },
        PseudoClass::PseudoElementNamed { name, arguments } => match arguments {
            Some(arguments) => format!("::{name}({arguments})"),
            None => format!("::{name}"),
        },
    }
}

/// Serializes the optional `of S` part of `:nth-child()`.
fn of_css(list: Option<&SelectorList>) -> String {
    match list {
        Some(list) => format!(" of {}", selector_list(list)),
        None => String::new(),
    }
}

/// Serializes a known pseudo-element.
fn pseudo_element_css(kind: PseudoElement) -> String {
    match kind {
        PseudoElement::Before => "::before".to_owned(),
        PseudoElement::After => "::after".to_owned(),
        PseudoElement::FirstLine => "::first-line".to_owned(),
        PseudoElement::FirstLetter => "::first-letter".to_owned(),
        PseudoElement::Selection => "::selection".to_owned(),
        PseudoElement::Other => "::".to_owned(),
    }
}

/// Escapes a name as a CSS identifier when it needs escaping.
fn ident_css(name: &str) -> String {
    let mut text = String::new();
    for (position, character) in name.chars().enumerate() {
        let allowed = character.is_ascii_alphanumeric()
            || character == '_'
            || character == '-'
            || !character.is_ascii();
        let starts_ok = !(position == 0 && character.is_ascii_digit());
        if allowed && starts_ok {
            text.push(character);
        } else if (character as u32) < 0x20 || character == '\u{7f}' {
            text.push_str(&format!("\\{:x} ", character as u32));
        } else {
            text.push('\\');
            text.push(character);
        }
    }
    text
}

/// Escapes a class name. A tentative class-prefix selector ends with `*`.
fn class_css(name: &str) -> String {
    if let Some(prefix) = name.strip_suffix('*') {
        let mut text = ident_css(prefix);
        text.push('*');
        return text;
    }
    ident_css(name)
}

/// Escapes a string value inside attribute selector quotes.
fn string_css(value: &str) -> String {
    let mut text = String::new();
    for character in value.chars() {
        match character {
            '"' => text.push_str("\\\""),
            '\\' => text.push_str("\\\\"),
            '\n' => text.push_str("\\a "),
            '\r' => text.push_str("\\d "),
            '\u{c}' => text.push_str("\\c "),
            other => text.push(other),
        }
    }
    text
}
