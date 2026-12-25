//! CPU execution of a display list.
//!
//! This is the reference executor for [`crate::record`]. It rebuilds the
//! layout paint structures from the recorded data and calls the same pixel
//! routines as the direct painter, so a recorded page paints the same pixels.

use std::collections::HashMap;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_gfx::{
    Background as GfxBackground, BorderStyle as GfxBorderStyle, BoxPaint, BoxShadow as GfxShadow,
    Color, Command, CornerShape as GfxCornerShape, Decoration as GfxDecoration, DisplayList,
    Gradient as GfxGradient, ImageLayer as GfxImageLayer, ImageSampling, InlinePaint as GfxInline,
    Outline as GfxOutline, Rect as GfxRect, Rule as GfxRule, TextRun as GfxTextRun,
};
use zip_layout::{
    Background, BlendMode, BlockBox, BorderStyle, BoxShadow, ContainingBlock, CornerShape,
    Decoration, FilterOp, Gradient, GradientStop, ImageLayer, ImageRendering, InlinePaint, Outline,
    Radial, Rule, TextRun, TransformBox, WideChannels,
};

use crate::RgbaImage;
use crate::asset::{self, Assets};
use crate::rect::{self, Rect};
use crate::{border, box_layers, clip_text, gap, gradient, shadow, svg, text};

/// Paints a recorded display list into a new image with the CPU routines.
///
/// `images` maps each image URL of the list to its decoded pixels. Returns
/// `None` when the viewport has a zero side or the buffer does not fit in
/// memory.
#[must_use]
pub fn paint_display_list(
    list: &DisplayList,
    viewport: ViewportSize,
    fonts: &zip_layout::FontSet,
    images: &HashMap<String, Arc<RgbaImage>>,
) -> Option<RgbaImage> {
    let mut image = RgbaImage::filled(viewport.width(), viewport.height(), [0, 0, 0, 0])?;
    let urls: Vec<String> = list
        .images()
        .iter()
        .map(|resource| resource.url.clone())
        .collect();
    let assets = Assets {
        urls: &urls,
        images,
    };
    for command in list.commands() {
        match command {
            Command::FillRect { rect, radii, color } => {
                let frame = device_rect(*rect);
                rect::fill_radii(
                    &mut image,
                    frame,
                    frame,
                    color.channels(),
                    *radii,
                    CornerShape::Round,
                );
            }
            Command::Border {
                frame,
                border: stroke,
                radii,
            } => {
                let style = layout_border_style(stroke.styles[0]);
                border::paint_radii(
                    &mut image,
                    device_rect(*frame),
                    stroke.widths[0],
                    stroke.color.channels(),
                    style,
                    *radii,
                    CornerShape::Round,
                );
            }
            Command::Gradient {
                rect,
                line,
                radii,
                corner_shape,
                gradient,
            } => {
                let gradient = layout_gradient(gradient);
                gradient::paint_in_radii(
                    &mut image,
                    device_rect(*rect),
                    device_rect(*line),
                    &gradient,
                    *radii,
                    layout_corner_shape(*corner_shape),
                );
            }
            Command::Image { image: quad } => {
                let layer = ImageLayer {
                    resource: quad.resource,
                    x: quad.rect.x,
                    y: quad.rect.y,
                    width: quad.rect.width,
                    height: quad.rect.height,
                    repeat_x: quad.repeat[0],
                    repeat_y: quad.repeat[1],
                    clip: [
                        quad.clip.x,
                        quad.clip.y,
                        quad.clip.right(),
                        quad.clip.bottom(),
                    ],
                    frame: [
                        quad.frame.x,
                        quad.frame.y,
                        quad.frame.right(),
                        quad.frame.bottom(),
                    ],
                    radius: quad.radii[0][0],
                    corner_shape: CornerShape::Round,
                    image_rendering: match quad.sampling {
                        ImageSampling::Nearest => ImageRendering::Pixelated,
                        ImageSampling::Linear => ImageRendering::Auto,
                    },
                };
                asset::paint(&mut image, &layer, &assets, None);
            }
            Command::Shadow { shadow } => {
                let cast = BoxShadow {
                    x: shadow.offset[0],
                    y: shadow.offset[1],
                    blur: shadow.blur,
                    spread: shadow.spread,
                    color: shadow.color.channels(),
                };
                shadow::paint(
                    &mut image,
                    device_rect(shadow.rect),
                    shadow.radius,
                    &cast,
                    layout_corner_shape(shadow.corner_shape),
                );
            }
            Command::Box { paint } => {
                let block = layout_block(paint);
                box_layers::paint_box(&mut image, &block, &assets, None);
            }
            Command::ClipText { root, boxes, runs } => {
                let root = root.as_ref().map(layout_block);
                let boxes: Vec<BlockBox> = boxes.iter().map(layout_block).collect();
                let runs: Vec<TextRun> = runs.iter().map(layout_text_run).collect();
                clip_text::paint_clip_text(&mut image, &runs, &boxes, root, &assets);
            }
            Command::Text { runs } => {
                let runs: Vec<TextRun> = runs.iter().map(layout_text_run).collect();
                text::paint(&mut image, &runs, fonts);
            }
            Command::Rules { rules } => {
                let rules: Vec<Rule> = rules.iter().map(layout_rule).collect();
                gap::paint_rules(&mut image, &rules);
            }
            Command::Path { path } => {
                let shape = zip_layout::SvgShape {
                    subpaths: path.subpaths.clone(),
                    closed: path.closed.clone(),
                    fill: path.fill.map(Color::channels),
                    stroke: path.stroke.map(Color::channels),
                    stroke_width: path.stroke_width,
                    ..zip_layout::SvgShape::default()
                };
                svg::paint(&mut image, std::slice::from_ref(&shape), fonts, &assets);
            }
            Command::PushClip { .. }
            | Command::PopClip
            | Command::PushTransform { .. }
            | Command::PopTransform => {}
        }
    }
    Some(image)
}

