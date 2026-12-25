//! Recording of a laid-out page into a display list.
//!
//! The recorder reads the same layout facts as [`crate::canvas`] and follows
//! the same paint order for the canvas background, the propagated root and
//! body background, boxes, text runs, `background-clip: text` backgrounds and
//! gap rules. A box is recorded as one [`zip_gfx::BoxPaint`] layer stack, so
//! the CPU executor runs the same background, gradient, tile, image, border,
//! shadow and outline routines as the direct painter.
//!
//! Features that the command list does not express yet keep the direct painter
//! as fallback: a page with a transform, a filter, a `backdrop-filter`, a
//! `clip-path`, an overflow or corner clip inherited by a descendant, a mask,
//! a blend mode, group opacity below one or any SVG shape returns `None` from
//! [`record`].

use std::collections::HashMap;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_gfx::{
    Background as GfxBackground, BorderStyle as GfxBorderStyle, BoxPaint, BoxShadow as GfxShadow,
    Color, Command, CornerShape as GfxCornerShape, Decoration as GfxDecoration, DisplayList,
    GlyphRef, Gradient as GfxGradient, GradientStop as GfxStop, ImageQuad, ImageResource,
    ImageSampling, InlinePaint as GfxInlinePaint, Outline as GfxOutline, Rect, Rule as GfxRule,
    Shadow as GfxShadowCommand, TextRun as GfxTextRun, WideStop,
};
use zip_layout::{
    Background, BlendMode, BlockBox, BorderStyle, BoxShadow, Decoration, FilterOp, Gradient,
    ImageLayer, ImageRendering, InlinePaint, Layout, Outline, Rule, TextRun,
};

use crate::RgbaImage;

