//! Simple CSS selector over the document of a running script.

use zip_dom::{Document, NodeId};

/// A simple CSS selector: an optional name, id and class.
pub(super) struct Selector {
    name: Option<String>,
    id: Option<String>,
    class: Option<String>,
}

impl Selector {
    /// Parses `source`, or returns `None` when it is not a simple selector.
    pub(super) fn parse(source: &str) -> Option<Self> {
        let mut rest = source.trim();
        if rest.is_empty() {
            return None;
        }
        let mut name = None;
        if !rest.starts_with(['#', '.']) {
            let end = rest.find(['#', '.']).unwrap_or(rest.len());
            let (tag, tail) = rest.split_at(end);
            rest = tail;
            if tag != "*" {
                name = Some(tag.to_ascii_lowercase());
            }
        }
        let mut id = None;
        let mut class = None;
        while let Some(marker) = rest.chars().next() {
            let is_id = match marker {
                '#' => true,
                '.' => false,
                _ => return None,
            };
            let value = &rest[1..];
            let end = value.find(['#', '.']).unwrap_or(value.len());
            let (value, tail) = value.split_at(end);
            rest = tail;
            if value.is_empty() {
                return None;
            }
            if is_id {
                id = Some(value.to_owned());
            } else {
                class = Some(value.to_owned());
            }
        }
        Some(Self { name, id, class })
    }

    /// Returns `true` when `node` is an element that the selector names.
    pub(super) fn matches(&self, document: &Document, node: NodeId) -> bool {
        let Some(found) = document.element_name(node) else {
            return false;
        };
        if self
            .name
            .as_ref()
            .is_some_and(|want| !found.eq_ignore_ascii_case(want))
        {
            return false;
        }
        if let Some(id) = &self.id {
            if document.attribute(node, "id") != Some(id.as_str()) {
                return false;
            }
        }
        if let Some(class) = &self.class {
            let found = document.attribute(node, "class").is_some_and(|value| {
                value
                    .split_ascii_whitespace()
                    .any(|candidate| candidate == class)
            });
            if !found {
                return false;
            }
        }
        true
    }
}
