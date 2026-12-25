//! Text layout in Ahem metrics.
//!
//! Ahem is the test font of WPT: every glyph is a filled square of the font
//! size, and a space is empty and one `em` wide. No font file is read, so the
//! geometry is exact for every character, and the painter fills the boxes this
//! module produces.
//!
//! The slice lays out the inline content of one block. White space is collapsed
//! as `white-space` says, a word that does not fit starts a new line, and the
//! lines stack in line boxes of their `line-height`. A glyph sits in the middle
//! of its line box, with half the leading above it, so a line box taller than
//! the font keeps its square in the middle. `text-box-trim` takes that leading
//! back at the start and at the end of the block.
//!
//! Only the inline content of a block is laid out here. A block child, and an
//! absolutely positioned one, is laid out by its own pass, so this module skips
//! it and its subtree. The collection of the tokens is in `collect.rs`, the
//! line boxes in `lines.rs`, and the style of the text in `style.rs`.
//!
//! An `inline-block` box may hold block children. Its own pass lays them out in
//! its content box when the layout flow is in reach; before the line that holds
//! the box is built, a measure pass lays them out in a scratch flow so the box
//! takes the height they give it.

mod bidi;
mod clamp;
mod collect;
mod content_size;
mod control;
mod emit;
mod inline_box;
mod intrinsic;
mod lines;
mod mathvariant;
mod punctuation;
mod style;

pub(crate) use content_size::{
    max_content_width, max_content_width_contents, max_content_width_raw, min_content_width,
    vertical_content_width,
};

use crate::font::FontSet;
use crate::{ClampFlow, ClampMode, Containing, ContainingBlock, ContentRect, Flow, TextRun};
use collect::{Pending, Token};
use emit::{Frame, Sink, VerticalFrame, emit};
use inline_box::InlineBox;
use style::{
    Alignment, BidiKind, alignment, block_style, is_rtl, justifies_all, last_alignment,
    match_parent, resolve, text_box_trim, text_indent,
};
use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// The page inputs of one inline layout pass.
#[derive(Clone, Copy)]
pub(crate) struct InlineContent<'a, 'b, 'c> {
    /// The document that holds the node.
    pub(crate) document: &'a Document,
    /// The computed styles of the page nodes.
    pub(crate) styles: &'a ComputedStyles<'b>,
    /// The node whose inline content is laid out.
    pub(crate) node: NodeId,
    /// Left edge of the content box.
    pub(crate) x: f32,
    /// Top edge of the content box.
    pub(crate) y: f32,
    /// Width of the content box.
    pub(crate) width: f32,
    /// The fonts of the page.
    pub(crate) fonts: &'c FontSet,
    /// Decoded size of every image, by URL.
    pub(crate) images: Option<&'c std::collections::HashMap<String, crate::ImageSize>>,
}

/// Lays out the inline content of one block and appends its text runs.
///
/// `x`, `y` and `width` are the top left corner and the width of the content
/// box. Returns the height the lines add to the content box, which
/// `text-box-trim` may reduce. This form has no layout flow: an inline box that
/// holds block children keeps the layout of its inline content alone, because
/// there is no box list to lay the blocks into. A caller that has the flow
/// calls [`layout_inline_in`] instead.
pub(crate) fn layout_inline(content: InlineContent<'_, '_, '_>, runs: &mut Vec<TextRun>) -> f32 {
    let mut sink = Sink::Runs(runs);
    layout(content, None, None, None, None, &mut sink, None)
}

/// Lays out the inline content of one block into the layout flow.
///
/// The sibling of [`layout_inline`] for a caller that has the flow: the block
/// children of an `inline-block` are laid out in its content box, into
/// `flow.boxes`, and counted in its height. `containing` is the containing
/// block that positioned descendants of the content resolve against.
pub(crate) fn layout_inline_in<'f>(
    content: InlineContent<'_, '_, '_>,
    containing: Containing,
    own: &crate::float::Floats,
    outside: &crate::float::Floats,
    clip: Option<[f32; 4]>,
    flow: &mut Flow<'f>,
) -> f32 {
    let mut sink = Sink::Flow(flow);
    layout(
        content,
        Some(containing),
        Some(own),
        Some(outside),
        clip,
        &mut sink,
        None,
    )
}