/// Records the display list of one laid-out page.
///
/// Returns `None` when the page uses a paint feature that the command list
/// cannot express yet, so the caller can use the direct painter instead.
/// `images` maps each URL of the layout to its decoded image; a URL without a
/// decoded image still gets a resource entry with a zero source size, so the
/// executor draws nothing for it.
#[must_use]
pub fn record(
    layout: &Layout,
    viewport: ViewportSize,
    images: &HashMap<String, Arc<RgbaImage>>,
) -> Option<DisplayList> {
    if !recordable(layout) {
        return None;
    }
    let mut list = DisplayList::new();
    for url in layout.image_urls() {
        let (width, height) = images
            .get(url)
            .map_or((0, 0), |image| (image.width(), image.height()));
        list.add_image(ImageResource {
            url: url.clone(),
            width,
            height,
        });
    }

    let canvas = Rect {
        x: 0.0,
        y: 0.0,
        width: viewport.width() as f32,
        height: viewport.height() as f32,
    };
    list.push(Command::FillRect {
        rect: canvas,
        radii: square(),
        color: Color::WHITE,
    });

    // CSS paints the background of the root element over the whole canvas.
    // With no root background, the body one reaches the canvas.
    let root_background = visible(
        layout
            .root()
            .filter(|root| !root.background_clip_text)
            .and_then(|root| root.background),
    );
    let body_background = visible(
        layout
            .body()
            .filter(|body| !body.background_clip_text)
            .and_then(|body| body.background),
    );
    if let Some(background) = root_background.or(body_background) {
        push_fill(&mut list, canvas, square(), background);
    }
    let root_gradient = layout
        .root()
        .filter(|root| !root.background_clip_text)
        .and_then(|root| root.gradient.map(|gradient| (gradient, root)));
    let body_gradient = layout
        .body()
        .filter(|body| !body.background_clip_text)
        .and_then(|body| body.gradient.map(|gradient| (gradient, body)));
    if let Some((gradient, source)) = root_gradient.or(body_gradient) {
        list.push(Command::Gradient {
            rect: canvas,
            line: box_rect(&source),
            radii: square(),
            corner_shape: GfxCornerShape::Round,
            gradient: gfx_gradient(&gradient),
        });
    }
    let root_image = layout
        .root()
        .filter(|root| !root.background_clip_text)
        .and_then(|root| root.background_image);
    let body_image = layout
        .body()
        .filter(|body| !body.background_clip_text)
        .and_then(|body| body.background_image);
    if let Some(layer) = root_image.or(body_image) {
        push_canvas_image(&mut list, &layer, canvas);
    }

    let children = layout.children();
    if let Some(body) = layout.body() {
        if root_background.is_some() || body.background_clip_text {
            push_box(&mut list, &body);
        } else {
            push_shadow(&mut list, &body);
        }
    }
    if let Some(root) = layout.root() {
        push_shadow(&mut list, &root);
    }

    let mut recessed = Vec::new();
    let mut raised = Vec::new();
    let mut in_flow = Vec::new();
    for (index, child) in children.iter().enumerate() {
        if child.z_index > 0 {
            raised.push(index);
        } else if child.z_index < 0 {
            recessed.push(index);
        } else {
            in_flow.push(index);
        }
    }
    let runs: Vec<TextRun> = layout.text().to_vec();
    let (negative, non_negative): (Vec<&TextRun>, Vec<&TextRun>) =
        runs.iter().partition(|run| run.z_index < 0);
    let (normal, mut positive): (Vec<&TextRun>, Vec<&TextRun>) =
        non_negative.into_iter().partition(|run| run.z_index <= 0);

    for index in &recessed {
        push_box(&mut list, &children[*index]);
    }
    push_text(&mut list, &negative);

    // Floats paint after the in-flow block boxes of their formatting context.
    // A float carries its descendants with it, after the float box itself.
    let mut float_boxes: Vec<BlockBox> = Vec::new();
    let mut blocks = Vec::new();
    let mut floats = Vec::new();
    let mut deferred = Vec::new();
    for index in in_flow {
        let block = &children[index];
        if block.positioned || block.stacking_context {
            deferred.push(index);
        } else if block.floating {
            float_boxes.push(*block);
            floats.push(index);
        } else if float_boxes.iter().any(|parent| {
            holds(parent, block)
                && (parent.x != block.x
                    || parent.y != block.y
                    || parent.width != block.width
                    || parent.height != block.height)
        }) {
            floats.push(index);
        } else {
            blocks.push(index);
        }
    }
    for index in blocks.into_iter().chain(floats).chain(deferred) {
        push_box(&mut list, &children[index]);
    }

    // The background of each `background-clip: text` box paints under its
    // glyphs through a separate layer.
    let mut boxes = Vec::new();
    if let Some(body) = layout.body() {
        boxes.push(body);
    }
    boxes.extend_from_slice(children);
    list.push(Command::ClipText {
        root: layout.root().map(|root| box_paint(&root)),
        boxes: boxes.iter().map(box_paint).collect(),
        runs: runs.iter().map(gfx_text_run).collect(),
    });

    push_text(&mut list, &normal);
    raised.sort_by_key(|index| children[*index].z_index);
    positive.sort_by_key(|run| run.z_index);
    let mut box_index = 0;
    let mut run_index = 0;
    while box_index < raised.len() || run_index < positive.len() {
        let next_z = match (raised.get(box_index), positive.get(run_index)) {
            (Some(index), Some(run)) => children[*index].z_index.min(run.z_index),
            (Some(index), None) => children[*index].z_index,
            (None, Some(run)) => run.z_index,
            (None, None) => break,
        };
        while box_index < raised.len() && children[raised[box_index]].z_index == next_z {
            push_box(&mut list, &children[raised[box_index]]);
            box_index += 1;
        }
        let start = run_index;
        while run_index < positive.len() && positive[run_index].z_index == next_z {
            run_index += 1;
        }
        if start < run_index {
            push_text(&mut list, &positive[start..run_index]);
        }
    }

    list.push(Command::Rules {
        rules: layout.rules().iter().map(gfx_rule).collect(),
    });
    Some(list)
}