/// Converts a display list rectangle to a device pixel rectangle.
fn device_rect(rect: GfxRect) -> Rect {
    Rect {
        x: rect.x.round() as i32,
        y: rect.y.round() as i32,
        width: rect.width.max(0.0).round() as u32,
        height: rect.height.max(0.0).round() as u32,
    }
}

/// Converts a display list corner shape to a layout corner shape.
fn layout_corner_shape(shape: GfxCornerShape) -> CornerShape {
    match shape {
        GfxCornerShape::Round => CornerShape::Round,
        GfxCornerShape::Bevel => CornerShape::Bevel,
        GfxCornerShape::Scoop => CornerShape::Scoop,
        GfxCornerShape::Notch => CornerShape::Notch,
        GfxCornerShape::Square => CornerShape::Square,
        GfxCornerShape::Squircle => CornerShape::Squircle,
    }
}

/// Converts a display list border style to a layout border style.
fn layout_border_style(style: GfxBorderStyle) -> BorderStyle {
    match style {
        GfxBorderStyle::None => BorderStyle::None,
        GfxBorderStyle::Solid => BorderStyle::Solid,
        GfxBorderStyle::Dashed => BorderStyle::Dashed,
        GfxBorderStyle::Dotted => BorderStyle::Dotted,
        GfxBorderStyle::Double => BorderStyle::Double,
        GfxBorderStyle::Groove => BorderStyle::Groove,
        GfxBorderStyle::Ridge => BorderStyle::Ridge,
        GfxBorderStyle::Inset => BorderStyle::Inset,
        GfxBorderStyle::Outset => BorderStyle::Outset,
    }
}

/// Rebuilds a layout gradient from its recorded parts.
fn layout_gradient(gradient: &GfxGradient) -> Gradient {
    let stops: Vec<GradientStop> = gradient
        .stops
        .iter()
        .map(|stop| {
            let wide = stop.wide.map(|wide| WideChannels {
                space: wide.space,
                channels: wide.channels,
                alpha: wide.alpha,
            });
            GradientStop::with_wide_channels(stop.offset, stop.color.channels(), wide)
        })
        .collect();
    let radial = gradient.radial.map(|radial| Radial {
        center_x: radial[0],
        center_y: radial[1],
        radius_x: radial[2],
        radius_y: radial[3],
    });
    Gradient::from_parts(
        gradient.angle_deg,
        radial,
        gradient.conic,
        gradient.conic_center,
        gradient.repeating,
        &stops,
        gradient.interpolation,
        gradient.hue_method,
    )
}

/// Rebuilds one repeated background layer.
fn layout_background(layer: GfxBackground) -> Background {
    Background {
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
        repeat_x: layer.repeat_x,
        repeat_y: layer.repeat_y,
        clip: layer.clip,
    }
}

/// Rebuilds one image layer.
fn layout_image_layer(layer: &GfxImageLayer) -> ImageLayer {
    ImageLayer {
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
        corner_shape: layout_corner_shape(layer.corner_shape),
        image_rendering: match layer.sampling {
            ImageSampling::Nearest => ImageRendering::Pixelated,
            ImageSampling::Linear => ImageRendering::Auto,
        },
    }
}

