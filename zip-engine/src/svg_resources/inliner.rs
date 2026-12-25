//! The inliner that copies external SVG resources into a local `<defs>`.

use super::{
    copy_node, find_svg, join_path, percent_decode, set_attribute, split_fragment,
    target_declarations, unquote, url_argument,
};
use std::collections::{HashMap, VecDeque};
use zip_dom::{Document, Namespace, NodeId};
use zip_net::{DataUrl, Url};

impl<'a> Inliner<'a> {
    /// Copies the external resources of one document into its local `<defs>`.
    pub(super) fn inline(document: &'a mut Document, loader: &'a dyn Fn(&str) -> Option<Vec<u8>>) {
        let mut inliner = Self {
            document,
            loader,
            externals: HashMap::new(),
            copied: HashMap::new(),
            counter: 0,
            defs: None,
            pending: VecDeque::new(),
        };
        inliner
            .pending
            .push_back((inliner.document.root(), String::new()));
        inliner.run();
    }
}

pub(super) struct Inliner<'a> {
    document: &'a mut Document,
    loader: &'a dyn Fn(&str) -> Option<Vec<u8>>,
    externals: HashMap<String, Document>,
    copied: HashMap<String, String>,
    counter: usize,
    defs: Option<NodeId>,
    pending: VecDeque<(NodeId, String)>,
}

