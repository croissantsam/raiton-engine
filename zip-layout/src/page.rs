//! The page layout entry points.
//!
//! [`layout_page`] lays out one document, and the root `html` box and the
//! document lookups live in `root.rs`.

mod root;

pub use root::ImageSize;
use root::{find_body, find_element, html_box, restrict_body_clip, style_texts};

use crate::*;
use std::collections::HashMap;
use zip_base::ViewportSize;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles, PropertyId, StyleSheet};

/// Lays out one document for a viewport.
///
/// The `body` element is a block box. A declared pixel length wins over the
/// user agent default, and an 8 pixel margin insets the box when the cascade
/// declares no margin. Each block child starts below the box before it, inside
/// the content box of its parent, and the first child margin collapses with the
/// body top margin when the body has no border and no top padding.
#[must_use]
pub fn layout_page(document: &Document, viewport: ViewportSize, fonts: &FontSet) -> Layout {
    let image_sizes = HashMap::new();
    layout_page_with_images(document, viewport, fonts, &image_sizes)
}

/// Lays out one document with the sizes of its decoded image resources.
///
/// The map keys are the image URLs as written in the document and its style
/// sheets. An image whose URL is absent keeps no content and no background
/// tile, which is what a load failure paints.
#[must_use]
pub fn layout_page_with_images(
    document: &Document,
    viewport: ViewportSize,
    fonts: &FontSet,
    image_sizes: &HashMap<String, ImageSize>,
) -> Layout {
    layout_page_with_animations(
        document,
        viewport,
        fonts,
        image_sizes,
        &SvgAnimations::default(),
    )
}

/// Lays out one document with the sizes of its decoded image resources and
/// the animated SVG presentation values computed by the script realm.
#[must_use]
pub fn layout_page_with_animations(
    document: &Document,
    viewport: ViewportSize,
    fonts: &FontSet,
    image_sizes: &HashMap<String, ImageSize>,
    animations: &SvgAnimations,
) -> Layout {
    svg::with_animations(animations, || {
        layout_page_body(document, viewport, fonts, image_sizes)
    })
}

