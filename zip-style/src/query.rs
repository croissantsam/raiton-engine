//! `querySelector`, `querySelectorAll`, `matches` and `closest`.
//!
//! A selector matches against the whole document, as the DOM standard does: a
//! selector such as `table tbody tr` still matches a row inside a subtree whose
//! root is not a table. A query result is limited to the element descendants of
//! the start node, in tree order, and the start node itself is never returned.
//! A text node or a comment never matches, even for a selector such as
//! `:not(svg)` that has no element part.

use crate::selector::DomFacts;
use zip_css::{SelectorError, SelectorList, parse_selector_list};
use zip_dom::{Document, NodeId};

/// Returns the first element under `start` that matches `selector`.
///
/// The elements are tested in tree order, so the first match is the earliest
/// in document order. `None` means no element matched, including when `start`
/// has no descendants in `document`.
pub fn query_selector(
    document: &Document,
    start: NodeId,
    selector: &str,
) -> Result<Option<NodeId>, SelectorError> {
    query_selector_with_target(document, start, selector, None)
}

/// Returns the first element under `start` that matches `selector`, with a
/// decoded URL fragment for `:target`.
pub fn query_selector_with_target(
    document: &Document,
    start: NodeId,
    selector: &str,
    target: Option<&str>,
) -> Result<Option<NodeId>, SelectorError> {
    query_selector_with_shadow(document, start, selector, target, None)
}

/// Returns the first matching element, with the host of a queried shadow tree.
pub fn query_selector_with_shadow(
    document: &Document,
    start: NodeId,
    selector: &str,
    target: Option<&str>,
    shadow: Option<(NodeId, NodeId)>,
) -> Result<Option<NodeId>, SelectorError> {
    query_selector_with_shadow_and_owner(document, start, selector, target, shadow, None)
}

/// Returns the first matching element, with a shadow host and the owner
/// document of a detached start node.
pub fn query_selector_with_shadow_and_owner(
    document: &Document,
    start: NodeId,
    selector: &str,
    target: Option<&str>,
    shadow: Option<(NodeId, NodeId)>,
    owner: Option<NodeId>,
) -> Result<Option<NodeId>, SelectorError> {
    let selectors = parse_query_selector_list(selector)?;
    let facts = DomFacts::with_target_and_shadow_owner(
        document,
        target_node(document, start, target),
        start,
        shadow,
        owner,
    );
    let scope = scope_of(document, start);
    Ok(descendants(document, start)
        .filter(|node| is_element(document, *node))
        .find(|node| selectors.matches_with_scope(&facts, *node, scope)))
}

/// Returns every element under `start` that matches `selector`.
///
/// The result is in tree order and holds each node once, even when more than
/// one selector of a list matches it. The start node itself is not included.
pub fn query_selector_all(
    document: &Document,
    start: NodeId,
    selector: &str,
) -> Result<Vec<NodeId>, SelectorError> {
    query_selector_all_with_target(document, start, selector, None)
}

/// Returns every element under `start` that matches `selector`, with a decoded
/// URL fragment for `:target`.
pub fn query_selector_all_with_target(
    document: &Document,
    start: NodeId,
    selector: &str,
    target: Option<&str>,
) -> Result<Vec<NodeId>, SelectorError> {
    query_selector_all_with_target_and_owner(document, start, selector, target, None)
}

/// Returns every matching element, with the owner document of a detached
/// start node.
pub fn query_selector_all_with_target_and_owner(
    document: &Document,
    start: NodeId,
    selector: &str,
    target: Option<&str>,
    owner: Option<NodeId>,
) -> Result<Vec<NodeId>, SelectorError> {
    let selectors = parse_query_selector_list(selector)?;
    let facts = DomFacts::with_target_and_shadow_owner(
        document,
        target_node(document, start, target),
        start,
        None,
        owner,
    );
    let scope = scope_of(document, start);
    Ok(descendants(document, start)
        .filter(|node| is_element(document, *node))
        .filter(|node| selectors.matches_with_scope(&facts, *node, scope))
        .collect())
}

