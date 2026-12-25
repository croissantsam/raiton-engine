//! Computing a style for every node of a document.

use crate::cascade;
use crate::computed::ComputedStyle;
use crate::content;
use crate::property::PropertyId;
use crate::selector::DomFacts;
use crate::stylesheet::{PositionTryRule, StyleSheet};
use crate::variables::{self, CustomMap};
use zip_css::PseudoElement;
use zip_dom::{Document, NodeId};

/// Computed styles of one document, indexed by node.
///
/// The values borrow the stylesheet text when they can, so a `ComputedStyles`
/// lives no longer than the sheets it was computed from. Non-element nodes
/// keep the initial style: they are stored only so lookup stays a slot access.
#[derive(Clone, Debug)]
pub struct ComputedStyles<'a> {
    values: Vec<ComputedStyle<'a>>,
    first_letter: Vec<Option<Box<ComputedStyle<'a>>>>,
    before: Vec<Option<Box<ComputedStyle<'a>>>>,
    after: Vec<Option<Box<ComputedStyle<'a>>>>,
    before_text: Vec<Option<String>>,
    marker_text: Vec<Option<String>>,
    after_text: Vec<Option<String>>,
    position_tries: Vec<PositionTryRule<'a>>,
    elements: usize,
    ignored: usize,
}

