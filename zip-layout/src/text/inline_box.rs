//! The box of an element whose `display` is `inline-block`.
//!
//! The element takes a box in the line, like a `textarea` control, but its
//! content is the inline content of the element itself: text, inline elements
//! and `<br>`, plus the block children of the element, which the emit pass lays
//! out in the content box of the inline box. A declared `width` or `height`
//! sizes the content box; without a width the box is as wide as its content
//! (the inline content or the block children, whichever is wider, bounded by
//! the line), and without a height it is as tall as its lines and its block
//! children. The box counts no margin: this slice does not read one for an
//! inline-block.

mod preferred;
mod vertical;

use super::collect::{Pending, Token, Walk, collect};
use super::lines;
use super::style::{Alignment, Indent, TextStyle};
use crate::font::FontSet;
use crate::types::InlinePaint;
use preferred::block_preferred;
pub(crate) use vertical::Vertical;
use zip_dom::NodeId;
use zip_style::PropertyId;

/// An inline-level box placed in the line of its block.
#[derive(Clone, Debug)]
pub(crate) struct InlineBox {
    /// Style of the text inside the box.
    pub(super) style: TextStyle,
    /// The inline content of the box.
    pub(super) tokens: Vec<Token>,
    /// Declared width of the content box, in CSS pixels.
    width: Option<f32>,
    /// Declared height of the content box, in CSS pixels.
    height: Option<f32>,
    /// Preferred aspect ratio of the box, when it declares one.
    aspect: Option<crate::aspect::AspectRatio>,
    /// The border, the padding and the background of the box.
    pub(super) paint: Option<InlinePaint>,
    /// Alignment of the text inside the box.
    pub(super) align: Alignment,
    /// True when the text inside the box runs right to left.
    pub(super) rtl: bool,
    /// Width of the line the box stands in, which bounds an automatic width.
    available: f32,
    /// First-line indent of the content, from `text-indent`.
    indent: Indent,
    /// The margins of the box: top, right, bottom, left.
    margins: [f32; 4],
    /// Where the box stands in its line: its `vertical-align`.
    vertical: Vertical,
    /// The element the box stands for, whose block children it lays out.
    node: NodeId,
    /// The block children of the element, in document order.
    blocks: Vec<NodeId>,
    /// Preferred width of the block children, in CSS pixels.
    blocks_width: f32,
    /// Height the block children take in the content box, set by the measure
    /// pass before the lines are built.
    blocks_height: f32,
    /// True when the box is positioned (`position` other than `static`), so it
    /// is the containing block of its positioned descendants.
    positioned: bool,
    /// True when the box clips its content to its padding box.
    clips: bool,
    /// Source, intrinsic size and intrinsic ratio of an inline replaced image.
    image: Option<(String, (u32, u32), Option<f32>)>,
}

