//! Namespace binding, resolution and element creation.

use super::names::split_name;
use super::{Parser, XML_NAMESPACE, XMLNS_NAMESPACE};
use crate::NodeId;

impl Parser<'_, '_, '_> {
    /// Creates the element with its namespace, its bindings and its attributes.
    pub(super) fn build(
        &mut self,
        qualified: &str,
        attributes: Vec<(String, String)>,
    ) -> Option<NodeId> {
        // The bindings of this element are read before the element exists, so
        // the declarations join the scope first and the prefix is resolved
        // against the widened scope.
        self.push_bindings(&attributes)?;
        let (prefix, local) = split_name(qualified);
        let namespace = self.resolve(prefix)?;
        let element =
            self.document
                .create_element_ns(namespace.as_deref().unwrap_or(""), prefix, local);
        for (name, value) in attributes {
            // A declaration lives in the XMLNS namespace: `xmlns` has the
            // local name `xmlns` and no prefix, and `xmlns:x` has the prefix
            // `xmlns` and the local name `x`. Keeping it out of that namespace
            // hides the declaration from `lookupPrefix` and
            // `lookupNamespaceURI`.
            if name == "xmlns" || name.starts_with("xmlns:") {
                match name.split_once(':') {
                    Some((_, local)) => self.document.set_attribute_ns(
                        element,
                        XMLNS_NAMESPACE,
                        Some("xmlns"),
                        local,
                        &value,
                    ),
                    None => self.document.set_attribute_ns(
                        element,
                        XMLNS_NAMESPACE,
                        None,
                        "xmlns",
                        &value,
                    ),
                }
                .ok()?;
                continue;
            }
            let (prefix, local) = split_name(&name);
            match prefix {
                None => {
                    self.document
                        .set_attribute_preserving_case(element, local, &value)
                        .ok()?;
                }
                Some(prefix) => {
                    let namespace = self.resolve(Some(prefix))?;
                    self.document
                        .set_attribute_ns(
                            element,
                            namespace.as_deref().unwrap_or(""),
                            Some(prefix),
                            local,
                            &value,
                        )
                        .ok()?;
                }
            }
        }
        Some(element)
    }

    /// Pushes the `xmlns` bindings of `attributes` on the scope.
    pub(super) fn push_bindings(&mut self, attributes: &[(String, String)]) -> Option<()> {
        for (name, value) in attributes {
            if name == "xmlns" {
                self.scope.push((String::new(), value.clone()));
            } else if let Some(prefix) = name.strip_prefix("xmlns:") {
                // The `xmlns` prefix is reserved, and `xml` may only name its
                // own namespace.
                if prefix == "xmlns" || (prefix == "xml" && value != XML_NAMESPACE) {
                    return None;
                }
                self.scope.push((prefix.to_owned(), value.clone()));
            }
        }
        Some(())
    }

    /// Resolves `prefix` in the current scope.
    pub(super) fn resolve(&self, prefix: Option<&str>) -> Option<Option<String>> {
        let Some(prefix) = prefix else {
            return Some(self.default_namespace());
        };
        if prefix == "xml" {
            return Some(Some(XML_NAMESPACE.to_owned()));
        }
        self.scope
            .iter()
            .rev()
            .find(|(name, _)| name == prefix)
            .map(|(_, uri)| Some(uri.clone()))
    }

    /// Returns the default namespace in scope, or `None` when it is empty.
    pub(super) fn default_namespace(&self) -> Option<String> {
        self.scope
            .iter()
            .rev()
            .find(|(name, _)| name.is_empty())
            .and_then(|(_, uri)| (!uri.is_empty()).then(|| uri.clone()))
    }
}