impl<'a> ComputedStyles<'a> {
    /// Computes the style of every node in `document`.
    ///
    /// Sheets are in document order: a later sheet wins a tie against an
    /// earlier one, as a later `<style>` element does. The `style` attribute of
    /// an element is applied after every sheet. The tree is walked once from
    /// the root, so a parent is always computed before its children and
    /// inheritance needs no second pass.
    ///
    /// The values borrow the sheet text and the document text, so both must
    /// live as long as the result.
    pub fn compute(document: &'a Document, sheets: &[&StyleSheet<'a>]) -> Self {
        let mut values = vec![ComputedStyle::initial(); document.node_count()];
        let mut first_letter = vec![None; document.node_count()];
        let mut before = vec![None; document.node_count()];
        let mut after = vec![None; document.node_count()];
        let facts = DomFacts::new(document);
        let mut declarations = Vec::new();
        let mut candidates = Vec::new();
        let mut elements = 0;
        let mut ignored = 0;

        // One slot holds the empty custom map; every other slot holds the map
        // of an element that declares custom properties. Nodes share the slot
        // of their nearest ancestor with a map.
        let mut custom_maps: Vec<CustomMap<'a>> = vec![Vec::new()];
        let mut node_custom: Vec<usize> = vec![0; document.node_count()];

        let mut stack = vec![document.root()];
        while let Some(node) = stack.pop() {
            let parent = document.node(node).and_then(|current| current.parent());
            let parent_slot = parent.and_then(slot);
            let mut style = parent_slot
                .and_then(|index| values.get(index).cloned())
                .unwrap_or_else(ComputedStyle::initial);
            // The parent style is kept for the `inherit` keyword: a
            // non-inherited property reset below still takes the parent value
            // when the declaration asks for it.
            let inherited = style.clone();
            for property in PropertyId::ALL {
                if !property.is_inherited() {
                    style.set_borrowed(property, property.initial());
                }
            }

            let parent_custom = parent_slot
                .and_then(|index| node_custom.get(index).copied())
                .unwrap_or(0);
            let mut custom_index = parent_custom;
            let is_element = document
                .node(node)
                .is_some_and(|current| current.as_element().is_some());
            if is_element {
                cascade::collect(&facts, node, sheets, &mut declarations);
                let inline = inline_declarations(document, node);
                cascade::collect_inline(&inline, &mut declarations);
                let new_map = custom_maps
                    .get(parent_custom)
                    .and_then(|map| variables::apply(&mut declarations, map));
                if let Some(map) = new_map {
                    custom_maps.push(map);
                    custom_index = custom_maps.len() - 1;
                }
                // The user agent defaults sit before the cascade, so an
                // author rule wins instead of looking like the initial value.
                user_agent::apply(document, node, &mut style);
                // The HTML `dir` attribute is a presentational hint for the
                // `direction` property. Set it before the cascade so a declared
                // `direction` wins and descendants inherit the attribute.
                if let Some(dir) = document
                    .node(node)
                    .and_then(|current| current.data().as_element())
                    .and_then(|element| {
                        element
                            .attributes()
                            .iter()
                            .find(|attribute| attribute.name().eq_ignore_ascii_case("dir"))
                    })
                    .map(|attribute| attribute.value())
                {
                    if dir.eq_ignore_ascii_case("rtl") {
                        style.set_borrowed(PropertyId::Direction, "rtl");
                    } else if dir.eq_ignore_ascii_case("ltr") {
                        style.set_borrowed(PropertyId::Direction, "ltr");
                    } else if dir.eq_ignore_ascii_case("auto") {
                        style.set_borrowed(
                            PropertyId::Direction,
                            auto_direction(document, node).unwrap_or("ltr"),
                        );
                    }
                }
                if document.element_namespace_uri(node) == Some(MATHML_NAMESPACE) {
                    mathml_hints(document, node, &mut style);
                }
                let custom = custom_maps.get(custom_index).unwrap_or(&custom_maps[0]);
                candidates.clear();
                let inherited_writing = style.get(PropertyId::WritingMode).trim().to_owned();
                let inherited_direction = style.get(PropertyId::Direction).trim().to_owned();
                let parent_display = inherited.get(PropertyId::Display).trim();
                let parent_flex_or_grid = [
                    "flex",
                    "inline-flex",
                    "grid",
                    "inline-grid",
                    "grid-lanes",
                    "inline-grid-lanes",
                ]
                .iter()
                .any(|name| parent_display.eq_ignore_ascii_case(name));
                ignored += cascade::expand(
                    &declarations,
                    custom,
                    &facts,
                    node,
                    cascade::ExpandContext {
                        writing: &inherited_writing,
                        direction: &inherited_direction,
                        parent_flex_or_grid,
                    },
                    &mut candidates,
                );
                cascade::apply(&mut candidates, &mut style, &inherited);
                crate::animation::apply(&mut style, sheets);
                propagate_decoration(document, node, &mut style, &inherited);
                resolve_light_dark(&mut style);
                resolve_current_color(&mut style, &inherited);
                if document.element_namespace_uri(node) == Some(MATHML_NAMESPACE) {
                    mathml_post_hints(document, node, &mut style);
                }
                for pseudo_kind in [
                    PseudoElement::Before,
                    PseudoElement::After,
                    PseudoElement::FirstLetter,
                ] {
                    // The UA stylesheet gives `q` quote marks through its
                    // `::before` and `::after` pseudos; synthesize them so the
                    // generated quote text reaches layout even without an
                    // author rule.
                    let default_quote =
                        matches!(pseudo_kind, PseudoElement::Before | PseudoElement::After)
                            && document
                                .node(node)
                                .and_then(|current| current.data().as_element())
                                .is_some_and(|element| element.name().eq_ignore_ascii_case("q"));
                    cascade::collect_pseudo(&facts, node, sheets, pseudo_kind, &mut declarations);
                    if declarations.is_empty() && !default_quote {
                        continue;
                    }
                    let mut pseudo = style.clone();
                    for property in PropertyId::ALL {
                        if !property.is_inherited() {
                            pseudo.set_borrowed(property, property.initial());
                        }
                    }
                    candidates.clear();
                    let pseudo_writing = pseudo.get(PropertyId::WritingMode).trim().to_owned();
                    let pseudo_direction = pseudo.get(PropertyId::Direction).trim().to_owned();
                    let owner_display = style.get(PropertyId::Display).trim();
                    let owner_flex_or_grid = [
                        "flex",
                        "inline-flex",
                        "grid",
                        "inline-grid",
                        "grid-lanes",
                        "inline-grid-lanes",
                    ]
                    .iter()
                    .any(|name| owner_display.eq_ignore_ascii_case(name));
                    ignored += cascade::expand(
                        &declarations,
                        custom,
                        &facts,
                        node,
                        cascade::ExpandContext {
                            writing: &pseudo_writing,
                            direction: &pseudo_direction,
                            parent_flex_or_grid: owner_flex_or_grid,
                        },
                        &mut candidates,
                    );
                    cascade::apply(&mut candidates, &mut pseudo, &style);
                    propagate_decoration(document, node, &mut pseudo, &style);
                    resolve_light_dark(&mut pseudo);
                    resolve_current_color(&mut pseudo, &style);
                    let display = pseudo.get(PropertyId::Display).trim().to_ascii_lowercase();
                    if matches!(
                        display.as_str(),
                        "none" | "table-column" | "table-column-group"
                    ) {
                        continue;
                    }
                    let Some(index) = slot(node) else {
                        continue;
                    };
                    let target = match pseudo_kind {
                        PseudoElement::Before => &mut before,
                        PseudoElement::After => &mut after,
                        _ => &mut first_letter,
                    };
                    if let Some(entry) = target.get_mut(index) {
                        *entry = Some(Box::new(pseudo));
                    }
                }
                elements += 1;
            }
            if let Some(entry) = slot(node).and_then(|index| values.get_mut(index)) {
                *entry = style;
            }
            if let Some(entry) = slot(node).and_then(|index| node_custom.get_mut(index)) {
                *entry = custom_index;
            }
            let Some(current) = document.node(node) else {
                continue;
            };
            for child in current.children().iter().rev() {
                stack.push(*child);
            }
        }

        let resolved = content::resolve(document, &values, &before, &after);
        let (before_text, after_text, marker_text) =
            (resolved.before, resolved.after, resolved.marker);
        let position_tries = sheets
            .iter()
            .flat_map(|sheet| sheet.position_tries().iter().cloned())
            .collect();
        Self {
            values,
            first_letter,
            before,
            after,
            before_text,
            marker_text,
            after_text,
            position_tries,
            elements,
            ignored,
        }
    }

    /// Returns the computed style of one node.
    ///
    /// `None` means the node is not in this document.
    pub fn get(&self, node: NodeId) -> Option<&ComputedStyle<'a>> {
        self.values.get(slot(node)?)
    }

    /// Returns the computed style of the `::first-letter` of one element.
    ///
    /// `None` means no rule named `::first-letter` on the element, or the node
    /// is not in this document.
    pub fn first_letter(&self, node: NodeId) -> Option<&ComputedStyle<'a>> {
        self.first_letter.get(slot(node)?)?.as_deref()
    }

    /// Returns the resolved text that the `::before` of one element generates.
    pub fn before_text(&self, node: NodeId) -> Option<&str> {
        self.before_text.get(slot(node)?)?.as_deref()
    }

    /// Returns the resolved text that the `::after` of one element generates.
    pub fn after_text(&self, node: NodeId) -> Option<&str> {
        self.after_text.get(slot(node)?)?.as_deref()
    }

    /// Returns the resolved list marker text of one list item.
    pub fn marker_text(&self, node: NodeId) -> Option<&str> {
        self.marker_text.get(slot(node)?)?.as_deref()
    }

    /// Returns a style of `node` with one `@position-try` rule applied.
    ///
    /// `name` is the dashed name of a `@position-try` rule, with or without
    /// its leading `--`. `None` means no such rule exists in the sheets of
    /// this document. Layout uses this to try a fallback style that changes
    /// only the properties named by the rule, such as the offsets or margins.
    pub fn position_try_style(&self, node: NodeId, name: &str) -> Option<ComputedStyle<'a>> {
        let rule = self
            .position_tries
            .iter()
            .rev()
            .find(|rule| rule.matches(name))?;
        let base = self.get(node)?;
        Some(crate::cascade::position_try(base, &rule.declarations))
    }

    /// Returns the computed style of the `::before` of one element.
    pub fn before(&self, node: NodeId) -> Option<&ComputedStyle<'a>> {
        self.before.get(slot(node)?)?.as_deref()
    }

    /// Returns the computed style of the `::after` of one element.
    pub fn after(&self, node: NodeId) -> Option<&ComputedStyle<'a>> {
        self.after.get(slot(node)?)?.as_deref()
    }

    /// Returns the number of nodes that hold a style.
    pub fn len(&self) -> usize {
        self.values.len()
    }

    /// Returns true when the document had no node.
    pub fn is_empty(&self) -> bool {
        self.values.is_empty()
    }

    /// Returns the number of element nodes that were cascaded.
    pub fn element_count(&self) -> usize {
        self.elements
    }

    /// Returns how often a matched declaration named an unsupported property.
    pub fn ignored_properties(&self) -> usize {
        self.ignored
    }
}