/// Lays out one anonymous inline segment of a block that holds block children.
///
/// The inline content of the block is split at its block children; `segment`
/// names the run between two blocks (`0` before the first block, the block
/// count after the last one). Returns the height the segment adds.
pub(crate) fn layout_inline_segment_in<'f>(
    content: InlineContent<'_, '_, '_>,
    segment: usize,
    containing: Containing,
    own: &crate::float::Floats,
    outside: &crate::float::Floats,
    clip: Option<[f32; 4]>,
    flow: &mut Flow<'f>,
) -> f32 {
    let mut sink = Sink::Flow(flow);
    layout(
        content,
        Some(containing),
        Some(own),
        Some(outside),
        clip,
        &mut sink,
        Some(segment),
    )
}

/// Returns the number of anonymous inline segments of a block: one more than
/// the number of block children that split its inline content.
pub(crate) fn inline_segment_count(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    fonts: &FontSet,
    images: Option<&std::collections::HashMap<String, crate::ImageSize>>,
) -> usize {
    let content = InlineContent {
        document,
        styles,
        node,
        x: 0.0,
        y: 0.0,
        width: 0.0,
        fonts,
        images,
    };
    collect_tokens(&content)
        .iter()
        .filter(|token| matches!(token, Token::BlockBoundary))
        .count()
        + 1
}

/// Reports which anonymous inline segments of a block hold any content.
pub(crate) fn inline_segments_empty(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    fonts: &FontSet,
    images: Option<&std::collections::HashMap<String, crate::ImageSize>>,
) -> Vec<bool> {
    let content = InlineContent {
        document,
        styles,
        node,
        x: 0.0,
        y: 0.0,
        width: 0.0,
        fonts,
        images,
    };
    split_segments(collect_tokens(&content))
        .into_iter()
        .map(|segment| segment.is_empty())
        .collect()
}

/// Splits a token list at its block boundaries into the anonymous segments.
fn split_segments(tokens: Vec<Token>) -> Vec<Vec<Token>> {
    let mut segments = vec![Vec::new()];
    for token in tokens {
        if matches!(token, Token::BlockBoundary) {
            segments.push(Vec::new());
        } else if let Some(current) = segments.last_mut() {
            current.push(token);
        }
    }
    segments
}

/// Joins a token list at its block boundaries, for an inline box.
pub(super) fn join_tokens(tokens: Vec<Token>) -> Vec<Token> {
    join_segments(split_segments(tokens))
}

/// Joins the segments into the single token list of the usual text pass.
fn join_segments(segments: Vec<Vec<Token>>) -> Vec<Token> {
    let mut joined = Vec::new();
    for segment in segments {
        if segment.is_empty() {
            continue;
        }
        if !joined.is_empty() {
            joined.push(Token::Break);
        }
        joined.extend(segment);
    }
    joined
}

/// Collects the inline content of one block, with its block boundary markers.
fn collect_tokens(content: &InlineContent<'_, '_, '_>) -> Vec<Token> {
    let InlineContent {
        document,
        styles,
        node,
        width,
        fonts,
        images,
        ..
    } = *content;
    let (style, text) = block_style(document, styles, node, fonts);
    let mut tokens = Vec::new();
    let mut pending = Pending::default();
    let children = document.node(node).map(|node| node.children());
    let walk = collect::Walk {
        document,
        styles,
        base: width.max(0.0),
        fonts,
        images,
    };
    let mut first = styles
        .first_letter(node)
        .map(|pseudo| resolve(Some(pseudo), &style, &text, fonts).0);
    if styles.get(node).is_some_and(|computed| {
        computed
            .get(PropertyId::ListStylePosition)
            .trim()
            .eq_ignore_ascii_case("inside")
    }) && let Some(marker) = styles.marker_text(node)
    {
        collect::append_with_first(marker, &style, &mut first, fonts, &mut tokens, &mut pending);
    }
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.before(node),
        styles.before_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    for child in children.unwrap_or(&[]) {
        collect::collect(
            &walk,
            *child,
            &style,
            &text,
            &mut first,
            &mut tokens,
            &mut pending,
        );
    }
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.after(node),
        styles.after_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    tokens
}