impl Inliner<'_> {
    pub(super) fn run(&mut self) {
        while let Some((start, base)) = self.pending.pop_front() {
            let mut stack = vec![start];
            while let Some(node) = stack.pop() {
                let element = self
                    .document
                    .node(node)
                    .and_then(|node| node.data().as_element())
                    .map(|element| {
                        (
                            element.name().to_ascii_lowercase(),
                            element.attributes().to_vec(),
                        )
                    });
                if let Some((tag, attributes)) = element {
                    let is_use = tag == "use";
                    let is_image = tag == "image";
                    let mut image_target = None;
                    for attribute in &attributes {
                        if !(is_use || is_image) || !attribute.name().eq_ignore_ascii_case("href") {
                            continue;
                        }
                        let trimmed = attribute.value().trim();
                        if trimmed.is_empty()
                            || trimmed.starts_with('#')
                            || trimmed.starts_with("data:")
                        {
                            continue;
                        }
                        if let Some(id) = self.external_id(&base, trimmed) {
                            if is_image {
                                image_target = Some(id);
                            } else {
                                let replacement = format!("#{id}");
                                set_attribute(self.document, node, attribute, &replacement);
                            }
                        }
                    }
                    if let Some(id) = image_target {
                        if let Some(parent) =
                            self.document.node(node).and_then(|node| node.parent())
                        {
                            let use_node =
                                self.document
                                    .create_element_ns(Namespace::Svg.uri(), None, "use");
                            for attribute in &attributes {
                                if attribute.name().eq_ignore_ascii_case("href") {
                                    continue;
                                }
                                if let Some(namespace) = attribute.namespace() {
                                    let _ = self.document.set_attribute_ns(
                                        use_node,
                                        namespace,
                                        attribute.prefix(),
                                        attribute.name(),
                                        attribute.value(),
                                    );
                                } else if let Some(prefix) = attribute.prefix() {
                                    let _ = self.document.set_attribute_with_prefix(
                                        use_node,
                                        prefix,
                                        attribute.name(),
                                        attribute.value(),
                                    );
                                } else {
                                    let _ = self.document.set_attribute_preserving_case(
                                        use_node,
                                        attribute.name(),
                                        attribute.value(),
                                    );
                                }
                            }
                            let _ = self.document.set_attribute_preserving_case(
                                use_node,
                                "href",
                                &format!("#{id}"),
                            );
                            let _ = self.document.replace_child(parent, use_node, node);
                            self.pending.push_back((use_node, base.clone()));
                        }
                        continue;
                    }
                    for attribute in attributes {
                        let name = attribute.name();
                        let value = attribute.value();
                        if is_use && name.eq_ignore_ascii_case("href") {
                            continue;
                        }
                        if value.to_ascii_lowercase().contains("url(")
                            && let Some(replacement) = self.rewrite_urls(&base, value)
                        {
                            set_attribute(self.document, node, &attribute, &replacement);
                        }
                    }
                }
                if let Some(current) = self.document.node(node) {
                    let children: Vec<NodeId> = current.children().to_vec();
                    for child in children.into_iter().rev() {
                        stack.push(child);
                    }
                }
            }
        }
    }

    /// Replaces each external `url()` in a value with a local fragment.
    fn rewrite_urls(&mut self, base: &str, value: &str) -> Option<String> {
        let lower = value.to_ascii_lowercase();
        let mut out = String::with_capacity(value.len());
        let mut pos = 0;
        let mut changed = false;
        while let Some(offset) = lower.get(pos..).and_then(|rest| rest.find("url(")) {
            let start = pos + offset;
            let open = start + 4;
            let Some((inner, end)) = url_argument(value, open) else {
                break;
            };
            out.push_str(&value[pos..start]);
            let target = unquote(inner.trim()).trim();
            if !target.is_empty()
                && !target.starts_with('#')
                && let Some(id) = self.external_id(base, target)
            {
                out.push_str(&format!("url(#{id})"));
                changed = true;
                pos = end;
                continue;
            }
            out.push_str(&value[start..end]);
            pos = end;
        }
        out.push_str(&value[pos..]);
        changed.then_some(out)
    }

    /// Copies one external target into the local definitions and returns its id.
    fn external_id(&mut self, base: &str, reference: &str) -> Option<String> {
        let trimmed = reference.trim();
        if trimmed.starts_with("data:") {
            return self.data_id(base, trimmed);
        }
        if trimmed.contains("://") || trimmed.starts_with("//") || trimmed.starts_with('/') {
            return None;
        }
        let (path, fragment) = split_fragment(trimmed);
        if path.is_empty() {
            return None;
        }
        let resolved = join_path(base, path);
        let key = if fragment.is_empty() {
            resolved.clone()
        } else {
            format!("{resolved}#{fragment}")
        };
        if let Some(id) = self.copied.get(&key) {
            return Some(id.clone());
        }
        let target = {
            let doc = self.external_document(&resolved)?;
            if fragment.is_empty() {
                doc.document_element_of(doc.root())?
            } else {
                doc.find_by_id_of(doc.root(), &percent_decode(fragment))?
            }
        };
        let id = self.store_target(&resolved, target, &resolved)?;
        self.copied.insert(key, id.clone());
        Some(id)
    }

    /// Decodes a data SVG URL and copies its target.
    fn data_id(&mut self, _base: &str, reference: &str) -> Option<String> {
        let (path, fragment) = split_fragment(reference);
        let key = if fragment.is_empty() {
            path.to_owned()
        } else {
            format!("{path}#{fragment}")
        };
        if let Some(id) = self.copied.get(&key) {
            return Some(id.clone());
        }
        if !self.externals.contains_key(&key) {
            let parsed = Url::parse(path).ok()?;
            let data = DataUrl::parse(&parsed).ok()??;
            let text = String::from_utf8_lossy(data.bytes()).into_owned();
            let doc = zip_dom::xml::parse_xml(&text)?;
            self.externals.insert(key.clone(), doc);
        }
        let target = {
            let doc = self.externals.get(&key)?;
            if fragment.is_empty() {
                doc.document_element_of(doc.root())?
            } else {
                doc.find_by_id_of(doc.root(), &percent_decode(fragment))?
            }
        };
        let id = self.store_target(&key, target, "")?;
        self.copied.insert(key, id.clone());
        Some(id)
    }

    /// Copies a target node into the local `<defs>` and returns the new id.
    fn store_target(&mut self, source_key: &str, target: NodeId, base: &str) -> Option<String> {
        let id = format!("__zip_ext_{}", self.counter);
        self.counter += 1;
        let definitions = self.ensure_defs();
        let (copied, declarations) = {
            let source = self.externals.get(source_key)?;
            let declarations = target_declarations(source, target);
            let copied = copy_node(source, target, self.document);
            (copied, declarations)
        };
        let _ = self
            .document
            .set_attribute_preserving_case(copied, "id", &id);
        if !declarations.is_empty() {
            let style = declarations.join("; ");
            let _ = self
                .document
                .set_attribute_preserving_case(copied, "style", &style);
        }
        let _ = self.document.append_child(definitions, copied);
        if !base.is_empty() {
            self.pending.push_back((copied, base.to_owned()));
        }
        Some(id)
    }

    /// Returns the local `<defs>` element, creating it when absent.
    fn ensure_defs(&mut self) -> NodeId {
        if let Some(node) = self.defs {
            return node;
        }
        let svg = find_svg(self.document, self.document.root()).unwrap_or_else(|| {
            self.document
                .node(self.document.root())
                .and_then(|root| root.children().first().copied())
                .unwrap_or_else(|| self.document.root())
        });
        let defs = self
            .document
            .create_element_ns(Namespace::Svg.uri(), None, "defs");
        let _ = self.document.append_child(svg, defs);
        self.defs = Some(defs);
        defs
    }

    /// Loads and parses one external resource document, with a cache.
    fn external_document(&mut self, resolved: &str) -> Option<&Document> {
        if !self.externals.contains_key(resolved) {
            let bytes = (self.loader)(resolved)?;
            let text = String::from_utf8_lossy(&bytes).into_owned();
            let path = resolved
                .split(['?', '#'])
                .next()
                .unwrap_or(resolved)
                .to_ascii_lowercase();
            let document = if path.ends_with(".html") || path.ends_with(".htm") {
                zip_dom::parse_document(&text)
            } else {
                zip_dom::xml::parse_xml(&text).unwrap_or_else(|| zip_dom::parse_document(&text))
            };
            self.externals.insert(resolved.to_owned(), document);
        }
        self.externals.get(resolved)
    }
}