/// Reports whether every box of the page stays inside the command list.
fn recordable(layout: &Layout) -> bool {
    if !layout.svg_shapes().is_empty() {
        return false;
    }
    let simple = |block: &BlockBox| {
        block.opacity >= 1.0
            && block.clip_path.is_none()
            && !block.clips
            && !block.clips_y
            && block.transform.is_none()
            && block.filter.iter().all(|op| matches!(op, FilterOp::None))
            && block
                .backdrop_filter
                .iter()
                .all(|op| matches!(op, FilterOp::None))
            && block.mask_gradient.is_none()
            && block.mask_layer.is_none()
            && block.blend_mode == BlendMode::Normal
            && block.svg_range.1 == 0
    };
    layout.root().as_ref().is_none_or(simple)
        && layout.body().as_ref().is_none_or(simple)
        && layout.children().iter().all(simple)
}

/// Reports whether a point of a box lies in the border box of an ancestor.
fn holds(ancestor: &BlockBox, block: &BlockBox) -> bool {
    let points = [
        (block.x, block.y),
        (block.x + block.width / 2.0, block.y + block.height / 2.0),
    ];
    points.iter().any(|&(x, y)| {
        x >= ancestor.x - 0.5
            && y >= ancestor.y - 0.5
            && x <= ancestor.x + ancestor.width + 0.5
            && y <= ancestor.y + ancestor.height + 0.5
    })
}

/// The square corner radii.
fn square() -> zip_gfx::CornerRadii {
    [[0.0; 2]; 4]
}

/// Converts one layout color to a display list color.
fn color(value: [u8; 4]) -> Color {
    Color::from_channels(value)
}

/// Returns the color when it paints something, so a transparent one is absent.
fn visible(color: Option<[u8; 4]>) -> Option<[u8; 4]> {
    color.filter(|color| color[3] > 0)
}

/// Pushes a filled rounded rectangle when the color is visible.
fn push_fill(list: &mut DisplayList, rect: Rect, radii: zip_gfx::CornerRadii, value: [u8; 4]) {
    if value[3] == 0 {
        return;
    }
    list.push(Command::FillRect {
        rect,
        radii,
        color: color(value),
    });
}

/// Converts one layout border style to a display list border style.
fn gfx_border_style(style: BorderStyle) -> GfxBorderStyle {
    match style {
        BorderStyle::None => GfxBorderStyle::None,
        BorderStyle::Solid => GfxBorderStyle::Solid,
        BorderStyle::Dashed => GfxBorderStyle::Dashed,
        BorderStyle::Dotted => GfxBorderStyle::Dotted,
        BorderStyle::Double => GfxBorderStyle::Double,
        BorderStyle::Groove => GfxBorderStyle::Groove,
        BorderStyle::Ridge => GfxBorderStyle::Ridge,
        BorderStyle::Inset => GfxBorderStyle::Inset,
        BorderStyle::Outset => GfxBorderStyle::Outset,
    }
}

/// Converts one layout corner shape to a display list corner shape.
fn gfx_corner_shape(shape: zip_layout::CornerShape) -> GfxCornerShape {
    match shape {
        zip_layout::CornerShape::Round => GfxCornerShape::Round,
        zip_layout::CornerShape::Bevel => GfxCornerShape::Bevel,
        zip_layout::CornerShape::Scoop => GfxCornerShape::Scoop,
        zip_layout::CornerShape::Notch => GfxCornerShape::Notch,
        zip_layout::CornerShape::Square => GfxCornerShape::Square,
        zip_layout::CornerShape::Squircle => GfxCornerShape::Squircle,
    }
}