/// Rebuilds one shadow.
fn layout_shadow(shadow: &GfxShadow) -> BoxShadow {
    BoxShadow {
        x: shadow.x,
        y: shadow.y,
        blur: shadow.blur,
        spread: shadow.spread,
        color: shadow.color.channels(),
    }
}

/// Rebuilds one outline.
fn layout_outline(outline: &GfxOutline) -> Outline {
    Outline {
        width: outline.width,
        offset: outline.offset,
        color: outline.color.channels(),
        style: layout_border_style(outline.style),
    }
}

/// Rebuilds one box layer stack as a layout block box.
///
/// The fields that select the direct painter's group features stay neutral:
/// a recorded page carries no transform, filter, mask, blend or clip path.
fn layout_block(paint: &BoxPaint) -> BlockBox {
    BlockBox {
        node: None,
        x: paint.rect.x,
        y: paint.rect.y,
        width: paint.rect.width,
        height: paint.rect.height,
        floating: false,
        background: paint.background.map(Color::channels),
        border_width: paint.border_width,
        border_color: paint.border_color.map(Color::channels),
        border_style: layout_border_style(paint.border_style),
        border_radius: paint.border_radius,
        corner_shape: layout_corner_shape(paint.corner_shape),
        border_radii: paint.border_radii,
        filter: [FilterOp::None; 4],
        backdrop_filter: [FilterOp::None; 4],
        blend_mode: BlendMode::Normal,
        opacity: 1.0,
        transform_box: TransformBox::ViewBox,
        mask_gradient: None,
        mask_layer: None,
        mask_luminance: false,
        clip_path: None,
        gradient: paint.gradient.as_ref().map(layout_gradient),
        gradient2: paint.gradient2.as_ref().map(layout_gradient),
        layer: paint.layer.map(layout_background),
        layer2: paint.layer2.map(layout_background),
        background_clip_text: paint.background_clip_text,
        shadow: paint.shadow.as_ref().map(layout_shadow),
        outline: paint.outline.as_ref().map(layout_outline),
        clip: paint.clip,
        clips: false,
        clips_y: false,
        transform: None,
        z_index: 0,
        transformed_ancestor: false,
        positioned: false,
        stacking_context: false,
        svg_range: (0, 0),
        containing_block: ContainingBlock::Flow,
        overflow_clip: None,
        border_left: paint
            .border_left
            .map(|(width, color)| (width, color.channels())),
        border_right: paint
            .border_right
            .map(|(width, color)| (width, color.channels())),
        border_top: paint
            .border_top
            .map(|(width, color)| (width, color.channels())),
        border_bottom: paint
            .border_bottom
            .map(|(width, color)| (width, color.channels())),
        background_image: paint.background_image.as_ref().map(layout_image_layer),
        background_image2: paint.background_image2.as_ref().map(layout_image_layer),
        content_image: paint.content_image.as_ref().map(layout_image_layer),
    }
}

/// Rebuilds one text run.
fn layout_text_run(run: &GfxTextRun) -> TextRun {
    TextRun {
        node: None,
        x: run.rect.x,
        y: run.rect.y,
        width: run.rect.width,
        height: run.rect.height,
        glyph: run.glyph.map(|glyph| zip_layout::Glyph {
            character: glyph.character,
            font: glyph.font,
        }),
        color: run.color.channels(),
        decoration: run.decoration.as_ref().map(layout_decoration),
        clip: run.clip,
        paint: run.paint.as_ref().map(layout_inline_paint),
        z_index: run.z_index,
        owner: run.owner,
    }
}

/// Rebuilds the decoration lines of one run.
fn layout_decoration(decoration: &GfxDecoration) -> Decoration {
    Decoration {
        underline: decoration.underline,
        overline: decoration.overline,
        line_through: decoration.line_through,
        color: decoration.color.channels(),
        thickness: decoration.thickness,
        offset: decoration.offset,
        inset: decoration.inset,
    }
}

/// Rebuilds the inline background and border of one run.
fn layout_inline_paint(paint: &GfxInline) -> InlinePaint {
    InlinePaint {
        background: paint.background.map(Color::channels),
        border_widths: paint.border_widths,
        border_colors: paint.border_colors.map(|side| side.map(Color::channels)),
        border_styles: paint.border_styles.map(layout_border_style),
        padding: paint.padding,
        owner: paint.owner,
        outline: paint.outline.as_ref().map(layout_outline),
    }
}

/// Rebuilds one gap rule.
fn layout_rule(rule: &GfxRule) -> Rule {
    Rule {
        x: rule.x,
        y: rule.y,
        width: rule.width,
        height: rule.height,
        horizontal: rule.horizontal,
        line_width: rule.line_width,
        color: rule.color.channels(),
        style: layout_border_style(rule.style),
    }
}
