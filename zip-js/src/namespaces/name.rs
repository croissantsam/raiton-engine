//! Qualified-name parsing and validation of the namespace bindings.

use super::{XML_NAMESPACE, XMLNS_NAMESPACE};
use crate::attrs;
use v8::{Local, PinScope, Value};

/// Splits and checks the qualified name of an element against a namespace URI.
///
/// The namespace is already the empty string when the caller passed `null` or
/// `undefined`. A bad name gives `InvalidCharacterError` and a prefix without a
/// namespace gives `NamespaceError`, as the DOM standard says. The local name
/// takes the element rule of [`is_valid_name`]: `createElementNS` accepts
/// `f}oo` and `f<oo`, and refuses `1foo` and `-foo`, as the suite checks.
pub(crate) fn parse_qualified_name(
    namespace: &str,
    qualified: &str,
) -> Result<(Option<String>, String), &'static str> {
    parse_qualified(namespace, qualified, is_valid_name)
}

/// Splits and checks the qualified name of an attribute against a namespace.
///
/// An attribute local name takes the wide rule of
/// [`attrs::is_valid_attribute_name`]: every character except a null, an ASCII
/// whitespace, `/`, `=` and `>`. The XML `Name` production was wider than the
/// standard for the attribute methods, so `setAttributeNS` refused names such
/// as `a\u{1}` that the suite accepts.
pub(super) fn parse_attribute_qualified_name(
    namespace: &str,
    qualified: &str,
) -> Result<(Option<String>, String), &'static str> {
    parse_qualified(namespace, qualified, attrs::is_valid_attribute_name)
}

/// Splits a qualified name into its parts, and checks each part.
fn parse_qualified(
    namespace: &str,
    qualified: &str,
    valid_local: fn(&str) -> bool,
) -> Result<(Option<String>, String), &'static str> {
    let (prefix, local) = match qualified.split_once(':') {
        Some((prefix, local)) => {
            // A qualified name is a prefix, a colon and a local name. A
            // prefix takes the wide rule: every character except a null, an
            // ASCII whitespace, `/` and `>`. A bad prefix is a character
            // error before the namespace rule looks at it.
            if !is_valid_prefix(prefix) || local.is_empty() {
                return Err("InvalidCharacterError");
            }
            (Some(prefix), local)
        }
        None => (None, qualified),
    };
    if !valid_local(local) {
        return Err("InvalidCharacterError");
    }
    if prefix.is_some() && namespace.is_empty() {
        return Err("NamespaceError");
    }
    if prefix == Some("xml") && namespace != XML_NAMESPACE {
        return Err("NamespaceError");
    }
    let is_xmlns = qualified == "xmlns" || prefix == Some("xmlns");
    if is_xmlns && namespace != XMLNS_NAMESPACE {
        return Err("NamespaceError");
    }
    if namespace == XMLNS_NAMESPACE && !is_xmlns {
        return Err("NamespaceError");
    }
    Ok((prefix.map(str::to_owned), local.to_owned()))
}

/// Returns true when `name` is a valid element local name.
///
/// The DOM standard gives the rule as a regular expression, and it is wider
/// than the XML `Name` production: after an ASCII letter every character is
/// allowed except a null, an ASCII whitespace, `/` and `>`. A first character
/// of `:`, `_` or a non-ASCII one takes the narrower tail set. Only
/// `createElement` uses this rule; `createElementNS` checks a qualified name.
pub(crate) fn is_valid_name(name: &str) -> bool {
    let mut characters = name.chars();
    let Some(first) = characters.next() else {
        return false;
    };
    if first.is_ascii_alphabetic() {
        return characters.all(|character| {
            character != '\0'
                && !character.is_ascii_whitespace()
                && character != '/'
                && character != '>'
        });
    }
    if first != ':' && first != '_' && first.is_ascii() {
        return false;
    }
    characters.all(|character| {
        character.is_ascii_alphanumeric()
            || matches!(character, '-' | '.' | ':' | '_')
            || !character.is_ascii()
    })
}

/// Returns true when `name` is a valid namespace prefix.
///
/// A prefix is wider than an element local name: its characters only need to
/// avoid a null, an ASCII whitespace, `/` and `>`, and it must not be empty.
fn is_valid_prefix(name: &str) -> bool {
    !name.is_empty()
        && name.chars().all(|character| {
            character != '\0'
                && !character.is_ascii_whitespace()
                && character != '/'
                && character != '>'
        })
}

/// Reads a namespace argument: `null` and `undefined` mean no namespace.
pub(super) fn namespace_argument(scope: &PinScope<'_, '_>, value: Local<'_, Value>) -> String {
    if value.is_null_or_undefined() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    }
}
