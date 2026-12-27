use super::*;
use zip_dom::{Document, DomError, Namespace, NodeId};

/// Parses `html` as body content and appends it to the document body.
///
/// The fragment is parsed in its own document, so every node is copied into
/// `document` before it is attached. The returned count is the number of source
/// nodes that were copied.
pub(crate) fn write_html(
    document: &mut Document,
    root: NodeId,
    html: &str,
) -> Result<usize, DomError> {
    let target = find_element_in(document, root, "body").unwrap_or(root);
    let (holder, copied) =
        parse_into_fragment_count(document, "body", html, &FragmentSanitizer::none())?;
    insert_before(document, target, holder, None)?;
    Ok(copied)
}

/// Parses `html` as a fragment in `context` and inserts it before `reference`.
pub(crate) fn write_html_at_position(
    document: &mut Document,
    target: NodeId,
    context: &str,
    html: &str,
    reference: Option<NodeId>,
) -> Result<usize, DomError> {
    let (holder, copied) =
        parse_into_fragment_count(document, context, html, &FragmentSanitizer::none())?;
    insert_before(document, target, holder, reference)?;
    Ok(copied)
}

/// Parses `html` as a fragment in `context` and appends it to `target`.
pub(crate) fn write_html_at(
    document: &mut Document,
    target: NodeId,
    context: &str,
    html: &str,
) -> Result<usize, DomError> {
    write_html_at_position(document, target, context, html, None)
}

/// Parses `html` as a whole HTML document into the children of `root`.
///
/// A document without a parser (`document.open()` or `createHTMLDocument`)
/// gets its `html`, `head` and `body` from the parser, so a leading `script`
/// lands in the head as it does in a browser. The old children go first.
pub(crate) fn write_document_html(
    document: &mut Document,
    root: NodeId,
    html: &str,
) -> Result<usize, DomError> {
    let children: Vec<NodeId> = document
        .node(root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        document.remove_child(root, child)?;
    }
    let (holder, copied) =
        parse_into_fragment_count(document, "html", html, &FragmentSanitizer::none())?;
    // A document that only holds comments keeps them at the root until the
    // content needs `html`, `head` or `body`. The fragment parser adds empty
    // `head` and `body` elements, which do not count as content.
    let children = document
        .node(holder)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let only_comments = !children.is_empty()
        && children.iter().all(|child| {
            let Some(node) = document.node(*child) else {
                return true;
            };
            match node.data() {
                zip_dom::NodeData::Comment(_) => true,
                _ => {
                    matches!(document.element_name(*child), Some("head") | Some("body"))
                        && node.children().is_empty()
                }
            }
        });
    if only_comments {
        for child in children {
            if document
                .node(child)
                .is_some_and(|node| !matches!(node.data(), zip_dom::NodeData::Comment(_)))
            {
                let _ = document.remove_child(holder, child);
            }
        }
        insert_before(document, root, holder, None)?;
        return Ok(copied);
    }
    // The fragment parser gives the head and the body of the document without
    // the `html` root, so a fresh `html` element holds them.
    let element = document.create_element("html");
    document.append_child(root, element)?;
    insert_before(document, element, holder, None)?;
    Ok(copied)
}

/// Replaces the children of `root` with a full HTML parse of `html`.
///
/// While the input stream is open, a document that holds only a doctype or
/// comments does not get the `html` element of the parser yet. The parser adds
/// that element when the stream closes.
pub(crate) fn write_stream_document_html(
    document: &mut Document,
    root: NodeId,
    html: &str,
    closed: bool,
) -> Result<(usize, bool), DomError> {
    let parsed = zip_dom::parse_document(html);
    let children: Vec<NodeId> = parsed
        .node(parsed.root())
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let only_meta = !closed && only_doctype_or_comments(html);
    let mut quirks = parsed.quirks_mode() || legacy_quirks_doctype(html);
    if !closed && (html.trim().is_empty() || incomplete_doctype(html)) {
        quirks = false;
    }
    let existing: Vec<NodeId> = document
        .node(root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in existing {
        document.remove_child(root, child)?;
    }
    let mut copied = 0;
    let mut map = std::collections::HashMap::new();
    for child in children {
        let is_html_root = parsed
            .node(child)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.namespace() == Namespace::Html && element.name() == "html"
            });
        if only_meta && is_html_root {
            continue;
        }
        import_node_mapped(&parsed, child, document, root, &mut copied, &mut map)?;
    }
    Ok((copied, quirks))
}

