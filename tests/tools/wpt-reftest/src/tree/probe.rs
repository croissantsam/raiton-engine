//! Reads the nodes, resources and scripts of a probe tree.

use super::sink::local_name;
use super::{Probe, RESOURCES, SILENT};

impl Probe {
    /// Returns the element nodes in document order.
    pub(crate) fn elements(&self) -> Vec<usize> {
        let mut order = Vec::new();
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            if self.nodes[node].name.is_some() {
                order.push(node);
            }
            let children = &self.nodes[node].children;
            for &child in children.iter().rev() {
                pending.push(child);
            }
        }
        order
    }

    /// Returns the element name of a node.
    pub(crate) fn name(&self, node: usize) -> Option<&str> {
        self.nodes[node].name.as_deref()
    }

    /// Returns an attribute value, ignoring ASCII case in the name.
    pub(crate) fn attribute(&self, node: usize, name: &str) -> Option<&str> {
        self.nodes[node]
            .attributes
            .iter()
            .find(|attribute| attribute.0.eq_ignore_ascii_case(name))
            .map(|attribute| attribute.1.as_str())
    }

    /// Reports whether the page holds text outside `style`, `script`, `title`,
    /// `noscript` and `template`.
    pub(crate) fn has_text(&self) -> bool {
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            let current = &self.nodes[node];
            if current.name.as_deref().is_some_and(|name| {
                SILENT
                    .iter()
                    .any(|silent| name.eq_ignore_ascii_case(silent))
            }) {
                continue;
            }
            if current
                .text
                .as_deref()
                .is_some_and(|text| !text.trim().is_empty())
            {
                return true;
            }
            for &child in &current.children {
                pending.push(child);
            }
        }
        false
    }

    /// Reports whether the page holds content that should paint a box or text.
    ///
    /// The `html`, `head` and `body` containers alone paint nothing. Any other
    /// element that is not a metadata element, or any non-blank text outside a
    /// silent subtree, counts as visible content. A uniform image from such a
    /// page means the engine painted no box, not that the page is empty.
    pub(crate) fn has_visible_content(&self) -> bool {
        // Subtrees with no visible content at all.
        const SILENT_SUBTREES: [&str; 8] = [
            "head", "title", "meta", "link", "style", "script", "noscript", "template",
        ];
        // Nodes that hold other content but paint nothing themselves.
        const CONTAINERS: [&str; 5] = ["html", "body", "base", "desc", "metadata"];
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            let current = &self.nodes[node];
            let name = current.name.as_deref().map(local_name);
            if name.is_some_and(|name| {
                SILENT_SUBTREES
                    .iter()
                    .any(|silent| name.eq_ignore_ascii_case(silent))
            }) {
                continue;
            }
            let container = name.is_some_and(|name| {
                CONTAINERS
                    .iter()
                    .any(|container| name.eq_ignore_ascii_case(container))
            });
            if current.root_element && name == Some("svg") {
                // The root element of an SVG document is its document element,
                // not an inline `<svg>` that paints a replaced box.
            } else if !container
                && (name.is_some()
                    || current
                        .text
                        .as_deref()
                        .is_some_and(|text| !text.trim().is_empty()))
            {
                return true;
            }
            for &child in &current.children {
                pending.push(child);
            }
        }
        false
    }

    /// Returns the element name and the source of every element that needs a
    /// resource.
    ///
    /// The source is `Some` for an element that names a file, and `None` for
    /// an inline `<svg>` or `<canvas>`, which needs no file. A `src` wins over
    /// a `href`, and `data` covers an `<object>` that carries its document.
    pub(crate) fn resource_sources(&self) -> Vec<(&str, Option<String>)> {
        self.nodes
            .iter()
            .filter_map(|node| {
                let name = local_name(node.name.as_deref()?);
                if node.root_element && name.eq_ignore_ascii_case("svg") {
                    return None;
                }
                if !RESOURCES
                    .iter()
                    .any(|resource| name.eq_ignore_ascii_case(resource))
                {
                    return None;
                }
                let source = ["src", "href", "data"].into_iter().find_map(|wanted| {
                    node.attributes
                        .iter()
                        .find(|(name, _)| name.eq_ignore_ascii_case(wanted))
                        .map(|(_, value)| value.clone())
                });
                Some((name, source))
            })
            .collect()
    }

    /// Reports whether the document holds an SVG animation element.
    pub(crate) fn has_animation(&self) -> bool {
        const ANIMATIONS: [&str; 5] = [
            "animate",
            "set",
            "animateMotion",
            "animateTransform",
            "animateColor",
        ];
        self.nodes.iter().any(|node| {
            node.name.as_deref().map(local_name).is_some_and(|name| {
                ANIMATIONS
                    .iter()
                    .any(|animation| name.eq_ignore_ascii_case(animation))
            })
        })
    }

    /// Reports whether the document holds a `script` element that runs.
    ///
    /// A `script` inside a `template` never runs, so its subtree is skipped.
    /// The parser builds the tree, so the word `script` in a comment, in a
    /// style block or in text is not a script element.
    pub(crate) fn has_script(&self) -> bool {
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            let current = &self.nodes[node];
            if let Some(name) = current.name.as_deref().map(local_name) {
                if name.eq_ignore_ascii_case("template") {
                    continue;
                }
                if name.eq_ignore_ascii_case("script") {
                    return true;
                }
            }
            for &child in &current.children {
                pending.push(child);
            }
        }
        false
    }

    /// Reports whether the document holds a `script` element of type
    /// `module`, which the engine realm does not load.
    pub(crate) fn has_module_script(&self) -> bool {
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            let current = &self.nodes[node];
            if let Some(name) = current.name.as_deref().map(local_name) {
                if name.eq_ignore_ascii_case("template") {
                    continue;
                }
                if name.eq_ignore_ascii_case("script")
                    && current.attributes.iter().any(|(name, value)| {
                        name.eq_ignore_ascii_case("type")
                            && value.trim().eq_ignore_ascii_case("module")
                    })
                {
                    return true;
                }
            }
            for &child in &current.children {
                pending.push(child);
            }
        }
        false
    }

    /// Returns the CSS text of the page: the content of its `<style>` elements
    /// and the `style` attributes of its elements.
    ///
    /// Comments and visible text are not CSS, so a `url()` or an `@import`
    /// written there is not a resource the page needs.
    pub(crate) fn style_sources(&self) -> Vec<&str> {
        let mut sources = Vec::new();
        for (index, node) in self.nodes.iter().enumerate() {
            if node
                .name
                .as_deref()
                .map(local_name)
                .is_some_and(|name| name.eq_ignore_ascii_case("style"))
            {
                for child in &node.children {
                    if let Some(text) = self.nodes[*child].text.as_deref() {
                        sources.push(text);
                    }
                }
            }
            if let Some(style) = self.attribute(index, "style") {
                sources.push(style);
            }
        }
        sources
    }

    /// Reports whether a `link` element names a stylesheet.
    pub(crate) fn has_stylesheet_link(&self) -> bool {
        self.nodes.iter().any(|node| {
            node.name.as_deref().map(local_name) == Some("link")
                && node.attributes.iter().any(|attribute| {
                    attribute.0.eq_ignore_ascii_case("rel")
                        && attribute
                            .1
                            .split_ascii_whitespace()
                            .any(|token| token.eq_ignore_ascii_case("stylesheet"))
                })
        })
    }
}
