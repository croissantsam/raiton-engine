//! List item counters and the automatic backward value of reversed counters.

use super::counters::{last_amount, mentions, reset_specs, sum_amounts};
use super::{has_content, slot, tag_name};
use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use zip_dom::{Document, NodeId};

/// Reports whether an element is a list item.
pub(super) fn is_list_item(style: Option<&ComputedStyle<'_>>, tag: &str) -> bool {
    if let Some(style) = style {
        let display = style.get(PropertyId::Display).trim();
        if display.eq_ignore_ascii_case("list-item") {
            return true;
        }
        if !(display.is_empty() || display.eq_ignore_ascii_case("block")) {
            return false;
        }
    }
    tag.eq_ignore_ascii_case("li")
}

/// Reports whether a tag is a list container.
pub(super) fn is_list_container(tag: &str) -> bool {
    ["ol", "ul", "menu", "dir"]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(tag))
}

/// Reads the integer `value` attribute of an `li` element.
pub(super) fn value_attribute(document: &Document, node: NodeId, tag: &str) -> Option<i32> {
    if !tag.eq_ignore_ascii_case("li") {
        return None;
    }
    integer_attribute(document, node, "value")
}

/// Reads an integer attribute such as `start` on an `ol` element.
pub(super) fn integer_attribute(document: &Document, node: NodeId, name: &str) -> Option<i32> {
    let text = super::element_attribute(document, node, name)?.trim();
    let parsed = text.parse::<i64>().ok()?;
    Some(parsed.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32)
}

/// State that collects the increments of one reversed counter.
struct Scan {
    num: i64,
    last: i64,
    done: bool,
}

impl Scan {
    /// Applies one element's increment and set to the reversed counter count.
    fn event(&mut self, increment: Option<i32>, set: Option<i32>) {
        if self.done {
            return;
        }
        let negated = -i64::from(increment.unwrap_or(0));
        if negated != 0 {
            self.last = negated;
        }
        if let Some(value) = set {
            self.num = self.num.saturating_add(i64::from(value));
            self.done = true;
            return;
        }
        self.num = self.num.saturating_add(negated);
    }
}

/// Returns the increment and set values of one element or pseudo-element.
fn changes(
    increment_value: &str,
    set_value: &str,
    name: &str,
    list_item: bool,
    value_attribute: Option<i32>,
    reversed: bool,
) -> (Option<i32>, Option<i32>) {
    let mut increment = sum_amounts(increment_value, name);
    if name == "list-item" && list_item && !mentions(increment_value, "list-item") {
        let amount = if reversed { -1 } else { 1 };
        increment = Some(increment.unwrap_or(0).saturating_add(amount));
    }
    let mut set = last_amount(set_value, name, 0);
    if name == "list-item" && value_attribute.is_some() && !mentions(set_value, "list-item") {
        set = value_attribute;
    }
    (increment, set)
}

/// Reports whether a style resets the named counter.
fn resets(style: &ComputedStyle<'_>, name: &str) -> bool {
    reset_specs(style.get(PropertyId::CounterReset))
        .iter()
        .any(|spec| spec.name == name)
}

/// One traversal that counts the increments of a single counter in its scope.
struct Traversal<'d, 's> {
    document: &'d Document,
    styles: &'s [ComputedStyle<'s>],
    before: &'s [Option<Box<ComputedStyle<'s>>>],
    after: &'s [Option<Box<ComputedStyle<'s>>>],
    origin: NodeId,
    name: &'s str,
    container_origin: bool,
}

impl Traversal<'_, '_> {
    /// Reports whether a node instantiates the named counter.
    fn node_resets(&self, node: NodeId) -> bool {
        let style = slot(node).and_then(|index| self.styles.get(index));
        if style.is_some_and(|style| resets(style, self.name)) {
            return true;
        }
        self.name == "list-item"
            && tag_name(self.document, node).is_some_and(|tag| is_list_container(&tag))
    }