/// Reports whether `html` has an old public doctype that gives quirks mode.
fn legacy_quirks_doctype(html: &str) -> bool {
    let lower = html.to_ascii_lowercase();
    lower.contains("-//ietf//dtd html 3//") || lower.contains("-//ietf//dtd html 3.0//")
}

/// Reports whether `html` has a doctype that has not closed yet.
fn incomplete_doctype(html: &str) -> bool {
    let lower = html.to_ascii_lowercase();
    let Some(start) = lower.find("<!doctype") else {
        return false;
    };
    !lower[start..].contains('>')
}

/// Reports whether `html` holds only whitespace, doctypes and comments.
fn only_doctype_or_comments(html: &str) -> bool {
    let lower = html.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index].is_ascii_whitespace() {
            index += 1;
            continue;
        }
        if lower[index..].starts_with("<!doctype") {
            let Some(end) = lower[index..].find('>') else {
                return false;
            };
            index += end + 1;
            continue;
        }
        if lower[index..].starts_with("<!--") {
            let Some(end) = lower[index + 4..].find("-->") else {
                return false;
            };
            index += 4 + end + 3;
            continue;
        }
        return false;
    }
    true
}

/// Appends one `document.write` chunk to an already built document body.
///
/// Used after a script changed the document between writes, so the change is
/// kept. Templates can still target markers that are already in the document.
pub(crate) fn write_document_html_incremental(
    document: &mut Document,
    root: NodeId,
    html: &str,
) -> Result<usize, DomError> {
    let target = find_element_in(document, root, "body").unwrap_or(root);
    let (holder, copied) =
        parse_into_fragment_count(document, "body", html, &FragmentSanitizer::none())?;
    insert_before(document, target, holder, None)?;
    crate::template_for::apply_to_document(document, root);
    Ok(copied)
}

/// Replaces the children of `node` with `html` parsed in its context.
///
/// The context element decides how the markup parses, so `innerHTML` on a
/// `table` keeps a `tr` child. The fragment parses in its own document and
/// every node is then copied into `document`.
pub(crate) fn set_inner_html(
    document: &mut Document,
    node: NodeId,
    html: &str,
) -> Result<(), DomError> {
    let context = fragment_context(document, node);
    // The children of a template live in its contents fragment, so the parse
    // lands there and not under the template element itself. A template that
    // no parser built gets its fragment here.
    let target = match template_contents(document, node) {
        Some(contents) => contents,
        None => {
            let is_template = document
                .node(node)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html && element.name() == "template"
                });
            if !is_template {
                node
            } else {
                let contents = document.create_template_contents();
                if document.append_child(node, contents).is_err() {
                    node
                } else {
                    contents
                }
            }
        }
    };
    let children: Vec<NodeId> = document
        .node(target)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        document.remove_child(target, child)?;
    }
    let (holder, _copied) =
        parse_into_fragment_count(document, &context, html, &FragmentSanitizer::none())?;
    insert_before(document, target, holder, None)?;
    Ok(())
}

/// Serializes the children of `node` as a well-formed XML fragment.
///
/// Returns `None` when the tree holds a name or a character that XML rejects,
/// so the caller throws `InvalidStateError`.
pub(crate) fn inner_html_xml(document: &Document, node: NodeId) -> Option<String> {
    let node = template_contents(document, node).unwrap_or(node);
    crate::serializer::serialize_xml_fragment(document, node)
}