/// Returns `true` when `selector` matches `node`.
///
/// Matching reads the whole document, so a selector may name an ancestor.
pub fn matches(document: &Document, node: NodeId, selector: &str) -> Result<bool, SelectorError> {
    matches_with_target(document, node, selector, None)
}

/// Returns `true` when `selector` matches `node`, with a decoded URL fragment
/// for `:target`.
pub fn matches_with_target(
    document: &Document,
    node: NodeId,
    selector: &str,
    target: Option<&str>,
) -> Result<bool, SelectorError> {
    matches_with_target_and_owner(document, node, selector, target, None)
}

/// Returns `true` when `selector` matches `node`, with the owner document of a
/// detached node when the caller knows it.
pub fn matches_with_target_and_owner(
    document: &Document,
    node: NodeId,
    selector: &str,
    target: Option<&str>,
    owner: Option<NodeId>,
) -> Result<bool, SelectorError> {
    let selectors = parse_query_selector_list(selector)?;
    let facts = DomFacts::with_target_and_shadow_owner(
        document,
        target_node(document, node, target),
        node,
        None,
        owner,
    );
    Ok(selectors.matches_with_scope(&facts, node, Some(node)))
}

/// Returns `node` or its nearest ancestor that matches `selector`.
///
/// The walk starts at the node itself. `None` means no node in the ancestor
/// chain matched.
pub fn closest(
    document: &Document,
    node: NodeId,
    selector: &str,
) -> Result<Option<NodeId>, SelectorError> {
    closest_with_target(document, node, selector, None)
}

/// Returns `node` or its nearest ancestor that matches `selector`, with a
/// decoded URL fragment for `:target`.
pub fn closest_with_target(
    document: &Document,
    node: NodeId,
    selector: &str,
    target: Option<&str>,
) -> Result<Option<NodeId>, SelectorError> {
    closest_with_target_and_owner(document, node, selector, target, None)
}

/// Returns `node` or its nearest matching ancestor, with the owner document of
/// a detached node when the caller knows it.
pub fn closest_with_target_and_owner(
    document: &Document,
    node: NodeId,
    selector: &str,
    target: Option<&str>,
    owner: Option<NodeId>,
) -> Result<Option<NodeId>, SelectorError> {
    let selectors = parse_query_selector_list(selector)?;
    let facts = DomFacts::with_target_and_shadow_owner(
        document,
        target_node(document, node, target),
        node,
        None,
        owner,
    );
    let mut current = Some(node);
    while let Some(candidate) = current {
        if selectors.matches_with_scope(&facts, candidate, Some(node)) {
            return Ok(Some(candidate));
        }
        current = document.node(candidate).and_then(|node| node.parent());
    }
    Ok(None)
}

/// Finds the element that `:target` names in the tree of `node`.
///
/// In an HTML document the first `a` element with a `name` attribute that
/// matches the fragment wins, then the first element with that `id`. The query
/// runs in the tree that holds the receiver node, so a query in a created
/// document sees that document.
fn target_node(document: &Document, node: NodeId, target: Option<&str>) -> Option<NodeId> {
    let id = target?;
    if id.is_empty() {
        return None;
    }
    let mut root = node;
    while let Some(parent) = document.node(root).and_then(|current| current.parent()) {
        root = parent;
    }
    // Only a document tree has a URL fragment target; a detached subtree
    // cannot be the target of its document.
    if !document
        .node(root)
        .is_some_and(|current| current.data().is_document())
    {
        return None;
    }
    const XHTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";
    for candidate in descendants(document, root) {
        let Some(element) = document
            .node(candidate)
            .and_then(|item| item.data().as_element())
        else {
            continue;
        };
        if document.element_name(candidate) != Some("a")
            || element.namespace_uri() != XHTML_NAMESPACE
        {
            continue;
        }
        let matches_name = element.attributes().iter().any(|attribute| {
            attribute.namespace().is_none()
                && attribute.name().eq_ignore_ascii_case("name")
                && attribute.value() == id
        });
        if matches_name {
            return Some(candidate);
        }
    }
    document.find_by_id_of(root, id)
}

