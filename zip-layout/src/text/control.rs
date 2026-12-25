//! The box of a form control in the text pass.
//!
//! A form control is not inline text: its content is its own box, laid out in
//! a box of its declared size, or of its intrinsic size when the page declares
//! none. The box is an inline-level box, so it takes its room in the line it
//! stands in, and it carries its own border, padding and alignment.
//!
//! `textarea` takes its text from its children and its default size from
//! `cols` by `rows`. The fallback widgets (`checkbox` and `radio` inputs, a
//! `color` input, `meter` and `progress`) take a fixed intrinsic size and hold
//! no text.

use super::collect::{Pending, Token, Walk, append};
use super::style::{Alignment, TextStyle, alignment, is_rtl};
use crate::font::FontSet;
use crate::types::InlinePaint;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, PropertyId};

/// A form control placed in the inline content of a block.
#[derive(Clone, Debug)]
pub(crate) struct Control {
    /// The control element node.
    pub(super) node: NodeId,
    /// Style of the text inside the control.
    pub(super) style: TextStyle,
    /// The content of the control, as the page wrote it.
    pub(super) text: String,
    /// Width of the content box, in CSS pixels.
    pub(super) width: f32,
    /// Height of the content box, in CSS pixels.
    pub(super) height: f32,
    /// The border and the padding of the control box, when it paints any.
    pub(super) paint: Option<InlinePaint>,
    /// Alignment of the text inside the control.
    pub(super) align: Alignment,
    /// True when the text inside the control runs right to left.
    pub(super) rtl: bool,
    /// True when the control clips its content to its padding box.
    clips: bool,
}

/// The intrinsic content box of one control the text pass paints.
///
/// The engine has no native widget appearance yet, so these controls fall back
/// to a box of a fixed size: a checkbox and a radio button are a square, a
/// colour well a small rectangle, a text field and a range slider a long
/// rectangle, buttons a short one, a meter a short bar and a progress a long
/// one. Other input types keep their previous rendering until their own size
/// and text rules land.
fn widget_intrinsic(document: &Document, node: NodeId) -> Option<(f32, f32)> {
    let element = document.node(node)?.data().as_element()?;
    let tag = element.qualified_name();
    if tag.eq_ignore_ascii_case("input") {
        let kind = element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case("type"))
            .map(|attribute| attribute.value().trim().to_ascii_lowercase())
            .unwrap_or_default();
        return match kind.as_str() {
            "checkbox" | "radio" => Some((13.0, 13.0)),
            "color" => Some((44.0, 23.0)),
            "" | "text" | "search" | "range" => Some((130.0, 20.0)),
            "button" | "submit" | "reset" => Some((50.0, 20.0)),
            _ => None,
        };
    }
    if tag.eq_ignore_ascii_case("button") {
        // A button with content renders its text in the inline pass. An empty
        // button still has a box of its own, so it gets the fallback size.
        let empty = document.node(node)?.children().iter().all(|child| {
            document
                .node(*child)
                .and_then(|node| node.data().as_text())
                .is_some_and(|text| text.trim().is_empty())
        });
        return empty.then_some((50.0, 20.0));
    }
    if tag.eq_ignore_ascii_case("meter") {
        Some((80.0, 16.0))
    } else if tag.eq_ignore_ascii_case("progress") {
        Some((160.0, 16.0))
    } else {
        None
    }
}

/// Reports whether a node is a control the text pass paints.
pub(super) fn is_widget(document: &Document, node: NodeId) -> bool {
    widget_intrinsic(document, node).is_some()
}

/// Reads the declared height of a control.
///
/// The text pass does not know the height of its containing block, so a
/// percentage height counts as `auto`: the control then takes its intrinsic
/// height, as CSS says for an unresolvable percentage. Only an absolute length
/// and a viewport unit resolve here.
fn declared_height(computed: Option<&ComputedStyle<'_>>) -> Option<f32> {
    match crate::length(computed, PropertyId::Height)? {
        crate::Length::Px(value) if value.is_finite() => Some(value.max(0.0)),
        crate::Length::Calc { px, percent: 0.0 } => Some(px.max(0.0)),
        crate::Length::Viewport { .. } => crate::length_px(computed, PropertyId::Height, 0.0),
        _ => None,
    }
}