/// Reports whether the element is a block container with block children, whose
/// lines are laid out by the block pass rather than here.
fn has_block_children(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    document.node(node).is_some_and(|current| {
        current.children().iter().any(|child| {
            document
                .node(*child)
                .and_then(|node| node.as_element())
                .is_some_and(|element| {
                    let name = element.qualified_name();
                    if name.eq_ignore_ascii_case("br") {
                        return false;
                    }
                    styles.get(*child).is_some_and(|computed| {
                        let display = computed.get(PropertyId::Display).trim();
                        matches!(
                            display.to_ascii_lowercase().as_str(),
                            "block"
                                | "flex"
                                | "grid"
                                | "table"
                                | "list-item"
                                | "flow-root"
                                | "grid-lanes"
                        )
                    })
                })
        })
    })
}

/// Reports whether a style asks for a line clamp.
pub(crate) fn clamp_requested(style: Option<&zip_style::ComputedStyle<'_>>) -> bool {
    style.is_some_and(|computed| !clamp::is_none(computed))
}

/// Reads the line clamp of one block for the layout flow.
///
/// Returns the number of lines kept and the ellipsis text, or `None` when the
/// block does not clamp or its value has no line count. `width` resolves the
/// block size limit of `line-clamp: auto`.
pub(crate) fn clamp_for_block(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    fonts: &FontSet,
    width: f32,
) -> Option<(usize, Option<String>)> {
    let style = styles.get(node)?;
    let line_height = block_style(document, styles, node, fonts).0.line_height;
    let clamp = clamp::read(Some(style), width, line_height)?;
    Some((clamp.lines, clamp.ellipsis))
}