/// Parses a query selector list. A top-level nesting selector `&` stands for
/// `:scope`, as CSS Nesting defines for a selector query.
fn parse_query_selector_list(selector: &str) -> Result<SelectorList, SelectorError> {
    let mut rewritten = String::with_capacity(selector.len());
    let mut chars = selector.chars().peekable();
    let mut quote: Option<char> = None;
    let mut brackets = 0_i32;
    while let Some(ch) = chars.next() {
        if let Some(active) = quote {
            rewritten.push(ch);
            if ch == '\\' {
                if let Some(next) = chars.next() {
                    rewritten.push(next);
                }
            } else if ch == active {
                quote = None;
            }
            continue;
        }
        if ch == '/' && chars.peek() == Some(&'*') {
            rewritten.push(ch);
            rewritten.push(chars.next().unwrap_or('*'));
            while let Some(comment) = chars.next() {
                rewritten.push(comment);
                if comment == '*' && chars.peek() == Some(&'/') {
                    rewritten.push(chars.next().unwrap_or('/'));
                    break;
                }
            }
            continue;
        }
        if ch == '"' || ch == '\'' {
            quote = Some(ch);
            rewritten.push(ch);
            continue;
        }
        if ch == '[' {
            brackets += 1;
            rewritten.push(ch);
            continue;
        }
        if ch == ']' {
            brackets = std::cmp::max(0, brackets - 1);
            rewritten.push(ch);
            continue;
        }
        if ch == '&' && brackets == 0 {
            let next = chars.peek().copied();
            let invalid = next.is_some_and(|value| {
                value.is_ascii_alphanumeric()
                    || value == '_'
                    || value == '-'
                    || value == '*'
                    || value == '|'
                    || value == '\\'
            });
            if invalid {
                rewritten.push(ch);
            } else {
                rewritten.push_str(":scope");
            }
            continue;
        }
        rewritten.push(ch);
    }
    parse_selector_list(&rewritten)
}

/// Returns the element that `:scope` stands for in a query from `start`.
///
/// An element is its own scope. A query from the document scopes to the root
/// element. A fragment has no element scope, so `:scope` matches nothing.
fn scope_of(document: &Document, start: NodeId) -> Option<NodeId> {
    if is_element(document, start) {
        return Some(start);
    }
    if start != document.root() {
        return None;
    }
    document
        .node(start)?
        .children()
        .iter()
        .copied()
        .find(|child| is_element(document, *child))
}

/// Returns true when `node` is an element, the only node a query returns.
fn is_element(document: &Document, node: NodeId) -> bool {
    document.element_name(node).is_some()
}

/// Walks the descendants of `start` in tree order.
fn descendants(document: &Document, start: NodeId) -> Descendants<'_> {
    let mut stack = Vec::new();
    push_children(document, start, &mut stack);
    Descendants { document, stack }
}

/// Pushes the children of `node` in reverse, so the first child is on top.
///
/// The contents fragment of a template element is stored under it, but it is
/// not a child in the DOM tree, so a query does not walk into it.
fn push_children(document: &Document, node: NodeId, stack: &mut Vec<NodeId>) {
    let Some(current) = document.node(node) else {
        return;
    };
    for child in current.children().iter().rev() {
        if document
            .node(*child)
            .is_some_and(|child| child.data().is_template_contents())
        {
            continue;
        }
        stack.push(*child);
    }
}

/// Pre-order walk over one subtree.
struct Descendants<'a> {
    document: &'a Document,
    stack: Vec<NodeId>,
}

impl Iterator for Descendants<'_> {
    type Item = NodeId;

    fn next(&mut self) -> Option<NodeId> {
        let node = self.stack.pop()?;
        push_children(self.document, node, &mut self.stack);
        Some(node)
    }
}
