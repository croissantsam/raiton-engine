//! The document walk that resolves generated content and counters.

use super::counters::{Counters, ResetSpec, reset_specs};
use super::format::format_counter;
use super::lists::{
    integer_attribute, is_list_container, is_list_item, reversed_start, value_attribute,
};
use super::quotes::QuoteSet;
use super::scan::{
    attribute, read_call, read_string, read_whole_string, split_arguments, starts_with_ci,
};
use super::{
    element_attribute, element_quotes, has_none_content, pseudo_quotes, quote_close, quote_open,
    tag_name, word_at,
};
use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use zip_dom::{Document, NodeId};

/// The per-node state carried through the document walk.
struct Walk<'a> {
    document: &'a Document,
    styles: &'a [ComputedStyle<'a>],
    before: &'a [Option<Box<ComputedStyle<'a>>>],
    after: &'a [Option<Box<ComputedStyle<'a>>>],
    counters: Counters,
    before_text: Vec<Option<String>>,
    after_text: Vec<Option<String>>,
    marker_text: Vec<Option<String>>,
    suppress_markers: bool,
}

/// Resolved generated text of every node: `::before`, `::after` and the list
/// marker.
pub(crate) struct Resolved {
    /// Text of the `::before` pseudo-element of each node.
    pub(crate) before: Vec<Option<String>>,
    /// Text of the `::after` pseudo-element of each node.
    pub(crate) after: Vec<Option<String>>,
    /// Marker text of each list item.
    pub(crate) marker: Vec<Option<String>>,
}