/// Finds an ancestor whose `line-clamp` applies across the single in-flow
/// block child that holds the inline content of `node`.
fn clamp_ancestor(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> Option<NodeId> {
    if has_block_children(document, styles, node) {
        return None;
    }
    let mut child = node;
    let mut current = document.node(node).and_then(|node| node.parent());
    while let Some(parent) = current {
        if let Some(computed) = styles.get(parent)
            && !clamp::is_none(computed)
        {
            return Some(parent);
        }
        let elements: Vec<NodeId> = document
            .node(parent)
            .map(|node| {
                node.children()
                    .iter()
                    .copied()
                    .filter(|node| {
                        document
                            .node(*node)
                            .is_some_and(|child| child.as_element().is_some())
                    })
                    .collect()
            })
            .unwrap_or_default();
        if elements.len() != 1 || elements[0] != child {
            return None;
        }
        child = parent;
        current = document.node(parent).and_then(|node| node.parent());
    }
    None
}

/// The body of both entry points: collects the tokens, measures the inline
/// boxes, builds the lines and emits them into the sink.
fn layout<'f>(
    content: InlineContent<'_, '_, '_>,
    containing: Option<Containing>,
    own: Option<&crate::float::Floats>,
    outside: Option<&crate::float::Floats>,
    clip: Option<[f32; 4]>,
    sink: &mut Sink<'_, 'f>,
    segment: Option<usize>,
) -> f32 {
    let InlineContent {
        document,
        styles,
        node,
        x,
        y,
        width,
        fonts,
        images: _images,
    } = content;
    let (style, _text) = block_style(document, styles, node, fonts);
    let vertical_mode = style.vertical_mode;
    let viewport = match sink {
        Sink::Flow(flow) => Some(flow.viewport),
        Sink::Runs(_) => None,
    };
    let declared_height = if vertical_mode {
        crate::used_height_in(styles.get(node), None, viewport)
    } else {
        None
    };
    let wrap_width = if vertical_mode {
        declared_height.unwrap_or(1.0e7)
    } else {
        width.max(0.0)
    };
    let mut tokens = match segment {
        Some(index) => split_segments(collect_tokens(&content))
            .into_iter()
            .nth(index)
            .unwrap_or_default(),
        None => join_segments(split_segments(collect_tokens(&content))),
    };
    if tokens.is_empty() {
        return 0.0;
    }
    // An inline box with block children takes the height of those blocks, which
    // is known only after they are laid out. The measure pass lays them out in
    // a scratch flow, so the box has its height before the line is built.
    if let Sink::Flow(flow) = sink {
        let viewport = flow.viewport;
        measure(document, styles, &mut tokens, viewport, fonts);
    }
    let content_width = width.max(0.0);
    let indent = if segment.is_some_and(|index| index > 0) {
        // A continuation anonymous block after a block child is not the first
        // formatted line of the block, so `text-indent` does not apply.
        style::Indent::none()
    } else {
        text_indent(styles.get(node), wrap_width, style.font_size)
    };
    let flow_mode = match &*sink {
        Sink::Flow(flow) => flow.clamp.mode.clone(),
        Sink::Runs(_) => ClampMode::None,
    };
    let in_scope = matches!(flow_mode, ClampMode::Count | ClampMode::Apply { .. });
    let clamp_style = if in_scope {
        None
    } else if styles
        .get(node)
        .is_some_and(|computed| !clamp::is_none(computed))
    {
        styles.get(node)
    } else {
        clamp_ancestor(document, styles, node).and_then(|ancestor| styles.get(ancestor))
    };
    let floating = own.is_some_and(|floats| !floats.rects().is_empty())
        || outside.is_some_and(|floats| !floats.rects().is_empty());
    let balance = clamp_style.is_none()
        && !in_scope
        && !floating
        && styles.get(node).is_some_and(|computed| {
            computed
                .get(PropertyId::TextWrap)
                .trim()
                .eq_ignore_ascii_case("balance")
        });
    let mut lines = if balance {
        lines::build_balanced(&tokens, wrap_width, indent, style.line_height, fonts)
    } else {
        lines::build(&tokens, wrap_width, indent, style.line_height, fonts)
    };
    match &flow_mode {
        ClampMode::Count => {
            if let Sink::Flow(flow) = sink {
                flow.clamp.counted += lines.len();
            }
        }
        ClampMode::Apply {
            remaining,
            ellipsis,
        } => {
            let remaining = *remaining;
            if remaining == 0 {
                return 0.0;
            }
            let clamped = lines.len() >= remaining;
            if clamped {
                let budget = clamp::Clamp {
                    lines: remaining,
                    ellipsis: ellipsis.clone(),
                };
                lines = clamp::apply(lines, &budget, style, fonts, wrap_width, true);
            }
            if let Sink::Flow(flow) = sink
                && let ClampMode::Apply { remaining, .. } = &mut flow.clamp.mode
            {
                if clamped {
                    *remaining = 0;
                } else {
                    *remaining -= lines.len();
                }
            }
        }
        _ => {
            if let Some(clamp) = clamp::read(clamp_style, wrap_width, style.line_height) {
                lines = clamp::apply(lines, &clamp, style, fonts, wrap_width, false);
            }
        }
    }
    let inline_size = if vertical_mode {
        declared_height.unwrap_or_else(|| lines.iter().map(|line| line.width).fold(0.0, f32::max))
    } else {
        0.0
    };
    // A right to left block mirrors its lines, so the alignment keeps naming
    // the start and the end, never the left and the right. `unicode-bidi:
    // plaintext` takes the direction from the first strong character instead.
    let plaintext = style.bidi == BidiKind::Plaintext;
    let mut rtl = is_rtl(document, styles, node);
    if plaintext && let Some(direction) = bidi::first_strong(&tokens) {
        rtl = direction;
    }
    let align = if styles.get(node).is_some_and(|style| {
        style
            .get(PropertyId::TextAlign)
            .trim()
            .eq_ignore_ascii_case("match-parent")
    }) {
        // `match-parent` inherits the parent's alignment, with the parent's
        // direction deciding its start and end edges.
        let mut ancestor = document.node(node).and_then(|current| current.parent());
        let mut result = Alignment::Start;
        while let Some(candidate) = ancestor {
            if let Some(parent) = styles.get(candidate) {
                let text = parent.get(PropertyId::TextAlign).trim();
                if !text.is_empty() && !text.eq_ignore_ascii_case("match-parent") {
                    let parent_rtl = parent
                        .get(PropertyId::Direction)
                        .trim()
                        .eq_ignore_ascii_case("rtl");
                    result = match_parent(text, parent_rtl, rtl);
                    break;
                }
            }
            ancestor = document
                .node(candidate)
                .and_then(|current| current.parent());
        }
        result
    } else {
        alignment(styles.get(node), rtl)
    };
    // `text-align-last: auto` keeps the alignment of the other lines, but the
    // last line of a `justify` block stays at the start edge, as CSS says.
    let last_align = last_alignment(styles.get(node), rtl).unwrap_or_else(|| {
        if justifies_all(styles.get(node)) {
            Alignment::Justify
        } else if align == Alignment::Justify {
            Alignment::Start
        } else {
            align
        }
    });
    let (trim_start, mut trim_end) = text_box_trim(styles.get(node));
    // Leading inline content laid above block children is not the last
    // formatted line of the block, so `trim-end` does not trim it.
    if trim_end
        && document.node(node).is_some_and(|current| {
            current
                .children()
                .iter()
                .any(|child| crate::is_block_child(document, *child, styles))
        })
    {
        trim_end = false;
    }
    let mut obstacles = Vec::new();
    for floats in [own, outside].into_iter().flatten() {
        for (from_left, left, top, right, bottom) in floats.rects() {
            obstacles.push(lines::Obstacle {
                from_left,
                left,
                right,
                top,
                bottom,
            });
        }
    }
    let frame = Frame {
        x,
        y,
        width: content_width,
        align,
        last_align,
        rtl,
        plaintext,
        base_kind: if style.bidi == BidiKind::Plaintext {
            BidiKind::Normal
        } else {
            style.bidi
        },
        base_rtl: style.rtl,
        line_height: style.line_height,
        trim_start,
        trim_end,
        containing: containing.unwrap_or(Containing {
            x,
            y,
            width: content_width,
            height: None,
            owner: ContainingBlock::Flow,
        }),
        z_index: crate::flow::stacking_info(document, styles, node).0,
        clip,
        obstacles,
        vertical: vertical_mode.then_some(VerticalFrame {
            inline_size,
            right_to_left: style.vertical_rl,
        }),
    };
    emit(&lines, &frame, document, styles, fonts, sink)
}