/// Lays out the document with the active animated values of this thread.
fn layout_page_body(
    document: &Document,
    viewport: ViewportSize,
    fonts: &FontSet,
    image_sizes: &HashMap<String, ImageSize>,
) -> Layout {
    if let Some(shapes) = svg::layout_svg_document(document, viewport, image_sizes) {
        let mut image_urls = Vec::new();
        collect_svg_image_urls(&shapes, &mut image_urls);
        return Layout {
            svg: shapes,
            image_urls,
            ..Layout::default()
        };
    }
    let Some(body) = find_body(document) else {
        return Layout::default();
    };

    let texts = style_texts(document);
    let media_size = meta_viewport(document, viewport)
        .unwrap_or((viewport.width() as f32, viewport.height() as f32));
    let sheets: Vec<StyleSheet<'_>> = texts
        .iter()
        .filter_map(|text| {
            StyleSheet::parse_with_viewport(text.as_str(), media_size.0, media_size.1).ok()
        })
        .collect();
    let borrowed: Vec<&StyleSheet<'_>> = sheets.iter().collect();
    let styles = ComputedStyles::compute(document, &borrowed);

    let body_style = styles.get(body);
    let display = |style: Option<&ComputedStyle<'_>>| {
        style
            .map(|style| style.get(PropertyId::Display).trim().to_ascii_lowercase())
            .unwrap_or_default()
    };
    let html = find_element(document, "html");
    let html_style = html.and_then(|node| styles.get(node));
    if display(body_style) == "none" || display(html_style) == "none" {
        return Layout::default();
    }
    let body_contents = display(body_style) == "contents";
    let viewport_width = viewport.width() as f32;
    let viewport_height = viewport.height() as f32;
    let mut metrics = horizontal_in(body_style, viewport_width, BODY_MARGIN, Some(viewport));
    let margin_top = body_outer_top_margin(document, body, &styles, viewport_width);
    let body_height = used_height_in(body_style, Some(viewport_height), Some(viewport));
    // A vertical writing mode body takes the block size of its inline content
    // as its automatic width, the same rule as any block box in a vertical
    // writing mode.
    let body_vertical = body_style.is_some_and(|style| {
        let mode = style.get(PropertyId::WritingMode).trim();
        mode.eq_ignore_ascii_case("vertical-rl")
            || mode.eq_ignore_ascii_case("vertical-lr")
            || mode.eq_ignore_ascii_case("sideways-rl")
            || mode.eq_ignore_ascii_case("sideways-lr")
    });
    if body_vertical
        && !body_contents
        && matches!(
            length(body_style, PropertyId::Width),
            Some(Length::Auto) | None
        )
        && crate::flow::inline_blocks::children(document, &styles, body).is_empty()
    {
        metrics.content_width =
            text::vertical_content_width(document, &styles, body, viewport_width, fonts).max(0.0);
        metrics.margin_left = match length(body_style, PropertyId::MarginLeft) {
            Some(Length::Auto) | None => BODY_MARGIN,
            Some(_) => {
                length_px(body_style, PropertyId::MarginLeft, viewport_width).unwrap_or(BODY_MARGIN)
            }
        };
    }

    let collapse_first = metrics.border_top == 0.0 && metrics.padding_top == 0.0;
    // An absolutely positioned descendant places itself against the body
    // padding box when the body is positioned, and against the viewport
    // otherwise.
    let containing = match scheme(body_style) {
        Scheme::Flow => Containing {
            x: 0.0,
            y: 0.0,
            width: viewport_width,
            height: Some(viewport_height),
            owner: ContainingBlock::Viewport,
        },
        Scheme::Relative | Scheme::Absolute => Containing {
            x: metrics.margin_left + metrics.border_left,
            y: margin_top + metrics.border_top,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: None,
            owner: ContainingBlock::Viewport,
        },
    };
    let mut children = Vec::new();
    let content = ContentRect {
        x: metrics.margin_left + metrics.border_left + metrics.padding_left,
        y: margin_top + metrics.border_top + metrics.padding_top,
        width: metrics.content_width,
        height: body_height,
    };
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut image_urls = Vec::new();
    let mut svg_shapes = Vec::new();
    let has_grid = {
        let mut stack = vec![document.root()];
        let mut found = false;
        while let Some(node) = stack.pop() {
            if grid::is_grid(styles.get(node)) {
                found = true;
                break;
            }
            if let Some(current) = document.node(node) {
                stack.extend(current.children().iter().copied());
            }
        }
        found
    };
    let has_multicol = texts.iter().any(|text| {
        let text = text.to_ascii_lowercase();
        text.contains("column-count") || text.contains("column-width") || text.contains("columns:")
    });
    // The inline content of the body follows its block children. A page that
    // mixes the two keeps the text after the blocks, which is exact only when
    // a block starts every content group.
    let (children_height, text_height) = {
        let mut flow = Flow {
            boxes: &mut children,
            runs: &mut runs,
            rules: &mut rules,
            side_borders: !has_grid && !has_multicol,
            defer_absolute: true,
            viewport,
            fonts,
            image_sizes,
            image_urls: &mut image_urls,
            svg: &mut svg_shapes,
            clamp: ClampFlow::default(),
            static_positions: Vec::new(),
        };
        let before_only = styles
            .before_text(body)
            .is_some_and(|text| !text.is_empty())
            && !styles.after_text(body).is_some_and(|text| !text.is_empty());
        let empty = float::Floats::new();
        let mut before_height = 0.0;
        let mut child_content = content;
        if before_only {
            before_height = text::layout_inline_in(
                text::InlineContent {
                    document,
                    styles: &styles,
                    node: body,
                    x: content.x,
                    y: content.y,
                    width: content.width,
                    fonts: flow.fonts,
                    images: Some(flow.image_sizes),
                },
                containing,
                &empty,
                &empty,
                None,
                &mut flow,
            );
            child_content.y += before_height;
        }
        let children_height = layout_children(
            document,
            body,
            &styles,
            child_content,
            collapse_first && !before_only,
            containing,
            &mut flow,
        );
        let text_height = if before_only {
            before_height
        } else {
            text::layout_inline_in(
                text::InlineContent {
                    document,
                    styles: &styles,
                    node: body,
                    x: content.x,
                    y: content.y + before_height + children_height,
                    width: content.width,
                    fonts: flow.fonts,
                    images: Some(flow.image_sizes),
                },
                containing,
                &empty,
                &empty,
                None,
                &mut flow,
            )
        };
        (children_height, text_height)
    };
    let content_height = body_height.unwrap_or(children_height + text_height);

    let box_width = metrics.content_width + metrics.horizontal_edges();
    let box_height = content_height + metrics.vertical_edges();
    let body_frame = [
        metrics.margin_left,
        margin_top,
        metrics.margin_left + box_width,
        margin_top + box_height,
    ];
    let body_radius = radius(body_style, box_width, box_height);
    let body_shape = corner_shape(body_style);
    let body_background_image = if body_contents {
        None
    } else {
        background_layer(
            body_style,
            crate::image::BackgroundLayer {
                image: PropertyId::BackgroundImage,
                repeat: PropertyId::BackgroundRepeat,
                position: PropertyId::BackgroundPosition,
                size: PropertyId::BackgroundSize,
                clip: PropertyId::BackgroundClip,
                origin: PropertyId::BackgroundOrigin,
                attachment: Some(PropertyId::BackgroundAttachment),
                x: metrics.margin_left,
                y: margin_top,
                width: box_width,
                height: box_height,
                frame: body_frame,
                radius: body_radius,
                corner_shape: body_shape,
            },
            image_sizes,
            &mut image_urls,
        )
    };
    let body_background_image2 = if body_contents {
        None
    } else {
        background_layer(
            body_style,
            crate::image::BackgroundLayer {
                image: PropertyId::BackgroundImage2,
                repeat: PropertyId::BackgroundRepeat2,
                position: PropertyId::BackgroundPosition2,
                size: PropertyId::BackgroundSize2,
                clip: PropertyId::BackgroundClip2,
                origin: PropertyId::BackgroundOrigin2,
                attachment: Some(PropertyId::BackgroundAttachment2),
                x: metrics.margin_left,
                y: margin_top,
                width: box_width,
                height: box_height,
                frame: body_frame,
                radius: body_radius,
                corner_shape: body_shape,
            },
            image_sizes,
            &mut image_urls,
        )
    };
    let uniform = uniform_border(body_style);
    let border_width = uniform.map_or(0.0, |(width, _, _)| width);
    let border_color = uniform.map(|(_, color, _)| color);
    let border_style = uniform.map_or(BorderStyle::None, |(_, _, kind)| kind);
    let body_sides = border_sides(body_style);
    let body_side_slot = |index: usize| {
        if uniform.is_some() {
            return None;
        }
        let side = body_sides[index];
        (side.width > 0.0)
            .then(|| side.color.map(|color| (side.width, color)))
            .flatten()
    };
    let body_border_left = body_side_slot(3);
    let body_border_right = body_side_slot(1);
    let body_border_top = body_side_slot(0);
    let body_border_bottom = body_side_slot(2);
    // `overflow` of the body propagates to the viewport when the root element
    // keeps `overflow: visible` and neither element has paint containment;
    // the body box itself then does not clip.
    let paints_contained = |style: Option<&ComputedStyle<'_>>| {
        style.is_some_and(|style| {
            style
                .get(PropertyId::Contain)
                .split(|c: char| c.is_whitespace() || c == ',')
                .any(|word| {
                    word.eq_ignore_ascii_case("paint")
                        || word.eq_ignore_ascii_case("layout")
                        || word.eq_ignore_ascii_case("strict")
                        || word.eq_ignore_ascii_case("content")
                })
        })
    };
    let propagates_body_overflow = !clips(html_style)
        && !clips_y(html_style)
        && !paints_contained(html_style)
        && !paints_contained(body_style);
    let body_box = BlockBox {
        node: Some(body),
        x: metrics.margin_left,
        y: margin_top,
        width: box_width,
        height: box_height,
        floating: false,
        background: if body_contents {
            None
        } else {
            background(body_style)
        },
        border_width,
        border_color,
        border_style,
        border_radius: radius(body_style, box_width, box_height),
        corner_shape: corner_shape(body_style),
        border_radii: border_radii(body_style, box_width, box_height),
        filter: filter_ops(body_style, PropertyId::Filter),
        backdrop_filter: filter_ops(body_style, PropertyId::BackdropFilter),
        blend_mode: blend_mode(body_style),
        opacity: opacity(body_style),
        transform_box: transform_box(body_style),
        mask_gradient: mask_gradient(body_style, box_width, box_height),
        mask_layer: None,
        mask_luminance: false,
        clip_path: clip_path(body_style, box_width, box_height),
        gradient: if body_contents {
            None
        } else {
            gradient(body_style, box_width, box_height)
        },
        gradient2: if body_contents {
            None
        } else {
            gradient2(body_style, box_width, box_height)
        },
        layer: if body_contents {
            None
        } else {
            layer(
                body_style,
                metrics.margin_left,
                margin_top,
                box_width,
                box_height,
            )
        },
        layer2: if body_contents {
            None
        } else {
            layer2(
                body_style,
                metrics.margin_left,
                margin_top,
                box_width,
                box_height,
            )
        },
        background_clip_text: background_clip_text(body_style),
        shadow: shadow::box_shadow(body_style),
        outline: shadow::outline(body_style),
        clip: None,
        clips: !propagates_body_overflow && clips(body_style),
        clips_y: !propagates_body_overflow && clips_y(body_style),
        transform: transform(
            body_style,
            Place {
                x: metrics.margin_left,
                y: margin_top,
                width: box_width,
                height: box_height,
                font: body_style.map_or(16.0, font_size_px),
                containing: Some([0.0, 0.0, viewport_width, viewport_height]),
            },
        ),
        z_index: z_index(body_style),
        transformed_ancestor: false,
        positioned: false,
        stacking_context: false,
        svg_range: (0, 0),
        containing_block: ContainingBlock::Flow,
        overflow_clip: None,
        border_left: body_border_left,
        border_right: body_border_right,
        border_top: body_border_top,
        border_bottom: body_border_bottom,
        background_image: body_background_image,
        background_image2: body_background_image2,
        content_image: None,
    };

    let root = html.map(|root| {
        html_box(
            root,
            styles.get(root),
            viewport,
            body_box,
            image_sizes,
            &mut image_urls,
        )
    });

    restrict_body_clip(&body_box, &mut children, &mut runs);
    clip::apply(&mut children, &mut runs);

    collect_svg_image_urls(&svg_shapes, &mut image_urls);
    Layout {
        root,
        body: Some(body_box),
        children,
        text: runs,
        rules,
        svg: svg_shapes,
        image_urls,
    }
}

