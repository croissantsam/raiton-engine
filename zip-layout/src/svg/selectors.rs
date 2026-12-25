//! Selector matching inside one `<use>` shadow tree.

use zip_dom::{Document, NodeId};
use zip_style::matches;

/// Reports whether a selector matches a node, respecting a `<use>` shadow tree.
///
/// No combinator may cross from the shadow tree out to the document, so every
/// part of a selector chain must match an element inside the shadow tree.
pub(super) fn matches_shadow(
    document: &Document,
    node: NodeId,
    selector: &str,
    shadow_root: Option<NodeId>,
) -> Option<bool> {
    let simple = selector.trim();
    if simple.is_empty() {
        return Some(false);
    }
    let Some(root) = shadow_root else {
        return matches(document, node, simple).ok();
    };
    if simple.contains(":nth-child(") || simple.contains(":nth-last-child(") {
        return Some(false);
    }
    let (compounds, combinators) = split_selector(simple);
    if compounds.is_empty() {
        return Some(false);
    }
    Some(match_chain(
        document,
        node,
        root,
        &compounds,
        &combinators,
        compounds.len() - 1,
    ))
}

/// Splits a selector into compound selectors and the combinators between them.
fn split_selector(selector: &str) -> (Vec<String>, Vec<char>) {
    let chars: Vec<char> = selector.chars().collect();
    let mut compounds = Vec::new();
    let mut combinators = Vec::new();
    let mut index = 0;
    while index < chars.len() {
        while index < chars.len() && chars[index].is_whitespace() {
            index += 1;
        }
        if index >= chars.len() {
            break;
        }
        let start = index;
        let mut depth = 0_i32;
        let mut quote: Option<char> = None;
        while index < chars.len() {
            let character = chars[index];
            if let Some(active) = quote {
                if character == active && chars.get(index.wrapping_sub(1)) != Some(&'\\') {
                    quote = None;
                }
                index += 1;
                continue;
            }
            match character {
                '\'' | '"' => {
                    quote = Some(character);
                    index += 1;
                }
                '(' | '[' => {
                    depth += 1;
                    index += 1;
                }
                ')' | ']' => {
                    depth -= 1;
                    index += 1;
                }
                _ if depth == 0
                    && (character.is_whitespace() || matches!(character, '>' | '+' | '~')) =>
                {
                    break;
                }
                _ => index += 1,
            }
        }
        let compound: String = chars[start..index].iter().collect();
        if compound.is_empty() {
            break;
        }
        compounds.push(compound);
        while index < chars.len() && chars[index].is_whitespace() {
            index += 1;
        }
        if index >= chars.len() {
            break;
        }
        if matches!(chars[index], '>' | '+' | '~') {
            combinators.push(chars[index]);
            index += 1;
        } else {
            combinators.push(' ');
        }
    }
    while combinators.len() + 1 > compounds.len() && !combinators.is_empty() {
        combinators.pop();
    }
    (compounds, combinators)
}

/// Matches one selector chain from right to left inside one shadow tree.
fn match_chain(
    document: &Document,
    node: NodeId,
    root: NodeId,
    compounds: &[String],
    combinators: &[char],
    index: usize,
) -> bool {
    if !matches(document, node, &compounds[index]).unwrap_or(false) {
        return false;
    }
    if index == 0 {
        return true;
    }
    let combinator = combinators.get(index - 1).copied().unwrap_or(' ');
    match combinator {
        ' ' => {
            let mut current = document.node(node).and_then(|node| node.parent());
            while let Some(ancestor) = current {
                if ancestor == root {
                    return match_chain(
                        document,
                        ancestor,
                        root,
                        compounds,
                        combinators,
                        index - 1,
                    );
                }
                if match_chain(document, ancestor, root, compounds, combinators, index - 1) {
                    return true;
                }
                current = document.node(ancestor).and_then(|node| node.parent());
            }
            false
        }
        '>' => {
            if node == root {
                return false;
            }
            let Some(parent) = document.node(node).and_then(|node| node.parent()) else {
                return false;
            };
            let mut inside = parent == root;
            let mut current = document.node(parent).and_then(|node| node.parent());
            while !inside && let Some(ancestor) = current {
                if ancestor == root {
                    inside = true;
                }
                current = document.node(ancestor).and_then(|node| node.parent());
            }
            inside && match_chain(document, parent, root, compounds, combinators, index - 1)
        }
        '+' => {
            if node == root {
                return false;
            }
            let Some(previous) = previous_element_sibling(document, node) else {
                return false;
            };
            match_chain(document, previous, root, compounds, combinators, index - 1)
        }
        '~' => {
            if node == root {
                return false;
            }
            let mut current = previous_element_sibling(document, node);
            while let Some(sibling) = current {
                if match_chain(document, sibling, root, compounds, combinators, index - 1) {
                    return true;
                }
                current = previous_element_sibling(document, sibling);
            }
            false
        }
        _ => false,
    }
}

/// Returns the element sibling immediately before one node.
fn previous_element_sibling(document: &Document, node: NodeId) -> Option<NodeId> {
    let parent = document.node(node)?.parent()?;
    let siblings = document.node(parent)?.children();
    let position = siblings.iter().position(|child| *child == node)?;
    siblings[..position].iter().rev().copied().find(|child| {
        document
            .node(*child)
            .is_some_and(|current| current.data().as_element().is_some())
    })
}