/// Measures the block children of every inline box of a block, before the lines
/// are built.
///
/// An inline box may itself hold inline boxes, whose lines count their own block
/// children, so the walk goes into the tokens of each box first.
fn measure(
    document: &Document,
    styles: &ComputedStyles<'_>,
    tokens: &mut [Token],
    viewport: ViewportSize,
    fonts: &FontSet,
) {
    for token in tokens {
        let Token::Inline(inside) = token else {
            continue;
        };
        measure(document, styles, &mut inside.tokens, viewport, fonts);
        if inside.has_blocks() {
            let height = measure_blocks(document, styles, inside, viewport, fonts);
            inside.set_blocks_height(height);
        }
    }
}

/// Lays the block children of one inline box out in a scratch flow, to get the
/// height they take in its content box.
///
/// The scratch flow has its own box and run lists, so nothing of the measure
/// reaches the page. The width is the width of the inline box, and the boxes
/// start at the origin: only the height matters here.
fn measure_blocks(
    document: &Document,
    styles: &ComputedStyles<'_>,
    inside: &InlineBox,
    viewport: ViewportSize,
    fonts: &FontSet,
) -> f32 {
    let width = inside.width(fonts).max(0.0);
    let padding = inside.padding();
    let border = inside.border();
    let content = ContentRect {
        x: 0.0,
        y: 0.0,
        width,
        height: inside.declared_height(),
    };
    let containing = Containing {
        x: 0.0,
        y: 0.0,
        width: width + padding[1] + padding[3] + border[1] + border[3],
        height: None,
        owner: ContainingBlock::Flow,
    };
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let image_sizes = std::collections::HashMap::new();
    let mut image_urls = Vec::new();
    let mut svg_shapes = Vec::new();
    let mut scratch = Flow {
        boxes: &mut boxes,
        runs: &mut runs,
        rules: &mut rules,
        side_borders: false,
        defer_absolute: true,
        viewport,
        fonts,
        image_sizes: &image_sizes,
        image_urls: &mut image_urls,
        svg: &mut svg_shapes,
        clamp: ClampFlow::default(),
        static_positions: Vec::new(),
    };
    crate::layout_children(
        document,
        inside.node(),
        styles,
        content,
        false,
        containing,
        &mut scratch,
    )
}
