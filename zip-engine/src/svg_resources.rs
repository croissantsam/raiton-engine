//! Inlines external SVG resources into a document before layout.
//!
//! The engine has no network or SVG subresource loader in its layout path.
//! External `use` targets, paint servers, and markers are copied from the
//! resource document into a local `<defs>` element, and the references are
//! rewritten to local fragments. Data SVG URLs are decoded directly.

mod inliner;

use inliner::Inliner;
use zip_dom::{Attribute, Document, Namespace, NodeData, NodeId};

/// Reports whether a document names an external SVG resource.
pub(crate) fn has_external_svg_reference(document: &Document) -> bool {
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        if let Some(element) = document
            .node(node)
            .and_then(|node| node.data().as_element())
        {
            let is_use = element.name().eq_ignore_ascii_case("use");
            for attribute in element.attributes() {
                let name = attribute.name();
                let value = attribute.value().trim();
                if is_use
                    && name.eq_ignore_ascii_case("href")
                    && !value.is_empty()
                    && !value.starts_with('#')
                {
                    return true;
                }
                if has_external_url(value) {
                    return true;
                }
            }
        }
        if let Some(current) = document.node(node) {
            for child in current.children() {
                stack.push(*child);
            }
        }
    }
    false
}

/// Reports whether a value holds a `url()` that names an external resource.
fn has_external_url(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let Some((inner, _)) = url_argument(value, open) else {
            return false;
        };
        let target = unquote(inner.trim()).trim();
        if !target.is_empty()
            && !target.starts_with('#')
            && !target.starts_with("http:")
            && !target.starts_with("https:")
            && !target.starts_with("//")
        {
            return true;
        }
        start = open + inner.len() + 1;
    }
    false
}

/// Copies external SVG resources of a document into a local `<defs>`.
pub(crate) fn inline_external_svg_resources(
    document: &mut Document,
    loader: &dyn Fn(&str) -> Option<Vec<u8>>,
) {
    Inliner::inline(document, loader);
}

/// Returns the declarations of external `:target` rules for one target.
fn target_declarations(document: &Document, _target: NodeId) -> Vec<String> {
    let mut declarations = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        if document
            .element_name(node)
            .is_some_and(|name| name.eq_ignore_ascii_case("style"))
            && let Some(text) = document.text_content(node)
        {
            for block in text.split('}') {
                let Some((prelude, body)) = block.split_once('{') else {
                    continue;
                };
                if !prelude
                    .split(',')
                    .any(|selector| selector.trim().eq_ignore_ascii_case(":target"))
                {
                    continue;
                }
                for declaration in body.split(';') {
                    let Some((name, value)) = declaration.split_once(':') else {
                        continue;
                    };
                    let name = name.trim().to_ascii_lowercase();
                    let value = value.trim();
                    if !name.is_empty() && !value.is_empty() {
                        declarations.push(format!("{name}: {value}"));
                    }
                }
            }
        }
        if let Some(current) = document.node(node) {
            for child in current.children() {
                stack.push(*child);
            }
        }
    }
    declarations
}

/// Copies one node from a source document into the destination document.
fn copy_node(source: &Document, node: NodeId, destination: &mut Document) -> NodeId {
    let Some(current) = source.node(node) else {
        return destination.create_text("");
    };
    let copy = match current.data() {
        NodeData::Element(element) => {
            let copy = destination.create_element_ns(
                element.namespace_uri(),
                element.prefix(),
                element.name(),
            );
            for attribute in element.attributes() {
                if let Some(namespace) = attribute.namespace() {
                    let _ = destination.set_attribute_ns(
                        copy,
                        namespace,
                        attribute.prefix(),
                        attribute.name(),
                        attribute.value(),
                    );
                } else if let Some(prefix) = attribute.prefix() {
                    let _ = destination.set_attribute_with_prefix(
                        copy,
                        prefix,
                        attribute.name(),
                        attribute.value(),
                    );
                } else {
                    let _ = destination.set_attribute_preserving_case(
                        copy,
                        attribute.name(),
                        attribute.value(),
                    );
                }
            }
            copy
        }
        NodeData::Text(text) => destination.create_text(text),
        NodeData::Cdata(text) => destination.create_cdata(text),
        NodeData::Comment(text) => destination.create_comment(text),
        NodeData::ProcessingInstruction(instruction) => {
            destination.create_processing_instruction(instruction.target(), instruction.data())
        }
        NodeData::Doctype(doctype) => destination.create_doctype(doctype.clone()),
        NodeData::Document | NodeData::TemplateContents => destination.create_text(""),
    };
    for child in current.children() {
        let child_copy = copy_node(source, *child, destination);
        let _ = destination.append_child(copy, child_copy);
    }
    copy
}

