use super::structure::{has_same_type_after, nth_index, nth_last_index, reverse_type_index};
use super::validity::{
    is_checked, is_disabled, is_form_control, is_invalid, is_optional, is_required,
};
use super::{ElementFacts, XML_NAMESPACE, match_from};
use crate::selector::Selector;
use crate::selector::simple::PseudoClass;

impl PseudoClass {
    /// Returns true when this pseudo-class matches `node`.
    ///
    /// The arguments of `:is()` and friends are full selectors, so `:is(.a .b)`
    /// matches an element whose ancestor carries the class.
    pub(crate) fn matches_node<F: ElementFacts>(
        &self,
        facts: &F,
        node: F::Node,
        scope: Option<F::Node>,
        anchor: Option<F::Node>,
    ) -> bool {
        match self {
            Self::Is(list) | Self::Where(list) => list.matches_with_scope(facts, node, scope),
            Self::Not(list) => !list.matches_with_scope(facts, node, scope),
            Self::Scope => match scope {
                Some(scope) => node == scope,
                None => facts.local_name(node).is_some() && facts.parent(node).is_none(),
            },
            Self::HasAnchor => anchor == Some(node),
            Self::Invalid => is_invalid(facts, node),
            Self::Required => is_required(facts, node),
            Self::Optional => is_optional(facts, node),
            Self::FirstChild => facts.element_index(node) == Some(1),
            Self::LastChild => {
                facts.local_name(node).is_some() && facts.next_sibling(node).is_none()
            }
            Self::NthChild(an_plus_b, of) => nth_index(facts, node, of.as_ref(), scope)
                .is_some_and(|index| an_plus_b.matches(index)),
            Self::NthOfType(an_plus_b) => facts
                .same_type_index(node)
                .is_some_and(|index| an_plus_b.matches(index)),
            Self::NthLastChild(an_plus_b, of) => nth_last_index(facts, node, of.as_ref(), scope)
                .is_some_and(|index| an_plus_b.matches(index)),
            Self::NthLastOfType(an_plus_b) => {
                reverse_type_index(facts, node).is_some_and(|index| an_plus_b.matches(index))
            }
            Self::FirstOfType => facts.same_type_index(node) == Some(1),
            Self::LastOfType => {
                facts.local_name(node).is_some() && !has_same_type_after(facts, node)
            }
            Self::OnlyChild => {
                facts.element_index(node) == Some(1) && facts.next_sibling(node).is_none()
            }
            Self::OnlyOfType => {
                facts.same_type_index(node) == Some(1) && !has_same_type_after(facts, node)
            }
            Self::Enabled => is_form_control(facts, node) && !is_disabled(facts, node),
            Self::Disabled => is_disabled(facts, node),
            Self::Checked => is_checked(facts, node),
            Self::Empty => facts.is_empty(node),
            Self::Root => facts.is_document_element(node),
            Self::Host => facts.is_shadow_host(node),
            Self::Link(_) => {
                facts.local_name(node).is_some_and(|name| {
                    name.eq_ignore_ascii_case("a") || name.eq_ignore_ascii_case("area")
                }) && facts.attribute(node, "href").is_some()
            }
            // Zip keeps no browsing history, so `:visited` cannot match here.
            Self::Visited => false,
            Self::Target => facts.is_target(node),
            Self::Dir(direction) => match direction.as_str() {
                "ltr" => !facts.is_rtl(node),
                "rtl" => facts.is_rtl(node),
                _ => false,
            },
            Self::Lang(languages) => language_of(facts, node).is_some_and(|value| {
                languages
                    .iter()
                    .any(|language| language_matches(value, language))
            }),
            Self::PseudoElement(_) | Self::PseudoElementNamed { .. } => false,
            Self::Has(has) => has
                .selectors()
                .iter()
                .any(|selector| matches_in_subtree(facts, node, selector, scope, Some(node))),
            Self::Named { .. } => false,
        }
    }
}

/// Returns the language of an element, from its nearest `lang` ancestor.
///
/// The `lang` attribute and its `xml:lang` form both count, and the nearest one
/// wins, as Selectors Level 4 says.
fn language_of<F: ElementFacts>(facts: &F, node: F::Node) -> Option<&str> {
    let mut current = Some(node);
    while let Some(element) = current {
        if let Some(value) = facts
            .attribute(element, "lang")
            .or_else(|| facts.attribute_in(element, Some(XML_NAMESPACE), "lang"))
        {
            return Some(value);
        }
        current = facts.parent(element);
    }
    None
}

/// Returns true when a `lang` value fits one argument of `:lang()`.
///
/// The value matches when it is the language, or when it starts with it and a
/// dash, so `:lang(en)` matches `en-US`. Extended language range filtering
/// rejects a next subtag longer than eight characters, so `:lang(fr)` does not
/// match `fr-ninechars`.
fn language_matches(value: &str, language: &str) -> bool {
    value.eq_ignore_ascii_case(language)
        || (value.len() > language.len()
            && value.as_bytes()[..language.len()].eq_ignore_ascii_case(language.as_bytes())
            && value.as_bytes()[language.len()] == b'-'
            && {
                let next = &value[language.len() + 1..];
                let length = next.find('-').unwrap_or(next.len());
                length <= 8
            })
}

/// Returns true when an anchored selector of `:has()` matches beside `subject`.
///
/// A descendant of the subject and a following sibling can start the match, so
/// `:has(> a)`, `:has(a)` and `:has(+ a)` all resolve. The anchored `:scope`
/// compound decides the relationship when the matcher walks back.
fn matches_in_subtree<F: ElementFacts>(
    facts: &F,
    subject: F::Node,
    selector: &Selector,
    scope: Option<F::Node>,
    anchor: Option<F::Node>,
) -> bool {
    let mut sibling = facts.next_sibling(subject);
    while let Some(current) = sibling {
        if matches_at(facts, current, selector, scope, anchor) {
            return true;
        }
        sibling = facts.next_sibling(current);
    }
    let mut child = facts.first_child(subject);
    while let Some(current) = child {
        if matches_at(facts, current, selector, scope, anchor) {
            return true;
        }
        child = facts.next_sibling(current);
    }
    false
}

/// Returns true when `node` or one of its descendants matches `selector`.
fn matches_at<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    selector: &Selector,
    scope: Option<F::Node>,
    anchor: Option<F::Node>,
) -> bool {
    let compounds = selector.compounds();
    let Some(last) = compounds.len().checked_sub(1) else {
        return false;
    };
    if match_from(
        facts,
        node,
        compounds,
        selector.combinators(),
        last,
        scope,
        anchor,
        false,
    ) {
        return true;
    }
    let mut child = facts.first_child(node);
    while let Some(current) = child {
        if matches_at(facts, current, selector, scope, anchor) {
            return true;
        }
        child = facts.next_sibling(current);
    }
    false
}