impl InlineBox {
    /// Reads the box of one inline-block element and collects its content.
    pub(super) fn read(
        walk: &Walk<'_, '_, '_>,
        node: NodeId,
        parent: &TextStyle,
        parent_text: &str,
    ) -> Self {
        let Walk {
            document,
            styles,
            base: available,
            fonts,
            images,
        } = *walk;
        let computed = styles.get(node);
        let (mut style, text) = super::style::resolve(computed, parent, parent_text, fonts);
        style.owner_node = node.get();
        // The box paints its own border and background, so the glyphs inside
        // must not paint a second fragment around themselves.
        let paint = style.paint.take();
        let mut tokens = Vec::new();
        let mut pending = Pending::default();
        let is_image = crate::image::is_image_element(document, node);
        let image = if is_image {
            crate::image::image_source(document, node).map(|url| {
                let size = images.and_then(|map| map.get(&url));
                let intrinsic = size.map_or((0, 0), |size| (size.width, size.height));
                (url, intrinsic, size.and_then(|size| size.ratio))
            })
        } else {
            None
        };
        if !is_image && let Some(current) = document.node(node) {
            for child in current.children() {
                let mut first = None;
                collect(
                    walk,
                    *child,
                    &style,
                    &text,
                    &mut first,
                    &mut tokens,
                    &mut pending,
                );
            }
        }
        let tokens = super::join_tokens(tokens);
        let rtl = super::style::is_rtl(document, styles, node);
        let vertical = Vertical::read(
            computed,
            style.line_height,
            style.font_size,
            parent.font_size,
        );
        let blocks = if is_image {
            Vec::new()
        } else {
            crate::flow::inline_blocks::children(document, styles, node)
        };
        let blocks_width = blocks
            .iter()
            .map(|child| block_preferred(walk, *child, &style, &text, 0))
            .fold(0.0, f32::max);
        let contained = crate::contain_intrinsic_size(computed);
        let image_ratio = image.as_ref().and_then(|(_, _, ratio)| *ratio);
        let (auto_width, auto_height) = if is_image {
            let empty = std::collections::HashMap::new();
            let edges_x = crate::horizontal(computed, available.max(0.0), 0.0).horizontal_edges();
            crate::image::replaced_size(
                document,
                node,
                computed,
                crate::image::ReplacedBox {
                    base_width: available.max(0.0),
                    base_height: None,
                    viewport: zip_base::ViewportSize::default(),
                    edges: edges_x,
                },
                images.unwrap_or(&empty),
            )
            .map_or((None, None), |(width, height)| {
                let ratio = crate::aspect::read(computed)
                    .filter(|aspect| !aspect.auto)
                    .map(|aspect| aspect.ratio)
                    .or(image_ratio);
                let width_auto = matches!(
                    crate::length(computed, PropertyId::Width),
                    Some(crate::Length::Auto) | None
                );
                let height_auto = matches!(
                    crate::length(computed, PropertyId::Height),
                    Some(crate::Length::Auto) | None
                );
                let mut metrics = crate::horizontal(computed, available.max(0.0), 0.0);
                metrics.content_width = width;
                crate::flow::clamp_width(computed, available.max(0.0), &mut metrics);
                let mut used_width = metrics.content_width;
                let mut used_height = if width_auto
                    && height_auto
                    && width > 0.0
                    && used_width != width
                    && let Some(ratio) = ratio
                {
                    used_width / ratio
                } else {
                    height
                };
                if height_auto
                    && !width_auto
                    && let Some(aspect) = crate::aspect::read(computed)
                    && !aspect.auto
                {
                    used_height = aspect.height_for_width(used_width, 0.0, 0.0, false);
                }
                let clamped =
                    crate::flow::clamp_height(computed, None, available.max(0.0), used_height);
                if clamped != used_height {
                    used_height = clamped;
                    if width_auto && let Some(ratio) = ratio {
                        metrics.content_width = (used_height * ratio).max(0.0);
                        crate::flow::clamp_width(computed, available.max(0.0), &mut metrics);
                        used_width = metrics.content_width;
                        if height_auto {
                            used_height = used_width / ratio;
                        }
                    }
                }
                (Some(used_width), Some(used_height))
            })
        } else {
            (
                crate::length_px(computed, PropertyId::Width, available)
                    .or_else(|| contained.map(|(width, _)| width))
                    .or_else(|| crate::contain_inline_width(computed)),
                crate::length_px(computed, PropertyId::Height, available)
                    .or_else(|| contained.map(|(_, height)| height)),
            )
        };
        Self {
            style,
            tokens,
            width: auto_width,
            height: auto_height,
            aspect: crate::aspect::read(computed),
            paint,
            align: super::style::alignment(computed, rtl),
            rtl,
            available: available.max(0.0),
            indent: super::style::text_indent(computed, available.max(0.0), style.font_size),
            margins: [
                crate::vertical_margin(computed, PropertyId::MarginTop, available),
                crate::margin_px(computed, PropertyId::MarginRight, available),
                crate::vertical_margin(computed, PropertyId::MarginBottom, available),
                crate::margin_px(computed, PropertyId::MarginLeft, available),
            ],
            vertical,
            node,
            blocks,
            blocks_width,
            blocks_height: 0.0,
            positioned: crate::scheme(computed) != crate::Scheme::Flow,
            clips: crate::clips(computed),
            image,
        }
    }

    /// True when the element has block children for the emit pass to lay out.
    pub(super) fn has_blocks(&self) -> bool {
        !self.blocks.is_empty()
    }

    /// True when a block child is absolutely positioned.
    ///
    /// Such a child paints after the inline content of its stacking context, so
    /// the box background must paint as a block box below it, not as a
    /// fragment over it.
    pub(super) fn has_absolute_blocks(&self, styles: &zip_style::ComputedStyles<'_>) -> bool {
        self.blocks
            .iter()
            .any(|child| crate::scheme(styles.get(*child)) == crate::Scheme::Absolute)
    }

