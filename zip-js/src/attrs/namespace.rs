use crate::bindings::node_from_object;
use crate::dom::{self, NodeKind};
use crate::with_session;
use v8::{FunctionCallbackArguments, PinScope};
use zip_dom::{Attribute, Document, NodeId};

/// Reads the element behind the first argument of a host function.
pub(super) fn element_argument(
    scope: &PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
) -> Option<NodeId> {
    let object = arguments.get(0).to_object(scope)?;
    let node = node_from_object(scope, object)?;
    let kind = with_session(|session| dom::kind(&session.document, node)).flatten()?;
    (kind == NodeKind::Element).then_some(node)
}

/// The namespaces of the reserved prefixes, in the order the XML namespaces
/// rule gives them.
pub(super) const RESERVED_NAMESPACES: [(&str, &str); 3] = [
    ("xmlns", "http://www.w3.org/2000/xmlns/"),
    ("xlink", "http://www.w3.org/1999/xlink"),
    ("xml", "http://www.w3.org/XML/1998/namespace"),
];

/// The namespaces where an attribute name is adjusted: SVG and MathML.
pub(super) const FOREIGN_NAMESPACES: [&str; 2] = [
    "http://www.w3.org/2000/svg",
    "http://www.w3.org/1998/Math/MathML",
];

/// Returns the namespace the page sees for one attribute of `node`.
///
/// The element decides whether the reserved-prefix rule applies, so the caller
/// passes the element and not the attribute alone.
pub(crate) fn namespace_of_attribute(
    document: &Document,
    node: NodeId,
    attribute: &Attribute,
) -> Option<String> {
    let foreign = document
        .node(node)
        .and_then(|node| node.as_element())
        .is_some_and(|element| FOREIGN_NAMESPACES.contains(&element.namespace_uri()));
    attribute_namespace(attribute, foreign)
}

/// Returns the namespace of one attribute, with the XML namespaces rule.
///
/// The parser stores `xmlns`, `xmlns:*`, `xlink:*` and `xml:*` without a
/// namespace, and only an element in SVG or MathML carries one, as the HTML
/// standard says. So the view adds the namespace for a foreign element only: a
/// `xml:lang` on a `div` stays a plain attribute, as the suite checks.
pub(super) fn attribute_namespace(attribute: &Attribute, foreign: bool) -> Option<String> {
    if let Some(namespace) = attribute.namespace() {
        return Some(namespace.to_owned());
    }
    if !foreign {
        return None;
    }
    let qualified = qualified_name(attribute);
    RESERVED_NAMESPACES.iter().find_map(|(prefix, namespace)| {
        let named = qualified == *prefix || qualified.starts_with(&format!("{prefix}:"));
        named.then(|| (*namespace).to_owned())
    })
}

/// Returns the qualified name of an attribute, with its prefix.
pub(super) fn qualified_name(attribute: &Attribute) -> String {
    match attribute.prefix() {
        Some(prefix) => format!("{prefix}:{}", attribute.name()),
        None => attribute.name().to_owned(),
    }
}

/// Finds one attribute of an element by qualified name.
pub(super) fn find<'a>(
    document: &'a Document,
    node: NodeId,
    name: &str,
    exact: bool,
) -> Option<&'a Attribute> {
    let element = document.node(node)?.as_element()?;
    element.attributes().iter().find(|attribute| {
        let qualified = qualified_name(attribute);
        if exact {
            qualified == name
        } else {
            qualified.eq_ignore_ascii_case(name)
        }
    })
}

/// Says whether a name holds anything.
pub(super) fn is_present(document: &Document, node: NodeId, name: &str, exact: bool) -> bool {
    find(document, node, name, exact).is_some()
}

/// Reports whether `name` is a valid attribute local name.
///
/// Every character except a null, an ASCII whitespace, `/`, `>` and `=` is
/// allowed, and the name must not be empty. `setAttribute` and
/// `toggleAttribute` throw `InvalidCharacterError` on anything else.
pub(crate) fn is_valid_attribute_name(name: &str) -> bool {
    !name.is_empty()
        && name.chars().all(|character| {
            character != '\0'
                && !character.is_ascii_whitespace()
                && character != '/'
                && character != '>'
                && character != '='
        })
}
