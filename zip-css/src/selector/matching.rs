//! Matching a parsed selector against element facts.
//!
//! The matching walks the compounds from right to left, as browsers do: the
//! rightmost compound must match the element, then the combinators decide which
//! ancestors or siblings must match the compounds to its left.

use crate::selector::simple::{
    CompoundSelector, Namespace, PseudoClass, PseudoElement, SimpleSelector,
};

mod pseudo;
mod structure;
mod validity;
use crate::selector::{Combinator, Selector};

/// The namespace of the `xml:lang` attribute.
const XML_NAMESPACE: &str = "http://www.w3.org/XML/1998/namespace";

/// The namespace of an element of an HTML document.
const HTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";

/// Returns true when `namespace` is the HTML namespace.
///
/// An empty URI is the HTML namespace too, because `createElement` gives one to
/// the elements it makes.
/// Element facts that selector matching needs.
///
/// `zip-css` never reads a document. A caller implements this trait over its
/// own tree; `zip-style` does so for `zip-dom`. Every method answers for one
/// node of that tree.
pub trait ElementFacts {
    /// Handle of one node in the caller's tree.
    type Node: Copy + Eq;

    /// Returns the local element name, or `None` when the node is not an element.
    fn local_name(&self, node: Self::Node) -> Option<&str>;

    /// Returns the element namespace URI, or `None` when the element has none
    /// or the node is not an element.
    fn namespace_uri(&self, node: Self::Node) -> Option<&str>;

    /// Returns true when the names of `node` compare ignoring ASCII case.
    ///
    /// Only an element in the HTML namespace of an HTML document does.
    fn is_html_element(&self, node: Self::Node) -> bool {
        let namespace = self.namespace_uri(node);
        namespace.is_none_or(|uri| uri.is_empty() || uri == HTML_NAMESPACE)
    }

    /// Returns true when the default attribute value comparison of `node`
    /// ignores ASCII case for the HTML legacy attribute list.
    ///
    /// The default is false; a host with HTML documents overrides it for an
    /// HTML element in an HTML document.
    fn html_attribute_values_ignore_case(&self, _node: Self::Node) -> bool {
        false
    }

    /// Returns an attribute value by namespace and local name.
    ///
    /// `namespace` is `None` for an attribute with no namespace. The name
    /// compares ignoring ASCII case in an HTML document and exactly otherwise.
    fn attribute_in(
        &self,
        node: Self::Node,
        namespace: Option<&str>,
        local_name: &str,
    ) -> Option<&str>;

    /// Returns an attribute value by local name, in any namespace.
    fn attribute_any_namespace(&self, node: Self::Node, local_name: &str) -> Option<&str>;

    /// Returns the first element child, or `None` when there is none.
    fn first_child(&self, node: Self::Node) -> Option<Self::Node>;

    /// Returns true when `node` is the document element, so `:root` matches.
    fn is_document_element(&self, node: Self::Node) -> bool;

    /// Returns true when `node` is the host of the queried shadow tree, so
    /// `:host` matches.
    fn is_shadow_host(&self, _node: Self::Node) -> bool {
        false
    }

    /// Returns the `id` attribute value.
    fn id(&self, node: Self::Node) -> Option<&str>;

    /// Returns an attribute value by name, comparing names ignoring ASCII case.
    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str>;

    /// Returns the parent element, or `None` for an element at the tree root.
    fn parent(&self, node: Self::Node) -> Option<Self::Node>;

    /// Returns the element immediately before this one under the same parent.
    fn previous_sibling(&self, node: Self::Node) -> Option<Self::Node>;

    /// Returns the next element sibling.
    fn next_sibling(&self, node: Self::Node) -> Option<Self::Node>;

    /// Returns the one-based position among the element siblings.
    ///
    /// Only elements count, so a text node between two elements changes
    /// nothing. An element with no parent node reports 1, as a browser does for
    /// a detached element. Returns `None` for a node that is not an element.
    fn element_index(&self, node: Self::Node) -> Option<u32>;

    /// Returns the one-based position among the siblings with the same local
    /// name, or `None` for a node that is not an element.
    fn same_type_index(&self, node: Self::Node) -> Option<u32>;

    /// Returns true when the element holds no child that affects emptiness.
    ///
    /// A comment, a processing instruction and an empty text node leave the
    /// element empty. An element child or a text node with data does not.
    fn is_empty(&self, node: Self::Node) -> bool;