mod helpers;
mod mathml_hints;
mod mathml_metrics;
mod mathml_space;
mod user_agent;

use helpers::{
    auto_direction, inline_declarations, resolve_current_color, resolve_light_dark, slot,
};
use mathml_hints::{MATHML_NAMESPACE, mathml_hints};
use mathml_space::mathml_post_hints;

/// Propagates text decoration from the nearest decorating ancestor to a box.
///
/// `text-decoration-line`, `-color`, `-style` and `-thickness` are not
/// inherited properties. Instead, the decoration tuple of an ancestor with a
/// line propagates to in-flow inline descendants until an atomic inline box or
/// an out-of-flow box stops it. A descendant with its own line keeps its own
/// tuple, and still takes the ancestor's inset when its own inset is `auto`.
fn propagate_decoration<'a>(
    document: &Document,
    node: NodeId,
    style: &mut ComputedStyle<'a>,
    ancestor: &ComputedStyle<'a>,
) {
    let ancestor_line = ancestor.get(PropertyId::TextDecorationLine).trim();
    let decorated = !ancestor_line.is_empty() && !ancestor_line.eq_ignore_ascii_case("none");
    if atomic_decoration_box(document, node, style) {
        return;
    }
    let own_line = style.get(PropertyId::TextDecorationLine).trim();
    let own = !own_line.is_empty() && !own_line.eq_ignore_ascii_case("none");
    if !own {
        if !decorated {
            return;
        }
        for property in [
            PropertyId::TextDecorationLine,
            PropertyId::TextDecorationColor,
            PropertyId::TextDecorationStyle,
            PropertyId::TextDecorationThickness,
        ] {
            style.set(property, ancestor.value(property));
        }
        let inset = ancestor.get(PropertyId::TextDecorationInset).trim();
        if !inset.is_empty() && !inset.eq_ignore_ascii_case("auto") {
            style.set(
                PropertyId::TextDecorationInset,
                ancestor.value(PropertyId::TextDecorationInset),
            );
        }
        return;
    }
    if !decorated {
        return;
    }
    if !style
        .get(PropertyId::TextDecorationInset)
        .trim()
        .eq_ignore_ascii_case("auto")
    {
        return;
    }
    let inset = ancestor.get(PropertyId::TextDecorationInset).trim();
    if !inset.is_empty() && !inset.eq_ignore_ascii_case("auto") {
        style.set(
            PropertyId::TextDecorationInset,
            ancestor.value(PropertyId::TextDecorationInset),
        );
    }
}

/// Reports whether a box stops the propagation of its ancestor's decoration:
/// an atomic inline-level box, a replaced element, or an out-of-flow box.
fn atomic_decoration_box(document: &Document, node: NodeId, style: &ComputedStyle<'_>) -> bool {
    let display = style.get(PropertyId::Display).trim();
    if display.eq_ignore_ascii_case("contents") {
        return false;
    }
    if ["inline-block", "inline-table", "inline-flex", "inline-grid"]
        .iter()
        .any(|name| display.eq_ignore_ascii_case(name))
    {
        return true;
    }
    let position = style.get(PropertyId::Position).trim();
    if position.eq_ignore_ascii_case("absolute") || position.eq_ignore_ascii_case("fixed") {
        return true;
    }
    let float = style.get(PropertyId::Float).trim();
    if !float.is_empty() && !float.eq_ignore_ascii_case("none") {
        return true;
    }
    document
        .node(node)
        .and_then(|current| current.data().as_element())
        .is_some_and(|element| {
            [
                "img", "input", "svg", "video", "audio", "canvas", "iframe", "object", "embed",
                "select", "textarea", "button", "progress", "meter",
            ]
            .iter()
            .any(|tag| element.qualified_name().eq_ignore_ascii_case(tag))
        })
}
