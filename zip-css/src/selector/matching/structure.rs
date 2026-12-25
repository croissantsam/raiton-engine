use super::ElementFacts;
use crate::selector::SelectorList;

/// Returns the position of `node` among its element siblings, counted from the
/// last one.
///
/// `element_index` counts from the first one; the two agree for an element with
/// no parent, as a browser does for a detached element.
pub(super) fn nth_index<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    of: Option<&SelectorList>,
    scope: Option<F::Node>,
) -> Option<u32> {
    facts.local_name(node)?;
    let Some(list) = of else {
        return facts.element_index(node);
    };
    if !list.matches_with_scope(facts, node, scope) {
        return None;
    }
    let mut index = 1;
    let mut sibling = facts.previous_sibling(node);
    while let Some(current) = sibling {
        if list.matches_with_scope(facts, current, scope) {
            index += 1;
        }
        sibling = facts.previous_sibling(current);
    }
    Some(index)
}

pub(super) fn nth_last_index<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    of: Option<&SelectorList>,
    scope: Option<F::Node>,
) -> Option<u32> {
    facts.local_name(node)?;
    let Some(list) = of else {
        let mut index = 1;
        let mut sibling = facts.next_sibling(node);
        while let Some(current) = sibling {
            index += 1;
            sibling = facts.next_sibling(current);
        }
        return Some(index);
    };
    if !list.matches_with_scope(facts, node, scope) {
        return None;
    }
    let mut index = 1;
    let mut sibling = facts.next_sibling(node);
    while let Some(current) = sibling {
        if list.matches_with_scope(facts, current, scope) {
            index += 1;
        }
        sibling = facts.next_sibling(current);
    }
    Some(index)
}

/// Returns the position of `node` among the siblings of its type, counted from
/// the last one.
pub(super) fn reverse_type_index<F: ElementFacts>(facts: &F, node: F::Node) -> Option<u32> {
    let name = facts.local_name(node)?.to_owned();
    let mut index = 1;
    let mut sibling = facts.next_sibling(node);
    while let Some(current) = sibling {
        if facts
            .local_name(current)
            .is_some_and(|known| known.eq_ignore_ascii_case(&name))
        {
            index += 1;
        }
        sibling = facts.next_sibling(current);
    }
    Some(index)
}

/// Returns true when a later sibling carries the same type as `node`.
///
/// The suffix is kept because matching is ASCII case-insensitive on type names.
pub(super) fn has_same_type_after<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    let Some(name) = facts.local_name(node) else {
        return false;
    };
    let name = name.to_owned();
    let mut sibling = facts.next_sibling(node);
    while let Some(current) = sibling {
        if facts
            .local_name(current)
            .is_some_and(|known| known.eq_ignore_ascii_case(&name))
        {
            return true;
        }
        sibling = facts.next_sibling(current);
    }
    false
}