impl Control {
    /// Reads the box of one `textarea`.
    ///
    /// A declared `width` or `height` wins, against `base` for a percentage;
    /// without one the control is `cols` characters wide and `rows` lines tall,
    /// which is what HTML asks for. The declaration sizes the content box, so
    /// the border and the padding grow the box around it.
    pub(super) fn read(
        walk: &Walk<'_, '_, '_>,
        node: NodeId,
        style: TextStyle,
        computed: Option<&ComputedStyle<'_>>,
        cols: f32,
        rows: f32,
        text: String,
    ) -> Self {
        let base = walk.base;
        let fonts = walk.fonts;
        let width = crate::length_px(computed, PropertyId::Width, base)
            .unwrap_or_else(|| cols.max(1.0) * style.glyph_width('0', fonts));
        let height = crate::length_px(computed, PropertyId::Height, base)
            .unwrap_or_else(|| rows.max(1.0) * style.line_height);
        Self::build(walk, node, style, computed, width, height, text)
    }

    /// Reads the box of one fallback widget: a checkbox, a radio button, a
    /// colour well, a text field, a button, a range slider, a meter or a
    /// progress bar.
    ///
    /// A declared width or an absolute height wins; otherwise the control
    /// takes its intrinsic size. The box holds no text.
    pub(super) fn read_widget(
        walk: &Walk<'_, '_, '_>,
        node: NodeId,
        style: TextStyle,
        computed: Option<&ComputedStyle<'_>>,
    ) -> Option<Self> {
        let (default_width, default_height) = widget_intrinsic(walk.document, node)?;
        let width =
            crate::length_px(computed, PropertyId::Width, walk.base).unwrap_or(default_width);
        let height = declared_height(computed).unwrap_or(default_height);
        Some(Self::build(
            walk,
            node,
            style,
            computed,
            width,
            height,
            String::new(),
        ))
    }

    /// Builds the control box from its content size and its inner text.
    fn build(
        walk: &Walk<'_, '_, '_>,
        node: NodeId,
        style: TextStyle,
        computed: Option<&ComputedStyle<'_>>,
        width: f32,
        height: f32,
        text: String,
    ) -> Self {
        let document = walk.document;
        let styles = walk.styles;
        let rtl = is_rtl(document, styles, node);
        let clips = crate::clips(computed);
        let paint = style.paint.map(|mut paint| {
            paint.owner = node.get();
            paint
        });
        let mut inner = style;
        inner.owner_node = node.get();
        // The control paints its own box; its inner text must not paint a
        // second copy of the border and the background around every run.
        inner.paint = None;
        Self {
            node,
            style: inner,
            text,
            width: width.max(0.0),
            height: height.max(0.0),
            paint,
            align: alignment(computed, rtl),
            rtl,
            clips,
        }
    }

    /// True when the control clips its content to its padding box.
    pub(super) fn clips(&self) -> bool {
        self.clips
    }

    /// Width of the border on each side: `top`, `right`, `bottom`, `left`.
    pub(super) fn border(&self) -> [f32; 4] {
        self.paint.map_or([0.0; 4], |paint| paint.border_widths)
    }

    /// Padding of the box: `top`, `right`, `bottom`, `left`.
    pub(super) fn padding(&self) -> [f32; 4] {
        self.paint.map_or([0.0; 4], |paint| paint.padding)
    }

    /// Width of the border box, padding and border included.
    pub(super) fn outer_width(&self) -> f32 {
        let padding = self.padding();
        let border = self.border();
        self.width + padding[1] + padding[3] + border[1] + border[3]
    }

    /// Height of the border box, padding and border included.
    pub(super) fn outer_height(&self) -> f32 {
        let padding = self.padding();
        let border = self.border();
        self.height + padding[0] + padding[2] + border[0] + border[2]
    }

    /// Offset of the content box from the top left corner of the border box.
    pub(super) fn inner_origin(&self) -> (f32, f32) {
        let padding = self.padding();
        let border = self.border();
        (border[3] + padding[3], border[0] + padding[0])
    }

    /// The tokens of the text inside the control.
    ///
    /// HTML drops one line feed right after `<textarea>`, and the rest is the
    /// content of the control, read with the white space rules of its style.
    pub(super) fn tokens(&self, fonts: &FontSet) -> Vec<Token> {
        let mut tokens = Vec::new();
        let mut pending = Pending::default();
        let text = self.text.strip_prefix('\n').unwrap_or(&self.text);
        append(text, &self.style, fonts, &mut tokens, &mut pending);
        tokens
    }
}