/// Sets one attribute back on a node, keeping its namespace and prefix.
fn set_attribute(document: &mut Document, node: NodeId, attribute: &Attribute, value: &str) {
    if let Some(namespace) = attribute.namespace() {
        let _ =
            document.set_attribute_ns(node, namespace, attribute.prefix(), attribute.name(), value);
    } else if let Some(prefix) = attribute.prefix() {
        let _ = document.set_attribute_with_prefix(node, prefix, attribute.name(), value);
    } else {
        let _ = document.set_attribute_preserving_case(node, attribute.name(), value);
    }
}

/// Finds the first SVG element in a tree.
fn find_svg(document: &Document, node: NodeId) -> Option<NodeId> {
    let current = document.node(node)?;
    if document
        .element_name(node)
        .is_some_and(|name| name == "svg")
        && document.element_namespace(node) == Some(Namespace::Svg)
    {
        return Some(node);
    }
    for child in current.children() {
        if let Some(found) = find_svg(document, *child) {
            return Some(found);
        }
    }
    None
}

/// Splits a URL at its fragment.
fn split_fragment(reference: &str) -> (&str, &str) {
    match reference.split_once('#') {
        Some((path, fragment)) => (path.trim(), fragment),
        None => (reference.trim(), ""),
    }
}

/// Resolves one relative URL against the base resource path.
fn join_path(base: &str, reference: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    if !reference.starts_with('/') {
        let directory = base.rsplit_once('/').map_or("", |(directory, _)| directory);
        for part in directory.split('/') {
            if !part.is_empty() {
                parts.push(part);
            }
        }
    }
    for part in reference.trim_start_matches('/').split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            part => parts.push(part),
        }
    }
    parts.join("/")
}

/// Returns the text inside one `url(...)` and the index after the `)`.
fn url_argument(value: &str, open: usize) -> Option<(&str, usize)> {
    let rest = value.get(open..)?;
    let trimmed = rest.trim_start();
    let leading = rest.len() - trimmed.len();
    if let Some(quote) = trimmed
        .chars()
        .next()
        .filter(|character| *character == '\'' || *character == '"')
    {
        let inner = &trimmed[1..];
        let close = inner.find(quote)?;
        let after = &inner[close + 1..];
        let extra = after.trim_start();
        if !extra.starts_with(')') {
            return None;
        }
        let end = open + leading + 1 + close + 1 + (after.len() - extra.len()) + 1;
        Some((&inner[..close], end))
    } else {
        let close = trimmed.find(')')?;
        let end = open + leading + close + 1;
        Some((&trimmed[..close], end))
    }
}

/// Removes matching quotes around one URL argument.
fn unquote(text: &str) -> &str {
    if text.len() >= 2
        && ((text.starts_with('\'') && text.ends_with('\''))
            || (text.starts_with('"') && text.ends_with('"')))
    {
        &text[1..text.len() - 1]
    } else {
        text
    }
}

/// Percent-decodes one fragment identifier.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && let (Some(high), Some(low)) =
                (hex_value(bytes[index + 1]), hex_value(bytes[index + 2]))
        {
            out.push(high * 16 + low);
            index += 3;
            continue;
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Reads one hexadecimal digit.
fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}