    /// Returns true when `node` is the target of the URL fragment of its
    /// document, so `:target` matches it.
    fn is_target(&self, _node: Self::Node) -> bool {
        false
    }

    /// Returns true when the directionality of `node` is right-to-left.
    ///
    /// The default reads the `dir` attribute of the element and its ancestors,
    /// which is enough for any tree that carries no HTML algorithms.
    fn is_rtl(&self, node: Self::Node) -> bool {
        let mut current = Some(node);
        while let Some(element) = current {
            if let Some(value) = self.attribute(element, "dir") {
                let value = value.trim();
                if value.eq_ignore_ascii_case("rtl") {
                    return true;
                }
                if value.eq_ignore_ascii_case("ltr") {
                    return false;
                }
            }
            current = self.parent(element);
        }
        false
    }

    /// Returns true when the `class` attribute of the element holds `class`.
    ///
    /// Whitespace separates class names and comparison is byte for byte.
    fn has_class(&self, node: Self::Node, class: &str) -> bool {
        self.attribute(node, "class")
            .is_some_and(|value| value.split_ascii_whitespace().any(|known| known == class))
    }

    /// Returns true when the `class` attribute holds a class name that starts
    /// with `prefix` and has a character other than `-` directly after it.
    ///
    /// This is the class prefix selector `.foo-*`: the prefix ends with the
    /// dash, the name needs at least one character after it, and an extra dash
    /// right after the prefix disqualifies that token.
    fn has_class_prefix(&self, node: Self::Node, prefix: &str) -> bool {
        self.attribute(node, "class").is_some_and(|value| {
            value.split_ascii_whitespace().any(|known| {
                known.starts_with(prefix)
                    && known[prefix.len()..]
                        .chars()
                        .next()
                        .is_some_and(|next| next != '-')
            })
        })
    }
}

/// Attribute names whose values selectors compare ignoring ASCII case on an
/// HTML element in an HTML document, from the HTML case-sensitivity list.
const HTML_CASE_INSENSITIVE_VALUE_ATTRIBUTES: &[&str] = &[
    "accept",
    "accept-charset",
    "align",
    "alink",
    "axis",
    "bgcolor",
    "charset",
    "checked",
    "clear",
    "codetype",
    "color",
    "compact",
    "declare",
    "defer",
    "dir",
    "direction",
    "disabled",
    "enctype",
    "face",
    "frame",
    "hreflang",
    "http-equiv",
    "lang",
    "language",
    "link",
    "media",
    "method",
    "multiple",
    "nohref",
    "noresize",
    "noshade",
    "nowrap",
    "readonly",
    "rel",
    "rev",
    "rules",
    "scope",
    "scrolling",
    "selected",
    "shape",
    "target",
    "text",
    "type",
    "valign",
    "valuetype",
    "vlink",
];

/// Returns true when the default comparison of an attribute value ignores
/// ASCII case for an HTML element in an HTML document.
fn html_value_is_case_insensitive(name: &str) -> bool {
    HTML_CASE_INSENSITIVE_VALUE_ATTRIBUTES
        .iter()
        .any(|known| name.eq_ignore_ascii_case(known))
}

/// Returns true when `selector` matches `node`.
///
/// `scope` is the element that `:scope` stands for. `None` makes `:scope`
/// stand for the root element, which is what a stylesheet wants.
pub(crate) fn matches<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    selector: &Selector,
    scope: Option<F::Node>,
) -> bool {
    let compounds = selector.compounds();
    let combinators = selector.combinators();
    let Some(last) = compounds.len().checked_sub(1) else {
        return false;
    };
    match_from(
        facts,
        node,
        compounds,
        combinators,
        last,
        scope,
        None,
        false,
    )
}

/// Returns true when `selector` names `pseudo` on an element `node`.
///
/// The pseudo-element is ignored for the element match, so `div::first-letter`
/// matches a `div` when this function asks for `FirstLetter`. A selector whose
/// rightmost compound names another pseudo-element does not match.
pub(crate) fn matches_pseudo_element<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    selector: &Selector,
    pseudo: PseudoElement,
    scope: Option<F::Node>,
) -> bool {
    let compounds = selector.compounds();
    let combinators = selector.combinators();
    let Some(last) = compounds.len().checked_sub(1) else {
        return false;
    };
    let names = compounds[last].simples().iter().any(|simple| {
        matches!(simple, SimpleSelector::Pseudo(PseudoClass::PseudoElement(kind)) if *kind == pseudo)
    });
    if !names {
        return false;
    }
    match_from(facts, node, compounds, combinators, last, scope, None, true)
}