/// Replaces the children of `node` with markup parsed as XML.
///
/// Returns `Ok(false)` when the markup is not well-formed XML, so the caller
/// throws `SyntaxError` and leaves the tree unchanged.
pub(crate) fn set_xml_inner_html(
    document: &mut Document,
    node: NodeId,
    markup: &str,
) -> Result<bool, DomError> {
    let bindings = in_scope_namespaces(document, node);
    let Some(parsed) = zip_dom::xml::parse_xml_fragment(markup, &bindings) else {
        return Ok(false);
    };
    let holder = create_fragment(document);
    let source_root = parsed.root();
    let children: Vec<NodeId> = parsed
        .node(source_root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let mut copied = 0;
    for child in children {
        import_xml_node(&parsed, child, document, holder, &mut copied)?;
    }
    let target = template_contents(document, node).unwrap_or(node);
    let existing: Vec<NodeId> = document
        .node(target)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in existing {
        document.remove_child(target, child)?;
    }
    insert_before(document, target, holder, None)?;
    Ok(true)
}

/// Returns the parser context for the children of `node`.
pub(crate) fn fragment_context(document: &Document, node: NodeId) -> String {
    element_context(document, node).unwrap_or_else(|| "div".to_owned())
}

/// Returns `true` when `node` is an element of `namespace` with local `name`.
pub(crate) fn is_element(
    document: &Document,
    node: NodeId,
    namespace: Namespace,
    name: &str,
) -> bool {
    document.element_namespace(node) == Some(namespace) && document.element_name(node) == Some(name)
}

/// Returns the first child element of `parent`.
pub(crate) fn first_child_element(document: &Document, parent: NodeId) -> Option<NodeId> {
    document
        .node(parent)?
        .children()
        .iter()
        .copied()
        .find(|child| kind(document, *child) == Some(NodeKind::Element))
}

/// Returns the SVG `title` child of an SVG `svg` root, when it is its first element.
pub(crate) fn svg_title(document: &Document, root: NodeId) -> Option<NodeId> {
    let child = first_child_element(document, root)?;
    is_element(document, child, Namespace::Svg, "title").then_some(child)
}

/// Returns the first HTML `title` element in tree order under `root`.
///
/// A prefixed `title` element is not an HTML title element of a document.
pub(crate) fn find_title(document: &Document, root: NodeId) -> Option<NodeId> {
    let mut stack = vec![root];
    while let Some(current) = stack.pop() {
        if is_element(document, current, Namespace::Html, "title")
            && document.element_qualified_name(current).as_deref() == Some("title")
        {
            return Some(current);
        }
        if kind(document, current) == Some(NodeKind::TemplateContents) {
            continue;
        }
        if let Some(node) = document.node(current) {
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
    }
    None
}

/// Returns the `head` child of an HTML `html` root element.
pub(crate) fn document_head(document: &Document, root: NodeId) -> Option<NodeId> {
    let html = document.document_element_of(root)?;
    if !is_element(document, html, Namespace::Html, "html") {
        return None;
    }
    document
        .node(html)?
        .children()
        .iter()
        .copied()
        .find(|child| is_element(document, *child, Namespace::Html, "head"))
}

/// Replaces the children of `node` with one text node, or none for empty text.
pub(crate) fn set_child_text(
    document: &mut Document,
    node: NodeId,
    text: &str,
) -> Result<(), DomError> {
    let children: Vec<NodeId> = document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        document.remove_child(node, child)?;
    }
    if !text.is_empty() {
        document.append_text(node, text)?;
    }
    Ok(())
}

/// Reads `document.title` for the document root `root`.
pub(crate) fn title_of(document: &Document, root: NodeId) -> String {
    let Some(document_element) = document.document_element_of(root) else {
        return String::new();
    };
    if is_element(document, document_element, Namespace::Svg, "svg") {
        return svg_title(document, document_element)
            .and_then(|title| document.text_content(title))
            .unwrap_or_default();
    }
    let Some(title) = find_title(document, root) else {
        return String::new();
    };
    document
        .text_content(title)
        .map(|text| text.split_ascii_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default()
}

/// Replaces the document title, creating the `title` element when missing.
pub(crate) fn set_title(
    document: &mut Document,
    root: NodeId,
    title: &str,
) -> Result<(), DomError> {
    let Some(document_element) = document.document_element_of(root) else {
        return Ok(());
    };
    if is_element(document, document_element, Namespace::Svg, "svg") {
        if let Some(existing) = svg_title(document, document_element) {
            return set_child_text(document, existing, title);
        }
        let element = document.create_element_in(Namespace::Svg, "title");
        let reference = document
            .node(document_element)
            .and_then(|node| node.children().first())
            .copied();
        insert_before(document, document_element, element, reference)?;
        if !title.is_empty() {
            document.append_text(element, title)?;
        }
        return Ok(());
    }
    if let Some(existing) = find_title(document, root) {
        return set_child_text(document, existing, title);
    }
    let Some(head) = document_head(document, root) else {
        return Ok(());
    };
    let element = document.create_element("title");
    document.append_child(head, element)?;
    if !title.is_empty() {
        document.append_text(element, title)?;
    }
    Ok(())
}
