use super::*;
use zip_dom::{Document, DomError, Namespace, NodeData, NodeId};

/// Joins text nodes that became adjacent after filtering.
pub(crate) fn merge_adjacent_text(document: &mut Document, parent: NodeId) {
    loop {
        let children = document
            .node(parent)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let mut merged = false;
        for pair in children.windows(2) {
            let (first, second) = (pair[0], pair[1]);
            let first_text = document
                .node(first)
                .and_then(|node| node.data().as_text().map(str::to_owned));
            let second_text = document
                .node(second)
                .and_then(|node| node.data().as_text().map(str::to_owned));
            if let (Some(mut first_text), Some(second_text)) = (first_text, second_text) {
                first_text.push_str(&second_text);
                if document.set_character_data(first, &first_text).is_ok()
                    && document.remove_child(parent, second).is_ok()
                {
                    merged = true;
                    break;
                }
            }
        }
        if !merged {
            return;
        }
    }
}

/// Rejects a parent that the standard refuses for this position.
pub(crate) fn reject_partial_parent(
    document: &Document,
    parent: NodeId,
    insertion: Insertion,
) -> Result<(), DomError> {
    let Some(node) = document.node(parent) else {
        return Ok(());
    };
    let _ = insertion;
    match node.data() {
        NodeData::Document => Err(DomError::Cycle),
        NodeData::Element(element) if is_html_root(element) || is_template_element(element) => {
            Err(DomError::Cycle)
        }
        _ => Ok(()),
    }
}

/// Returns `true` for the `html` element of the HTML namespace.
pub(crate) fn is_html_root(element: &zip_dom::Element) -> bool {
    element.namespace() == Namespace::Html && element.name() == "html"
}

/// Returns `true` for a `template` element of the HTML namespace.
pub(crate) fn is_template_element(element: &zip_dom::Element) -> bool {
    element.name() == "template" && element.namespace_uri() == Namespace::Html.uri()
}

/// Returns `true` for a script element of the HTML or the SVG namespace, with or
/// without a prefix.
pub(crate) fn is_script_element(document: &Document, node: NodeId) -> bool {
    let element = match document.node(node).map(|node| node.data()) {
        Some(NodeData::Element(element)) => element,
        _ => return false,
    };
    let namespace = element.namespace_uri();
    element.name() == "script"
        && (namespace == Namespace::Html.uri() || namespace == Namespace::Svg.uri())
}

/// Returns the parser context that one node gives, or the context of the
/// element that owns it.
///
/// The contents fragment of a template has no name of its own, and the standard
/// parses its markup with the template element as the context.
pub(crate) fn context_of(document: &Document, node: NodeId) -> Option<String> {
    element_context(document, node).or_else(|| {
        if !is_template_contents(document, node) {
            return None;
        }
        element_context(document, document.node(node)?.parent()?)
    })
}

/// Returns the parser context that one node gives.
pub(crate) fn element_context(document: &Document, node: NodeId) -> Option<String> {
    let element = document.node(node)?.data().as_element()?;
    let namespace = element.namespace_uri();
    if namespace == Namespace::Html.uri() {
        Some(element.name().to_owned())
    } else if namespace == Namespace::Svg.uri() {
        Some(format!("svg {}", element.name()))
    } else if namespace == Namespace::MathMl.uri() {
        if element.name() == "annotation-xml"
            && document.attribute(node, "encoding").is_some_and(|value| {
                value.eq_ignore_ascii_case("text/html")
                    || value.eq_ignore_ascii_case("application/xhtml+xml")
            })
        {
            Some("math annotation-xml text/html".to_owned())
        } else {
            Some(format!("math {}", element.name()))
        }
    } else {
        Some("div".to_owned())
    }
}

/// Returns the template contents fragment of a template element.
pub(crate) fn template_contents(document: &Document, node: NodeId) -> Option<NodeId> {
    let element = document.node(node)?.data().as_element()?;
    if element.namespace() != Namespace::Html || element.name() != "template" {
        return None;
    }
    document
        .node(node)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            document
                .node(*child)
                .is_some_and(|child| matches!(child.data(), NodeData::TemplateContents))
        })
}

/// Reports whether `node` is the contents fragment of a template element.
///
/// A document fragment and a shadow root use the same node kind, so the test is
/// the parent: only a template's contents sit under its own template element.
pub(crate) fn is_template_contents(document: &Document, node: NodeId) -> bool {
    let Some(node) = document.node(node) else {
        return false;
    };
    if !matches!(node.data(), NodeData::TemplateContents) {
        return false;
    }
    node.parent().is_some_and(|parent| {
        document.node(parent).is_some_and(|parent| {
            parent.data().as_element().is_some_and(|element| {
                element.namespace() == Namespace::Html && element.name() == "template"
            })
        })
    })
}

/// Replaces the children of an `html` element with the head and the body of a
/// parsed document. `setHTML` and `setHTMLUnsafe` use this.
pub(crate) fn set_html(
    document: &mut Document,
    node: NodeId,
    html: &str,
    filter: &FragmentSanitizer,
) -> Result<Vec<NodeId>, DomError> {
    let safe = filter.safe;
    // The same rule as the partial-update methods: a safe call on a script
    // element leaves it alone.
    if safe && is_script_element(document, node) {
        return Ok(Vec::new());
    }
    let is_html = document
        .node(node)
        .and_then(|item| item.data().as_element())
        .is_some_and(is_html_root);
    if !is_html {
        let target = template_contents(document, node).unwrap_or(node);
        let context = context_of(document, node)
            .or_else(|| context_of(document, target))
            .unwrap_or_else(|| "div".to_owned());
        let holder = parse_into_fragment(document, &context, html, filter)?;
        let inserted: Vec<NodeId> = document
            .node(holder)
            .map(|item| item.children().to_vec())
            .unwrap_or_default();
        let existing: Vec<NodeId> = document
            .node(target)
            .map(|item| item.children().to_vec())
            .unwrap_or_default();
        for child in existing {
            document.remove_child(target, child)?;
        }
        insert_before(document, target, holder, None)?;
        return Ok(inserted);
    }
    let parsed = zip_dom::parse_document(html);
    let holder = create_fragment(document);
    let root = parsed.root();
    let children: Vec<NodeId> = parsed
        .node(root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let mut copied = 0;
    for child in children {
        // The parsed document holds an `html` element of its own, and its two
        // children are what the receiver keeps.
        let nested = parsed
            .node(child)
            .is_some_and(|child| child.data().as_element().is_some_and(is_html_root));
        if nested {
            let inner: Vec<NodeId> = parsed
                .node(child)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            for grandchild in inner {
                import_node(&parsed, grandchild, document, holder, &mut copied)?;
            }
        } else {
            import_node(&parsed, child, document, holder, &mut copied)?;
        }
    }
    filter_fragment(document, holder, filter);
    let inserted: Vec<NodeId> = document
        .node(holder)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let existing: Vec<NodeId> = document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in existing {
        document.remove_child(node, child)?;
    }
    insert_before(document, node, holder, None)?;
    Ok(inserted)
}

/// Returns the sibling after `node`.
pub(crate) fn next_sibling(document: &Document, node: NodeId) -> Option<NodeId> {
    let parent = document.node(node)?.parent()?;
    let children = document.node(parent)?.children();
    let index = children.iter().position(|child| *child == node)?;
    children.get(index + 1).copied()
}