/// Matches the compound at `index` and then the compounds to its left.
#[allow(clippy::too_many_arguments)]
fn match_from<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    compounds: &[CompoundSelector],
    combinators: &[Combinator],
    index: usize,
    scope: Option<F::Node>,
    anchor: Option<F::Node>,
    skip_pseudo: bool,
) -> bool {
    if !matches_compound(facts, node, &compounds[index], scope, anchor, skip_pseudo) {
        return false;
    }
    if index == 0 {
        return true;
    }
    let previous = index - 1;
    match combinators[previous] {
        Combinator::Child => facts.parent(node).is_some_and(|parent| {
            match_from(
                facts,
                parent,
                compounds,
                combinators,
                previous,
                scope,
                anchor,
                false,
            )
        }),
        Combinator::Descendant => {
            let mut ancestor = facts.parent(node);
            while let Some(parent) = ancestor {
                if match_from(
                    facts,
                    parent,
                    compounds,
                    combinators,
                    previous,
                    scope,
                    anchor,
                    false,
                ) {
                    return true;
                }
                ancestor = facts.parent(parent);
            }
            false
        }
        Combinator::NextSibling => facts.previous_sibling(node).is_some_and(|sibling| {
            match_from(
                facts,
                sibling,
                compounds,
                combinators,
                previous,
                scope,
                anchor,
                false,
            )
        }),
        Combinator::SubsequentSibling => {
            let mut sibling = facts.previous_sibling(node);
            while let Some(current) = sibling {
                if match_from(
                    facts,
                    current,
                    compounds,
                    combinators,
                    previous,
                    scope,
                    anchor,
                    false,
                ) {
                    return true;
                }
                sibling = facts.previous_sibling(current);
            }
            false
        }
    }
}

/// Returns true when every simple selector of `compound` matches `node`.
fn matches_compound<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    compound: &CompoundSelector,
    scope: Option<F::Node>,
    anchor: Option<F::Node>,
    skip_pseudo: bool,
) -> bool {
    compound.simples().iter().all(|simple| {
        if skip_pseudo
            && matches!(
                simple,
                SimpleSelector::Pseudo(
                    PseudoClass::PseudoElement(_) | PseudoClass::PseudoElementNamed { .. }
                )
            )
        {
            return true;
        }
        matches_simple(facts, node, simple, scope, anchor)
    })
}

/// Returns true when one simple selector matches `node`.
fn matches_simple<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    simple: &SimpleSelector,
    scope: Option<F::Node>,
    anchor: Option<F::Node>,
) -> bool {
    match simple {
        // A type selector matches an element of the namespace it names. `*`
        // names no type, so it matches every element of that namespace, and a
        // node that is not an element matches nothing. A type name compares
        // ignoring ASCII case for an HTML element only, as Selectors Level 4
        // says, so an `svg` element keeps `linearGradient` and
        // `lineargradient` apart.
        SimpleSelector::Type(selector) => facts.local_name(node).is_some_and(|name| {
            let namespace = facts.namespace_uri(node);
            selector.namespace().matches(namespace)
                && selector.local_name().is_none_or(|expected| {
                    if facts.is_html_element(node) {
                        name.eq_ignore_ascii_case(expected)
                    } else {
                        name == expected
                    }
                })
        }),
        SimpleSelector::Id(id) => facts.id(node) == Some(id.as_str()),
        SimpleSelector::Class(class) => match class.strip_suffix('*') {
            Some(prefix) => facts.has_class_prefix(node, prefix),
            None => facts.has_class(node, class),
        },
        SimpleSelector::Attribute(attribute) => {
            let value = match attribute.namespace() {
                Namespace::Any => facts.attribute_any_namespace(node, attribute.name()),
                Namespace::None => facts.attribute_in(node, None, attribute.name()),
                Namespace::Named(uri) => facts.attribute_in(node, Some(uri), attribute.name()),
                // An unprefixed attribute selector means the default namespace,
                // which Zip never declares, so the name alone decides.
                Namespace::Default => facts.attribute(node, attribute.name()),
            };
            let default_ignore_case = facts.html_attribute_values_ignore_case(node)
                && html_value_is_case_insensitive(attribute.name());
            value.is_some_and(|value| attribute.matches_with_default(value, default_ignore_case))
        }
        SimpleSelector::Pseudo(pseudo) => pseudo.matches_node(facts, node, scope, anchor),
    }
}