/// Records one gradient with its interpolation space, hue method and
/// wide-gamut stops.
fn gfx_gradient(gradient: &Gradient) -> GfxGradient {
    GfxGradient {
        angle_deg: gradient.angle_deg,
        stops: gradient
            .stops()
            .iter()
            .map(|stop| GfxStop {
                offset: stop.position,
                color: color(stop.color),
                wide: stop.wide_channels().map(|wide| WideStop {
                    space: wide.space,
                    channels: wide.channels,
                    alpha: wide.alpha,
                }),
            })
            .collect(),
        radial: gradient.radial_geometry().map(|radial| {
            [
                radial.center_x,
                radial.center_y,
                radial.radius_x,
                radial.radius_y,
            ]
        }),
        conic_center: gradient.conic_center().map(|(x, y)| [x, y]),
        conic: gradient.is_conic(),
        repeating: gradient.is_repeating(),
        interpolation: gradient.interpolation(),
        hue_method: gradient.hue_method(),
    }
}

/// Records one repeated background layer.
fn gfx_background(layer: Background) -> GfxBackground {
    GfxBackground {
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
        repeat_x: layer.repeat_x,
        repeat_y: layer.repeat_y,
        clip: layer.clip,
    }
}

/// Maps image rendering to a display list sampling mode.
fn sampling(layer: &ImageLayer) -> ImageSampling {
    match layer.image_rendering {
        ImageRendering::Auto => ImageSampling::Linear,
        ImageRendering::Pixelated => ImageSampling::Nearest,
    }
}

/// Records one image layer.
fn gfx_image_layer(layer: &ImageLayer) -> zip_gfx::ImageLayer {
    zip_gfx::ImageLayer {
        resource: layer.resource,
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
        repeat_x: layer.repeat_x,
        repeat_y: layer.repeat_y,
        clip: layer.clip,
        frame: layer.frame,
        radius: layer.radius,
        corner_shape: gfx_corner_shape(layer.corner_shape),
        sampling: sampling(layer),
    }
}

/// Records one shadow.
fn gfx_shadow(shadow: &BoxShadow) -> GfxShadow {
    GfxShadow {
        x: shadow.x,
        y: shadow.y,
        blur: shadow.blur,
        spread: shadow.spread,
        color: color(shadow.color),
    }
}

/// Records one outline.
fn gfx_outline(outline: &Outline) -> GfxOutline {
    GfxOutline {
        width: outline.width,
        offset: outline.offset,
        color: color(outline.color),
        style: gfx_border_style(outline.style),
    }
}

/// Records every painted layer of one box.
fn box_paint(block: &BlockBox) -> BoxPaint {
    BoxPaint {
        rect: box_rect(block),
        background: block.background.map(color),
        border_width: block.border_width,
        border_color: block.border_color.map(color),
        border_style: gfx_border_style(block.border_style),
        border_radius: block.border_radius,
        border_radii: block.border_radii,
        corner_shape: gfx_corner_shape(block.corner_shape),
        gradient: block.gradient.map(|gradient| gfx_gradient(&gradient)),
        gradient2: block.gradient2.map(|gradient| gfx_gradient(&gradient)),
        layer: block.layer.map(gfx_background),
        layer2: block.layer2.map(gfx_background),
        background_clip_text: block.background_clip_text,
        shadow: block.shadow.as_ref().map(gfx_shadow),
        outline: block.outline.as_ref().map(gfx_outline),
        clip: block.clip,
        border_left: block
            .border_left
            .map(|(width, channels)| (width, Color::from_channels(channels))),
        border_right: block
            .border_right
            .map(|(width, channels)| (width, Color::from_channels(channels))),
        border_top: block
            .border_top
            .map(|(width, channels)| (width, Color::from_channels(channels))),
        border_bottom: block
            .border_bottom
            .map(|(width, channels)| (width, Color::from_channels(channels))),
        background_image: block.background_image.as_ref().map(gfx_image_layer),
        background_image2: block.background_image2.as_ref().map(gfx_image_layer),
        content_image: block.content_image.as_ref().map(gfx_image_layer),
    }
}