/// Adds the URLs of the embedded images of SVG shapes to one URL list.
fn collect_svg_image_urls(shapes: &[SvgShape], urls: &mut Vec<String>) {
    for shape in shapes {
        if let Some(image) = &shape.image
            && !urls.iter().any(|url| url == &image.url)
        {
            urls.push(image.url.clone());
        }
    }
}

/// Reads the CSS pixel size of the media query viewport from a
/// `<meta name="viewport">` element.
///
/// `width` and `height` take a positive number or `device-width` /
/// `device-height`, which are the layout viewport size of `viewport`. A
/// numeric `width` sets both extents, as before; a `height` alone keeps the
/// layout width.
fn meta_viewport(document: &Document, viewport: ViewportSize) -> Option<(f32, f32)> {
    let device_width = viewport.width() as f32;
    let device_height = viewport.height() as f32;
    let mut pending = vec![document.root()];
    while let Some(node) = pending.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let Some(element) = current.as_element()
            && element.qualified_name().eq_ignore_ascii_case("meta")
        {
            let mut name = None;
            let mut content = None;
            for attribute in element.attributes() {
                if attribute.name().eq_ignore_ascii_case("name") {
                    name = Some(attribute.value().to_ascii_lowercase());
                } else if attribute.name().eq_ignore_ascii_case("content") {
                    content = Some(attribute.value().to_ascii_lowercase());
                }
            }
            if name.as_deref() == Some("viewport")
                && let Some(content) = content
            {
                let mut width = None;
                let mut height = None;
                for part in content.split([',', ';']) {
                    let part = part.trim();
                    let (key, value) = match part.split_once('=') {
                        Some(pair) => (pair.0.trim(), pair.1.trim()),
                        None => continue,
                    };
                    let positive = value.parse::<f32>().ok().filter(|value| *value > 0.0);
                    match key {
                        "width" if value == "device-width" => width = Some(device_width),
                        "width" => width = positive,
                        "height" if value == "device-height" => height = Some(device_height),
                        "height" => height = positive,
                        _ => {}
                    }
                }
                if width.is_some() || height.is_some() {
                    let media_width = width.or_else(|| height.map(|_| device_width))?;
                    return Some((media_width, height.unwrap_or(media_width)));
                }
            }
        }
        for child in current.children().iter().rev() {
            pending.push(*child);
        }
    }
    None
}