    /// Source and intrinsic size of an inline image box.
    pub(super) fn image(&self) -> Option<&(String, (u32, u32), Option<f32>)> {
        self.image.as_ref()
    }

    /// The element the box stands for.
    pub(super) fn node(&self) -> NodeId {
        self.node
    }

    /// True when the box is the containing block of its positioned
    /// descendants.
    pub(super) fn positioned(&self) -> bool {
        self.positioned
    }

    /// True when the box clips its content to its padding box.
    pub(super) fn clips(&self) -> bool {
        self.clips
    }

    /// The declared height of the content box, when it has one.
    pub(super) fn declared_height(&self) -> Option<f32> {
        self.height.map(|height| height.max(0.0))
    }

    /// Records the height the block children take in the content box.
    pub(super) fn set_blocks_height(&mut self, height: f32) {
        self.blocks_height = height.max(0.0);
    }

    /// Width of the content box, in CSS pixels.
    ///
    /// An automatic width is the widest line the content wants, bounded by the
    /// line the box stands in, which is the shrink-to-fit rule.
    pub(super) fn width(&self, fonts: &FontSet) -> f32 {
        if let Some(width) = self.width {
            return width.max(0.0);
        }
        if let (Some(aspect), Some(height)) = (self.aspect, self.height) {
            return aspect.width_for_height(height, 0.0, 0.0, false).max(0.0);
        }
        let built = lines::build(&self.tokens, f32::MAX, Indent::none(), 0.0, fonts);
        let widest = built.iter().map(|line| line.width).fold(0.0, f32::max);
        widest.max(self.blocks_width).min(self.available)
    }

    /// Height of the content box, in CSS pixels.
    ///
    /// The block children come first in the content box and the lines after
    /// them, as the block flow lays out the blocks of a box before its inline
    /// content.
    pub(super) fn height(&self, fonts: &FontSet) -> f32 {
        if let Some(height) = self.height {
            return height.max(0.0);
        }
        if let (Some(aspect), Some(width)) = (self.aspect, self.width) {
            return aspect.height_for_width(width, 0.0, 0.0, false).max(0.0);
        }
        let lines = self.lines(fonts);
        let text: f32 = lines
            .iter()
            .map(|line| {
                if line.height > 0.0 {
                    line.height
                } else {
                    self.style.line_height
                }
            })
            .sum();
        text + self.blocks_height
    }

    /// The lines of the content, at the width of the content box.
    pub(super) fn lines(&self, fonts: &FontSet) -> Vec<lines::Line> {
        lines::build(
            &self.tokens,
            self.width(fonts).max(0.0),
            self.indent,
            0.0,
            fonts,
        )
    }

    /// Where the box stands in its line: its `vertical-align`.
    pub(super) fn vertical(&self) -> Vertical {
        self.vertical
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
    pub(super) fn box_width(&self, fonts: &FontSet) -> f32 {
        let padding = self.padding();
        let border = self.border();
        self.width(fonts) + padding[1] + padding[3] + border[1] + border[3]
    }

    /// Height of the border box, padding and border included.
    pub(super) fn box_height(&self, fonts: &FontSet) -> f32 {
        let padding = self.padding();
        let border = self.border();
        self.height(fonts) + padding[0] + padding[2] + border[0] + border[2]
    }

    /// Width of the margin box the line advances by.
    pub(super) fn outer_width(&self, fonts: &FontSet) -> f32 {
        self.box_width(fonts) + self.margins[1] + self.margins[3]
    }

    /// Height of the margin box the line grows by.
    pub(super) fn outer_height(&self, fonts: &FontSet) -> f32 {
        self.box_height(fonts) + self.margins[0] + self.margins[2]
    }

    /// Left margin of the box.
    pub(super) fn margin_left(&self) -> f32 {
        self.margins[3]
    }

    /// Top margin of the box.
    pub(super) fn margin_top(&self) -> f32 {
        self.margins[0]
    }

    /// Offset of the content box from the top left corner of the border box.
    pub(super) fn inner_origin(&self) -> (f32, f32) {
        let padding = self.padding();
        let border = self.border();
        (border[3] + padding[3], border[0] + padding[0])
    }
}