/// Returns the border box of one block.
fn box_rect(block: &BlockBox) -> Rect {
    Rect {
        x: block.x,
        y: block.y,
        width: block.width,
        height: block.height,
    }
}

/// Records one box as a layer stack.
fn push_box(list: &mut DisplayList, block: &BlockBox) {
    list.push(Command::Box {
        paint: box_paint(block),
    });
}

/// Records the shadow of a box whose background propagated to the canvas.
fn push_shadow(list: &mut DisplayList, block: &BlockBox) {
    let Some(shadow) = block.shadow.as_ref() else {
        return;
    };
    let frame = crate::rect::Rect::of_box(block).clip(block.clip);
    let rect = Rect {
        x: frame.x as f32,
        y: frame.y as f32,
        width: frame.width as f32,
        height: frame.height as f32,
    };
    list.push(Command::Shadow {
        shadow: GfxShadowCommand {
            rect,
            radius: frame.radius(block.border_radius),
            corner_shape: gfx_corner_shape(block.corner_shape),
            offset: [shadow.x, shadow.y],
            blur: shadow.blur,
            spread: shadow.spread,
            color: color(shadow.color),
        },
    });
}

/// Records an image layer painted over the whole canvas.
fn push_canvas_image(list: &mut DisplayList, layer: &ImageLayer, canvas: Rect) {
    list.push(Command::Image {
        image: ImageQuad {
            resource: layer.resource,
            rect: Rect {
                x: layer.x,
                y: layer.y,
                width: layer.width,
                height: layer.height,
            },
            clip: canvas,
            frame: canvas,
            radii: square(),
            sampling: sampling(layer),
            repeat: [layer.repeat_x, layer.repeat_y],
        },
    });
}

/// Records one batch of text runs.
fn push_text(list: &mut DisplayList, runs: &[&TextRun]) {
    if runs.is_empty() {
        return;
    }
    list.push(Command::Text {
        runs: runs.iter().map(|run| gfx_text_run(run)).collect(),
    });
}

/// Records one text run.
fn gfx_text_run(run: &TextRun) -> GfxTextRun {
    GfxTextRun {
        rect: Rect {
            x: run.x,
            y: run.y,
            width: run.width,
            height: run.height,
        },
        glyph: run.glyph.map(|glyph| GlyphRef {
            character: glyph.character,
            font: glyph.font,
        }),
        color: color(run.color),
        decoration: run.decoration.as_ref().map(gfx_decoration),
        clip: run.clip,
        paint: run.paint.as_ref().map(gfx_inline_paint),
        z_index: run.z_index,
        owner: run.owner,
    }
}

/// Records the decoration lines of one run.
fn gfx_decoration(decoration: &Decoration) -> GfxDecoration {
    GfxDecoration {
        underline: decoration.underline,
        overline: decoration.overline,
        line_through: decoration.line_through,
        color: color(decoration.color),
        thickness: decoration.thickness,
        offset: decoration.offset,
        inset: decoration.inset,
    }
}

/// Records the inline background and border of one run.
fn gfx_inline_paint(paint: &InlinePaint) -> GfxInlinePaint {
    GfxInlinePaint {
        background: paint.background.map(color),
        border_widths: paint.border_widths,
        border_colors: paint
            .border_colors
            .map(|side| side.map(Color::from_channels)),
        border_styles: paint.border_styles.map(gfx_border_style),
        padding: paint.padding,
        owner: paint.owner,
        outline: paint.outline.as_ref().map(gfx_outline),
    }
}

/// Records one gap rule.
fn gfx_rule(rule: &Rule) -> GfxRule {
    GfxRule {
        x: rule.x,
        y: rule.y,
        width: rule.width,
        height: rule.height,
        horizontal: rule.horizontal,
        line_width: rule.line_width,
        color: color(rule.color),
        style: gfx_border_style(rule.style),
    }
}