    /// Adds one pseudo-element's increment and set to the scan.
    fn scan_pseudo(&self, pseudo: Option<&ComputedStyle<'_>>, scan: &mut Scan) {
        let Some(pseudo) = pseudo else {
            return;
        };
        if !has_content(pseudo)
            || pseudo
                .get(PropertyId::Display)
                .trim()
                .eq_ignore_ascii_case("none")
            || resets(pseudo, self.name)
        {
            return;
        }
        let list_item = is_list_item(Some(pseudo), "");
        let (increment, set) = changes(
            pseudo.get(PropertyId::CounterIncrement),
            pseudo.get(PropertyId::CounterSet),
            self.name,
            list_item,
            None,
            true,
        );
        scan.event(increment, set);
    }

    /// Walks one subtree and counts increments of the counter in the scope.
    fn visit(&self, node: NodeId, scan: &mut Scan) {
        let Some(current) = self.document.node(node) else {
            return;
        };
        if current.as_element().is_none() {
            return;
        }
        let index = slot(node);
        let style = index.and_then(|index| self.styles.get(index));
        if style.is_some_and(|style| {
            style
                .get(PropertyId::Display)
                .trim()
                .eq_ignore_ascii_case("none")
        }) {
            return;
        }
        let tag = tag_name(self.document, node).unwrap_or_default();
        if node != self.origin
            && (style.is_some_and(|style| resets(style, self.name))
                || (self.name == "list-item" && is_list_container(&tag)))
        {
            return;
        }
        let list_item = is_list_item(style, &tag);
        let increment_value = style.map_or("", |style| style.get(PropertyId::CounterIncrement));
        let set_value = style.map_or("", |style| style.get(PropertyId::CounterSet));
        let value = value_attribute(self.document, node, &tag);
        let (increment, set) = changes(
            increment_value,
            set_value,
            self.name,
            list_item,
            value,
            true,
        );
        scan.event(increment, set);
        if scan.done {
            return;
        }
        self.scan_pseudo(
            index
                .and_then(|index| self.before.get(index))
                .and_then(|pseudo| pseudo.as_deref()),
            scan,
        );
        if scan.done {
            return;
        }
        for child in current.children() {
            let resets_child = *child != self.origin && self.node_resets(*child);
            self.visit(*child, scan);
            if scan.done || (resets_child && !self.container_origin) {
                break;
            }
        }
        self.scan_pseudo(
            index
                .and_then(|index| self.after.get(index))
                .and_then(|pseudo| pseudo.as_deref()),
            scan,
        );
    }
}

/// Computes the automatic initial value of one reversed counter.
///
/// The scope of the reset on `origin` holds the origin subtree, its following
/// siblings and their subtrees. Nested resets of the same counter shadow it
/// and are skipped; after such a nested reset in a non-list scope, the
/// remaining siblings are in the nested counter's scope.
pub(super) fn reversed_start(
    document: &Document,
    styles: &[ComputedStyle<'_>],
    before: &[Option<Box<ComputedStyle<'_>>>],
    after: &[Option<Box<ComputedStyle<'_>>>],
    origin: NodeId,
    name: &str,
) -> i32 {
    let container = name == "list-item"
        && tag_name(document, origin).is_some_and(|tag| is_list_container(&tag));
    let traversal = Traversal {
        document,
        styles,
        before,
        after,
        origin,
        name,
        container_origin: container,
    };
    let mut scan = Scan {
        num: 0,
        last: 0,
        done: false,
    };
    traversal.visit(origin, &mut scan);
    if !scan.done
        && !container
        && let Some(parent) = document.node(origin).and_then(|node| node.parent())
        && let Some(parent) = document.node(parent)
    {
        let mut seen = false;
        for sibling in parent.children() {
            if *sibling == origin {
                seen = true;
                continue;
            }
            if seen && !scan.done {
                traversal.visit(*sibling, &mut scan);
            }
        }
    }
    let total = scan.num.saturating_add(scan.last);
    total.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
}