/// Resolves the before, after and marker text of every node of a document.
pub(crate) fn resolve(
    document: &Document,
    styles: &[ComputedStyle<'_>],
    before: &[Option<Box<ComputedStyle<'_>>>],
    after: &[Option<Box<ComputedStyle<'_>>>],
) -> Resolved {
    super::registry::scan_document(document);
    let suppress_markers = super::registry::has_marker_rules();
    let mut walk = Walk {
        document,
        styles,
        before,
        after,
        counters: Counters::default(),
        before_text: vec![None; styles.len()],
        after_text: vec![None; styles.len()],
        marker_text: vec![None; styles.len()],
        suppress_markers,
    };
    let root = document.root();
    let root_lang = element_attribute(document, root, "lang")
        .or_else(|| element_attribute(document, root, "xml:lang"))
        .unwrap_or("en")
        .to_owned();
    let scope = walk.counters.new_scope();
    let no_quotes = QuoteSet::default();
    walk.node(root, &root_lang, &root_lang, scope, &no_quotes);
    Resolved {
        before: walk.before_text,
        after: walk.after_text,
        marker: walk.marker_text,
    }
}

/// Reports whether a style generates pseudo-element content.
fn generates(style: &ComputedStyle<'_>) -> bool {
    let value = style.get(PropertyId::Content).trim();
    !value.is_empty()
        && !value.eq_ignore_ascii_case("normal")
        && !value.eq_ignore_ascii_case("none")
}

impl Walk<'_> {
    /// Applies the `counter-reset` value of one style at `scope`.
    fn apply_reset(
        &mut self,
        node: NodeId,
        style: Option<&ComputedStyle<'_>>,
        scope: usize,
        implicit: Option<ResetSpec>,
        track_shadow: bool,
    ) -> Vec<String> {
        let value = style.map_or("", |style| style.get(PropertyId::CounterReset));
        let mut specs = reset_specs(value);
        if let Some(spec) = implicit
            && !specs.iter().any(|entry| entry.name == "list-item")
        {
            specs.push(spec);
        }
        let mut shadowed = Vec::new();
        for spec in specs {
            if track_shadow && self.counters.has_outer(&spec.name, scope) {
                shadowed.push(spec.name.clone());
            }
            let start = match (spec.reversed, spec.start) {
                (true, None) => reversed_start(
                    self.document,
                    self.styles,
                    self.before,
                    self.after,
                    node,
                    &spec.name,
                ),
                (_, Some(value)) => value,
                (false, None) => 0,
            };
            self.counters
                .reset_entry(&spec.name, start, spec.reversed, scope);
        }
        shadowed
    }

    /// Applies the element-level counter properties of one node.
    fn element_counters(
        &mut self,
        node: NodeId,
        style: Option<&ComputedStyle<'_>>,
        tag: &str,
        scope: usize,
    ) -> Vec<String> {
        let implicit = self.implicit_list_reset(node, tag);
        let shadowed = self.apply_reset(node, style, scope, implicit, is_list_container(tag));
        let increment = style.map_or("", |style| style.get(PropertyId::CounterIncrement));
        self.counters.increment(increment, scope);
        if is_list_item(style, tag) && !super::counters::mentions(increment, "list-item") {
            let amount = if self.counters.is_reversed("list-item") {
                -1
            } else {
                1
            };
            self.counters.increment_named("list-item", amount, scope);
        }
        let set = style.map_or("", |style| style.get(PropertyId::CounterSet));
        self.counters.set(set, scope);
        if !super::counters::mentions(set, "list-item")
            && let Some(value) = value_attribute(self.document, node, tag)
        {
            self.counters.set_named("list-item", value, scope);
        }
        shadowed
    }

    /// Builds the presentational list-item reset of a list container.
    fn implicit_list_reset(&self, node: NodeId, tag: &str) -> Option<ResetSpec> {
        if !is_list_container(tag) {
            return None;
        }
        let reversed = tag.eq_ignore_ascii_case("ol")
            && element_attribute(self.document, node, "reversed").is_some();
        if reversed {
            let start = if tag.eq_ignore_ascii_case("ol") {
                integer_attribute(self.document, node, "start").map(|value| value.saturating_add(1))
            } else {
                None
            };
            return Some(ResetSpec {
                name: "list-item".to_owned(),
                start,
                reversed: true,
            });
        }
        let start = if tag.eq_ignore_ascii_case("ol") {
            integer_attribute(self.document, node, "start")
        } else {
            None
        };
        Some(ResetSpec {
            name: "list-item".to_owned(),
            start: Some(start.unwrap_or(1).saturating_sub(1)),
            reversed: false,
        })
    }

    /// Applies the counter properties of one generated pseudo-element.
    fn pseudo_counters(&mut self, node: NodeId, style: &ComputedStyle<'_>, scope: usize) {
        let implicit = if is_list_item(Some(style), "") {
            Some(ResetSpec {
                name: "list-item".to_owned(),
                start: None,
                reversed: false,
            })
        } else {
            None
        };
        let _ = self.apply_reset(node, Some(style), scope, implicit, false);
        self.counters
            .increment(style.get(PropertyId::CounterIncrement), scope);
        if is_list_item(Some(style), "")
            && !super::counters::mentions(style.get(PropertyId::CounterIncrement), "list-item")
        {
            let amount = if self.counters.is_reversed("list-item") {
                -1
            } else {
                1
            };
            self.counters.increment_named("list-item", amount, scope);
        }
        self.counters.set(style.get(PropertyId::CounterSet), scope);
    }

    /// Walks one node in document order, with its counter scope.
    fn node(
        &mut self,
        node: NodeId,
        parent_lang: &str,
        root_lang: &str,
        scope: usize,
        parent_quotes: &QuoteSet,
    ) {
        let Some(current) = self.document.node(node) else {
            return;
        };
        let index = super::slot(node);
        if current.as_element().is_none() {
            for child in current.children() {
                self.node(*child, parent_lang, root_lang, scope, parent_quotes);
            }
            return;
        }
        let own_lang = element_attribute(self.document, node, "lang")
            .or_else(|| element_attribute(self.document, node, "xml:lang"));
        let lang = own_lang.unwrap_or(parent_lang);
        let style = index.and_then(|index| self.styles.get(index));
        let display_none = style.is_some_and(|style| {
            style
                .get(PropertyId::Display)
                .trim()
                .eq_ignore_ascii_case("none")
        });
        if display_none {
            return;
        }
        let tag = tag_name(self.document, node).unwrap_or_default();
        let shadowed = self.element_counters(node, style, &tag, scope);
        if !self.suppress_markers
            && let (Some(style), Some(index)) = (style, index)
            && is_list_item(Some(style), &tag)
        {
            let image = style.get(PropertyId::ListStyleImage).trim();
            let kind = style.get(PropertyId::ListStyleType).trim();
            if (image.is_empty() || image.eq_ignore_ascii_case("none"))
                && !kind.is_empty()
                && !kind.eq_ignore_ascii_case("none")
            {
                let value = self.counters.value("list-item");
                let text = super::format::format_marker(value, kind);
                if !text.is_empty() {
                    if let Some(entry) = self.marker_text.get_mut(index) {
                        *entry = Some(text);
                    }
                }
            }
        }
        let quote_style = style
            .map_or("", |style| style.get(PropertyId::Quotes))
            .to_owned();
        let quotes = if quote_style.trim().eq_ignore_ascii_case("match-parent") {
            parent_quotes.clone()
        } else {
            QuoteSet::read(&quote_style, parent_lang, root_lang)
        };
        let base = self.counters.len();
        let child_scope = self.counters.new_scope();

        let before_pseudo = index
            .and_then(|index| self.before.get(index))
            .and_then(|pseudo| pseudo.as_deref());
        if let Some(pseudo) = before_pseudo
            && generates(pseudo)
        {
            self.pseudo_counters(node, pseudo, child_scope);
        }
        let before_set = before_pseudo.and_then(|pseudo| pseudo_quotes(pseudo, lang, root_lang));
        let before_quotes = element_quotes(before_set.as_ref(), &quotes);
        let explicit_before =
            before_pseudo.and_then(|pseudo| self.content_text(node, pseudo, before_quotes));
        if let Some(text) = explicit_before {
            if let Some(index) = index
                && let Some(entry) = self.before_text.get_mut(index)
            {
                *entry = Some(text);
            }
        } else if tag == "q"
            && !before_pseudo.is_some_and(has_none_content)
            && let Some(index) = index
            && let Some(entry) = self.before_text.get_mut(index)
        {
            *entry = Some(quote_open(&quotes, &mut self.counters.quote_depth));
        }

        for child in current.children() {
            self.node(*child, lang, root_lang, child_scope, &quotes);
        }

        let after_pseudo = index
            .and_then(|index| self.after.get(index))
            .and_then(|pseudo| pseudo.as_deref());
        if let Some(pseudo) = after_pseudo
            && generates(pseudo)
        {
            self.pseudo_counters(node, pseudo, child_scope);
        }
        let after_set = after_pseudo.and_then(|pseudo| pseudo_quotes(pseudo, lang, root_lang));
        let after_quotes = element_quotes(after_set.as_ref(), &quotes);
        let explicit_after =
            after_pseudo.and_then(|pseudo| self.content_text(node, pseudo, after_quotes));
        if let Some(text) = explicit_after {
            if let Some(index) = index
                && let Some(entry) = self.after_text.get_mut(index)
            {
                *entry = Some(text);
            }
        } else if tag == "q"
            && !after_pseudo.is_some_and(has_none_content)
            && let Some(index) = index
            && let Some(entry) = self.after_text.get_mut(index)
        {
            *entry = Some(quote_close(&quotes, &mut self.counters.quote_depth));
        }
        for name in shadowed {
            self.counters.remove_scoped(&name, scope);
        }
        self.counters.truncate(base);
    }

    /// Turns one `content` value into text for an element and its counters.
    fn content_text(
        &mut self,
        node: NodeId,
        style: &ComputedStyle<'_>,
        quotes: &QuoteSet,
    ) -> Option<String> {
        let value = style.get(PropertyId::Content).trim().to_owned();
        if value.is_empty()
            || value.eq_ignore_ascii_case("normal")
            || value.eq_ignore_ascii_case("none")
        {
            return None;
        }
        let mut text = String::new();
        let mut index = 0;
        let mut any = false;
        while index < value.len() {
            let rest = &value[index..];
            let bytes = rest.as_bytes();
            if bytes.first().is_some_and(u8::is_ascii_whitespace) {
                index += 1;
                continue;
            }
            if bytes[0] == b'"' || bytes[0] == b'\'' {
                let (decoded, next) = read_string(&value, index)?;
                text.push_str(&decoded);
                index = next;
                any = true;
                continue;
            }
            if let Some((word, next)) = word_at(&value, index) {
                let lower = word.to_ascii_lowercase();
                match lower.as_str() {
                    "open-quote" => {
                        text.push_str(&quote_open(quotes, &mut self.counters.quote_depth));
                        index = next;
                        any = true;
                        continue;
                    }
                    "close-quote" => {
                        text.push_str(&quote_close(quotes, &mut self.counters.quote_depth));
                        index = next;
                        any = true;
                        continue;
                    }
                    "no-open-quote" => {
                        self.counters.quote_depth = self.counters.quote_depth.saturating_add(1);
                        index = next;
                        any = true;
                        continue;
                    }
                    "no-close-quote" => {
                        self.counters.quote_depth = self.counters.quote_depth.saturating_sub(1);
                        index = next;
                        any = true;
                        continue;
                    }
                    _ => {}
                }
            }
            if starts_with_ci(rest, "attr(") {
                let (inner, next) = read_call(&value, index, "attr(")?;
                let arguments = split_arguments(&inner);
                let name = arguments.first()?.trim();
                if let Some(attribute_value) = attribute(self.document, node, name) {
                    text.push_str(attribute_value);
                } else if let Some(fallback) = arguments.get(1) {
                    text.push_str(fallback.trim().trim_matches(['"', '\'']));
                }
                index = next;
                any = true;
                continue;
            }
            if starts_with_ci(rest, "counter(") || starts_with_ci(rest, "counters(") {
                let many = starts_with_ci(rest, "counters(");
                let head = if many { "counters(" } else { "counter(" };
                let (inner, next) = read_call(&value, index, head)?;
                let parts = split_arguments(&inner);
                if parts.is_empty() {
                    return None;
                }
                let name = parts.first()?.trim();
                let (separator, style_name) = if many {
                    let separator = parts.get(1).map_or("", |part| part.trim());
                    let separator =
                        read_whole_string(separator).unwrap_or_else(|| separator.to_owned());
                    (Some(separator), parts.get(2).map(|part| part.trim()))
                } else {
                    (None, parts.get(1).map(|part| part.trim()))
                };
                let style_name = style_name.unwrap_or("decimal");
                if [
                    "inherit",
                    "initial",
                    "unset",
                    "revert",
                    "revert-layer",
                    "none",
                ]
                .iter()
                .any(|keyword| name.eq_ignore_ascii_case(keyword))
                {
                    return None;
                }
                if style_name.eq_ignore_ascii_case("none") {
                    // `none` is not a counter style inside `counter()`; the
                    // declaration is invalid and generates no content.
                    return None;
                }
                if let Some(separator) = separator {
                    let values = self.counters.all(name);
                    if values.is_empty() {
                        text.push_str(&format_counter(0, style_name));
                    } else {
                        let pieces: Vec<String> = values
                            .into_iter()
                            .map(|value| format_counter(value, style_name))
                            .collect();
                        text.push_str(&pieces.join(&separator));
                    }
                } else {
                    text.push_str(&format_counter(self.counters.value(name), style_name));
                }
                index = next;
                any = true;
                continue;
            }
            return None;
        }
        any.then_some(text)
    }
}
