//! The prefix map, the state and the closing markup of one XML serialization.

use super::{XML_NAMESPACE, XMLNS_NAMESPACE, write_children};
use zip_dom::{Document, NodeId};

/// The namespace a serialized subtree inherits from its parent.
///
/// `None` is the null namespace: no default declaration is in scope. `Some("")`
/// is a default declaration that maps the null namespace, which is what a
/// `xmlns=""` attribute writes.
pub(super) type Context<'a> = Option<&'a str>;

/// The namespace prefix map: one prefix per namespace, the last one seen wins.
#[derive(Clone, Default)]
pub(super) struct PrefixMap {
    entries: Vec<(String, String)>,
}

impl PrefixMap {
    /// Returns the prefix that maps `namespace`, if the map holds one.
    pub(super) fn prefix(&self, namespace: &str) -> Option<String> {
        self.entries
            .iter()
            .rev()
            .find(|(key, _)| key == namespace)
            .map(|(_, prefix)| prefix.clone())
    }

    /// Returns `true` when some namespace in the map takes `prefix`.
    ///
    /// An attribute keeps the prefix it was written with only when no other
    /// namespace has claimed it: two prefixes that differ in case are two
    /// different prefixes.
    pub(super) fn uses_prefix(&self, prefix: &str) -> bool {
        self.entries.iter().any(|(_, value)| value == prefix)
    }

    /// Binds `namespace` to `prefix`, replacing the prefix seen before it.
    pub(super) fn set(&mut self, namespace: &str, prefix: &str) {
        if let Some(entry) = self.entries.iter_mut().find(|(key, _)| key == namespace) {
            entry.1 = prefix.to_owned();
        } else {
            self.entries.push((namespace.to_owned(), prefix.to_owned()));
        }
    }
}

/// The state one serialization carries: the generated prefix counter.
pub(super) struct State {
    /// The number the next generated prefix takes.
    pub(super) next: u32,
}

impl State {
    /// Generates a prefix for `namespace` and binds it in `map`.
    pub(super) fn generate(&mut self, map: &mut PrefixMap, namespace: &str) -> String {
        let prefix = format!("ns{}", self.next);
        self.next += 1;
        map.set(namespace, &prefix);
        prefix
    }
}

/// What an open element carries into its closing markup.
pub(super) struct Open<'a> {
    /// The qualified name of the element, as it was written.
    pub(super) qualified: String,
    /// Whether an empty element keeps an explicit end tag.
    pub(super) keeps_end_tag: bool,
    /// The namespace the element gives its children.
    pub(super) inherited: Context<'a>,
}

/// Turns a declared default namespace into the context of the children.
pub(super) fn default_context(default: &str) -> Context<'_> {
    if default.is_empty() {
        None
    } else {
        Some(default)
    }
}

/// Closes an element: an empty element of XML takes `/>`, and an empty one of
/// HTML keeps an explicit end tag, as the HTML parser reads it back.
pub(super) fn close(
    document: &Document,
    node: NodeId,
    open: Open<'_>,
    mut markup: String,
    map: &PrefixMap,
    state: &mut State,
    strict: bool,
) -> Option<String> {
    let children = document.node(node)?.children();
    if children.is_empty() && !open.keeps_end_tag {
        markup.push_str(if strict { " />" } else { "/>" });
        return Some(markup);
    }
    markup.push('>');
    markup.push_str(&write_children(
        document,
        node,
        open.inherited,
        map,
        state,
        strict,
    )?);
    markup.push_str(&format!("</{}>", open.qualified));
    Some(markup)
}

/// Records the `xmlns` declarations of one element in `map`, and returns the
/// default declaration the element writes, when it writes one.
pub(super) fn record_namespace(
    element: &zip_dom::Element,
    map: &mut PrefixMap,
    local_prefixes: &mut Vec<String>,
) -> Option<String> {
    let mut default = None;
    for attribute in element.attributes() {
        if attribute.namespace() != Some(XMLNS_NAMESPACE) {
            continue;
        }
        match attribute.prefix() {
            None => default = Some(attribute.value().to_owned()),
            Some(_) => {
                let definition = attribute.value();
                if definition == XML_NAMESPACE {
                    continue;
                }
                map.set(definition, attribute.name());
                local_prefixes.push(attribute.name().to_owned());
            }
        }
    }
    default
}
