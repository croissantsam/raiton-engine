//! Collects the inline content of one block into tokens.
//!
//! The walk reads the text nodes and the inline elements of a block, in
//! document order, and collapses white space as it goes. A block child is not
//! inline content, so this walk skips it and its subtree: the block pass lays
//! it out.

use super::control::Control;
use super::inline_box::InlineBox;
use super::style::{TextStyle, WhiteSpace, resolve};
use crate::is_block_child;
use zip_dom::NodeId;
use zip_style::PropertyId;

mod append;
mod token;

use append::content;
pub(crate) use append::{append, append_pseudo, append_with_first};
use token::flush;
pub(crate) use token::{Pending, Token, Walk, has_break};

/// Elements whose text content is not text of the page.
const SILENT: [&str; 6] = ["script", "style", "template", "noscript", "title", "head"];

/// Walks the inline content of one node and appends its pieces to `tokens`.
///
/// `pending` carries the collapsed white space across nodes, so a space written
/// before an inline element and one written after it collapse into one. Only
/// the runs this block owns are pushed, so a page keeps its text in document
/// order.
pub(super) fn collect(
    walk: &Walk<'_, '_, '_>,
    node: NodeId,
    style: &TextStyle,
    size_text: &str,
    first: &mut Option<TextStyle>,
    tokens: &mut Vec<Token>,
    pending: &mut Pending,
) {
    let Walk {
        document,
        styles,
        fonts,
        ..
    } = *walk;
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(text) = current.data().as_text() {
        if current
            .parent()
            .and_then(|parent| document.element_name(parent))
            .is_some_and(|name| name.eq_ignore_ascii_case("mspace"))
        {
            return;
        }
        // HTML drops one line feed right after a `<pre>` start tag, as the
        // parser does for `<textarea>`.
        let text = if current.parent().is_some_and(|parent| {
            document
                .node(parent)
                .and_then(|node| node.as_element())
                .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case("pre"))
                && document
                    .node(parent)
                    .and_then(|node| node.children().first().copied())
                    == Some(node)
        }) {
            text.strip_prefix("\r\n")
                .or_else(|| text.strip_prefix('\n'))
                .unwrap_or(text)
        } else {
            text
        };
        append_with_first(text, style, first, fonts, tokens, pending);
        return;
    }
    let Some(element) = current.as_element() else {
        return;
    };
    if current
        .parent()
        .and_then(|parent| styles.get(parent))
        .is_some_and(|parent| {
            crate::flex_style::is_flex(Some(parent)) || crate::grid::is_grid(Some(parent))
        })
    {
        return;
    }
    let name = element.qualified_name();
    if name.eq_ignore_ascii_case("br") {
        // A `<br>` is a forced line break, and it carries no text itself.
        // It already starts the new line at a block boundary.
        if !pending.at_boundary() {
            flush(tokens);
            if !matches!(tokens.last(), Some(Token::Break)) {
                tokens.push(Token::Break);
            }
        }
        *pending = Pending::default();
        *first = None;
        return;
    }
    if SILENT
        .iter()
        .any(|silent| name.eq_ignore_ascii_case(silent))
    {
        return;
    }
    let computed = styles.get(node);
    if computed.is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("none")) {
        return;
    }
    if crate::scheme(computed) == crate::Scheme::Absolute {
        if name.eq_ignore_ascii_case("math") {
            return;
        }
        let parent = current.parent();
        let parent_block = parent.is_some_and(|parent| is_block_child(document, parent, styles));
        let parent_layout = parent.is_some_and(|parent| {
            styles.get(parent).is_some_and(|parent| {
                crate::flex_style::is_flex(Some(parent))
                    || crate::grid::is_grid(Some(parent))
                    || crate::multicol::is_multicol(Some(parent))
                    || crate::float::block_level(Some(parent))
                    || parent
                        .get(PropertyId::Display)
                        .trim()
                        .eq_ignore_ascii_case("inline-block")
            })
        });
        if parent_block && !parent_layout {
            let block_level = is_block_child(document, node, styles)
                || crate::flex::is_flex(computed)
                || crate::grid::is_grid(computed)
                || crate::float::block_level(computed);
            if !block_level {
                // An inline-level absolute box keeps a marker in the line, so
                // its static position is where its line placed it.
                tokens.push(Token::Absolute(node));
                return;
            }
        }
        if parent_block || parent_layout {
            return;
        }
    }
    if name.eq_ignore_ascii_case("wbr") {
        // A `<wbr>` offers the same break opportunity as a zero width space,
        // without taking room or painting anything.
        let (child_style, _) = resolve(computed, style, size_text, fonts);
        pending.emit('\u{200B}', &child_style, tokens);
        flush(tokens);
        tokens.push(Token::ZeroWidth {
            wraps: child_style.white_space.wraps(),
        });
        pending.written('\u{200B}');
        return;
    }
    // A `textarea` is a control, not text: its content sits in its own box, so
    // it never joins the line of the block it stands in.
    if name.eq_ignore_ascii_case("textarea") {
        let mut text = String::new();
        content(document, current.children(), &mut text);
        let attribute = |name: &str| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
                .and_then(|attribute| attribute.value().trim().parse::<f32>().ok())
        };
        let cols = attribute("cols").unwrap_or(20.0);
        let rows = attribute("rows").unwrap_or(2.0);
        let (mut child_style, _) = resolve(computed, style, size_text, fonts);
        if child_style.white_space == WhiteSpace::Normal {
            child_style.white_space = WhiteSpace::PreWrap;
        }
        *first = None;
        let control = Control::read(walk, node, child_style, computed, cols, rows, text);
        pending.flush_boundary(tokens);
        if child_style.left_margin != 0.0 {
            tokens.push(Token::Edge {
                style: child_style,
                width: child_style.left_margin,
            });
        }
        tokens.push(Token::Control(Box::new(control)));
        if child_style.right_margin != 0.0 {
            tokens.push(Token::Edge {
                style: child_style,
                width: child_style.right_margin,
            });
        }
        *pending = Pending::default();
        return;
    }
    if super::control::is_widget(document, node)
        && !(is_block_child(document, node, styles)
            || crate::flex::is_flex(computed)
            || crate::grid::is_grid(computed)
            || crate::float::block_level(computed))
    {
        // A block-level widget keeps the block path, so a declared width,
        // height, border or background lands on the block box as it did
        // before the fallback box existed.
        let (child_style, _) = resolve(computed, style, size_text, fonts);
        *first = None;
        if let Some(control) = Control::read_widget(walk, node, child_style, computed) {
            pending.flush_boundary(tokens);
            if child_style.left_margin != 0.0 {
                tokens.push(Token::Edge {
                    style: child_style,
                    width: child_style.left_margin,
                });
            }
            tokens.push(Token::Control(Box::new(control)));
            if child_style.right_margin != 0.0 {
                tokens.push(Token::Edge {
                    style: child_style,
                    width: child_style.right_margin,
                });
            }
            *pending = Pending::default();
        }
        return;
    }
    if crate::image::is_image_element(document, node)
        && crate::float::side(computed).is_none()
        && !computed
            .is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("block"))
    {
        let inline_image = InlineBox::read(walk, node, style, size_text);
        pending.flush_boundary(tokens);
        tokens.push(Token::Inline(Box::new(inline_image)));
        *pending = Pending::default();
        *first = None;
        return;
    }
    if computed.is_some_and(|style| {
        style
            .get(PropertyId::Display)
            .eq_ignore_ascii_case("inline-block")
    }) {
        *first = None;
        // An inline-block is a box in the line, not text: its content sits in
        // that box, so it never joins the line of the block.
        let inline_block = InlineBox::read(walk, node, style, size_text);
        pending.flush_boundary(tokens);
        tokens.push(Token::Inline(Box::new(inline_block)));
        *pending = Pending::default();
        return;
    }
    if crate::float::side(computed).is_some() {
        // A float does not split the inline box around it.
        return;
    }
    if is_block_child(document, node, styles)
        || crate::flex::is_flex(computed)
        || crate::grid::is_grid(computed)
        || crate::float::block_level(computed)
    {
        // An in-flow block-level child splits the inline content into two
        // anonymous blocks, one on each side of the block. The marker records
        // the split so the block pass can lay out each run in its place.
        *pending = Pending::default();
        tokens.push(Token::BlockBoundary);
        *first = None;
        return;
    }
    let (mut child_style, child_text) = resolve(computed, style, size_text, fonts);
    child_style.owner_node = node.get();
    if child_style.paint.is_none() {
        child_style.paint = style.paint;
    } else if let Some(paint) = child_style.paint.as_mut() {
        paint.owner = node.get();
    }
    let own_avoid = computed.is_some_and(|computed| {
        computed
            .get(PropertyId::WrapInside)
            .trim()
            .eq_ignore_ascii_case("avoid")
    });
    if own_avoid {
        pending.flush_space(style, tokens);
        let mut inner = Vec::new();
        let mut inner_pending = Pending::default();
        let left_edge =
            child_style.left_padding + child_style.left_margin + child_style.left_border;
        if left_edge != 0.0 {
            inner.push(Token::Edge {
                style: child_style,
                width: left_edge,
            });
        }
        append_pseudo(
            walk,
            &child_style,
            &child_text,
            styles.before(node),
            styles.before_text(node),
            first,
            &mut inner,
            &mut inner_pending,
        );
        for child in current.children() {
            collect(
                walk,
                *child,
                &child_style,
                &child_text,
                first,
                &mut inner,
                &mut inner_pending,
            );
        }
        append_pseudo(
            walk,
            &child_style,
            &child_text,
            styles.after(node),
            styles.after_text(node),
            first,
            &mut inner,
            &mut inner_pending,
        );
        let right_edge =
            child_style.right_padding + child_style.right_margin + child_style.right_border;
        if right_edge != 0.0 {
            inner.push(Token::Edge {
                style: child_style,
                width: right_edge,
            });
        }
        inner_pending.flush_space(&child_style, &mut inner);
        if has_break(&inner) {
            flush(tokens);
            tokens.extend(inner);
        } else {
            flush(tokens);
            tokens.push(Token::Avoid(inner));
        }
        return;
    }
    let left_edge = child_style.left_padding + child_style.left_margin + child_style.left_border;
    if left_edge != 0.0 {
        pending.flush_space(style, tokens);
        tokens.push(Token::Edge {
            style: child_style,
            width: left_edge,
        });
    }
    append_pseudo(
        walk,
        &child_style,
        &child_text,
        styles.before(node),
        styles.before_text(node),
        first,
        tokens,
        pending,
    );
    for child in current.children() {
        collect(
            walk,
            *child,
            &child_style,
            &child_text,
            first,
            tokens,
            pending,
        );
    }
    append_pseudo(
        walk,
        &child_style,
        &child_text,
        styles.after(node),
        styles.after_text(node),
        first,
        tokens,
        pending,
    );
    let right_edge =
        child_style.right_padding + child_style.right_margin + child_style.right_border;
    if right_edge != 0.0 {
        pending.flush_space(&child_style, tokens);
        tokens.push(Token::Edge {
            style: child_style,
            width: right_edge,
        });
    }
}
