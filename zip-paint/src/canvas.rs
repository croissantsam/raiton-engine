//! The painting of one page canvas: its background, its boxes and their
//! text, in layer order.

use super::box_layers::{paint_box, paint_shadow};
use super::clip_text::{paint_clip_text, paint_text};
use crate::RgbaImage;
use crate::asset;
use crate::rect::{self, Rect};
use crate::{clip, gap, gradient, svg, transform};
use zip_base::ViewportSize;
use zip_layout::{FontSet, Layout};

/// Paints one laid-out page with the decoded images in `assets`.
pub(super) fn paint_with_assets(
    layout: &Layout,
    viewport: ViewportSize,
    fonts: &FontSet,
    assets: &asset::Assets<'_>,
) -> Option<RgbaImage> {
    let mut image = RgbaImage::filled(viewport.width(), viewport.height(), RgbaImage::WHITE)?;
    paint_into(&mut image, layout, fonts, assets);
    Some(image)
}

/// Paints the boxes, text, gap rules and SVG shapes of one layout onto
/// `image`, which keeps what its canvas already holds.
pub(crate) fn paint_into(
    image: &mut RgbaImage,
    layout: &Layout,
    fonts: &FontSet,
    assets: &asset::Assets<'_>,
) {
    let canvas = Rect {
        x: 0,
        y: 0,
        width: image.width(),
        height: image.height(),
    };

    // A `clip-path` on the root element masks the canvas background and every
    // descendant.
    let root_mask = layout
        .root()
        .filter(|root| root.clip_path.is_some())
        .and_then(|root| clip::Polygon::of(&root));
    let canvas_saved = root_mask.as_ref().map(|_| clip::save(image, canvas));

    // CSS paints the background of the root element over the whole canvas.
    // With no root background, the body one reaches the canvas, and the body
    // box does not paint it a second time. The color and the gradient of the
    // same box propagate together.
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
        rect::paint(image, canvas, background);
    }
    let root_gradient = layout
        .root()
        .filter(|root| !root.background_clip_text)
        .and_then(|root| root.gradient.map(|image| (image, root)));
    let body_gradient = layout
        .body()
        .filter(|body| !body.background_clip_text)
        .and_then(|body| body.gradient.map(|image| (image, body)));
    if let Some((gradient, source)) = root_gradient.or(body_gradient) {
        gradient::paint_canvas(image, canvas, Rect::of_box(&source), &gradient);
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
        asset::paint_canvas(image, &layer, canvas, assets);
    }
    if let (Some(mask), Some(saved)) = (&root_mask, canvas_saved) {
        clip::restore(image, canvas, mask, &saved);
    }

    // Ancestors in paint order, so a descendant meets the `clip-path` of every
    // box that holds it.
    let mut ancestors: Vec<zip_layout::BlockBox> = Vec::new();
    if let Some(root) = layout.root() {
        ancestors.push(root);
    }
    if let Some(body) = layout.body() {
        let masks = ancestor_masks(&ancestors, &body);
        if root_background.is_some() || body.background_clip_text {
            paint_box_masked(image, &body, &masks, assets, layout, None, fonts);
        } else {
            // The body background reached the canvas, so its box does not paint a
            // second time; its shadow still belongs to the page.
            paint_shadow(image, &body);
        }
        ancestors.push(body);
    }
    if let Some(root) = layout.root() {
        // The root background reached the canvas too, so only its shadow paints.
        paint_shadow(image, &root);
    }
    let children = layout.children();
    // A box in a positive layer paints above the normal flow. Its descendants
    // share the layer, so its whole stacking context moves together.
    let mut raised = Vec::new();
    let mut recessed = Vec::new();
    let mut in_flow = Vec::new();
    for (index, child) in children.iter().enumerate() {
        let masks = ancestor_masks(&ancestors, child);
        if child.z_index > 0 {
            raised.push((index, masks));
        } else if child.z_index < 0 {
            recessed.push((index, masks));
        } else {
            in_flow.push((index, masks));
        }
        ancestors.push(*child);
    }
    let mut boxes = Vec::new();
    if let Some(body) = layout.body() {
        boxes.push(body);
    }
    boxes.extend_from_slice(children);
    let offset = boxes.len().saturating_sub(children.len());
    let mut source = layout.text().to_vec();
    if offset > 0 {
        for run in &mut source {
            run.owner = run.owner.map(|owner| owner + offset as u32);
        }
    }
    let runs = transform::runs(&source, &boxes);
    let (negative, non_negative): (Vec<_>, Vec<_>) =
        runs.iter().copied().partition(|run| run.z_index < 0);
    let (normal, mut positive): (Vec<_>, Vec<_>) =
        non_negative.into_iter().partition(|run| run.z_index <= 0);
    // A negative `z-index` paints its boxes and text before the normal flow,
    // so a red reference layer behind a green page stays hidden. Boxes with
    // the same layer keep document order.
    for (index, masks) in &recessed {
        let block = &children[*index];
        paint_box_masked(image, block, masks, assets, layout, Some(*index), fonts);
    }
    paint_text(image, &negative, &boxes, layout.root(), fonts);
    // Floats paint after the in-flow block boxes of their formatting context.
    // A float carries its descendants with it, after the float box itself.
    let mut floats: Vec<(usize, Vec<clip::Polygon>)> = Vec::new();
    let mut blocks: Vec<(usize, Vec<clip::Polygon>)> = Vec::new();
    let mut deferred: Vec<(usize, Vec<clip::Polygon>)> = Vec::new();
    let mut float_boxes: Vec<zip_layout::BlockBox> = Vec::new();
    for (index, masks) in in_flow {
        let block = &children[index];
        if block.positioned || block.stacking_context {
            deferred.push((index, masks));
        } else if block.floating {
            float_boxes.push(*block);
            floats.push((index, masks));
        } else if float_boxes.iter().any(|parent| {
            holds(parent, block)
                && (parent.x != block.x
                    || parent.y != block.y
                    || parent.width != block.width
                    || parent.height != block.height)
        }) {
            floats.push((index, masks));
        } else {
            blocks.push((index, masks));
        }
    }
    for (index, masks) in &blocks {
        let block = &children[*index];
        paint_box_masked(image, block, masks, assets, layout, Some(*index), fonts);
    }
    for (index, masks) in &floats {
        let block = &children[*index];
        paint_box_masked(image, block, masks, assets, layout, Some(*index), fonts);
    }
    for (index, masks) in &deferred {
        let block = &children[*index];
        paint_box_masked(image, block, masks, assets, layout, Some(*index), fonts);
    }
    paint_clip_text(image, &runs, &boxes, layout.root(), assets);
    paint_text(image, &normal, &boxes, layout.root(), fonts);
    // Stable sorting keeps document order for boxes with the same layer.
    raised.sort_by_key(|(index, _)| children[*index].z_index);
    positive.sort_by_key(|run| run.z_index);
    let mut box_index = 0;
    let mut run_index = 0;
    while box_index < raised.len() || run_index < positive.len() {
        let next_z = match (raised.get(box_index), positive.get(run_index)) {
            (Some((index, _)), Some(run)) => children[*index].z_index.min(run.z_index),
            (Some((index, _)), None) => children[*index].z_index,
            (None, Some(run)) => run.z_index,
            (None, None) => break,
        };
        while box_index < raised.len() && children[raised[box_index].0].z_index == next_z {
            let (index, masks) = &raised[box_index];
            let block = &children[*index];
            paint_box_masked(image, block, masks, assets, layout, Some(*index), fonts);
            box_index += 1;
        }
        let start = run_index;
        while run_index < positive.len() && positive[run_index].z_index == next_z {
            run_index += 1;
        }
        if start < run_index {
            paint_text(
                image,
                &positive[start..run_index],
                &boxes,
                layout.root(),
                fonts,
            );
        }
    }
    gap::paint(image, layout);
    let owns_svg = layout.children().iter().any(|child| child.svg_range.1 != 0)
        || layout.body().is_some_and(|body| body.svg_range.1 != 0)
        || layout.root().is_some_and(|root| root.svg_range.1 != 0);
    if !owns_svg {
        svg::paint(image, layout.svg_shapes(), fonts, assets);
    }
}

/// Returns the `clip-path` masks of every ancestor that holds `block`.
fn ancestor_masks(
    ancestors: &[zip_layout::BlockBox],
    block: &zip_layout::BlockBox,
) -> Vec<clip::Polygon> {
    let mut masks = Vec::new();
    for ancestor in ancestors {
        if !holds(ancestor, block) {
            continue;
        }
        if ancestor.clip_path.is_some()
            && let Some(mask) = clip::Polygon::of(ancestor)
        {
            masks.push(mask);
        }
        if ancestor.clips || ancestor.clips_y {
            masks.extend(clip::Polygon::rounded(ancestor));
        }
    }
    masks
}

/// Reports whether a point of a box lies in the border box of an ancestor.
///
/// The boxes of the page are flat, so ancestry is taken from geometry, as the
/// overflow clip does: the top left corner or the centre of the box must lie
/// in the ancestor.
fn holds(ancestor: &zip_layout::BlockBox, block: &zip_layout::BlockBox) -> bool {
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

/// Returns the frame of the nearest ancestor that forms a backdrop root.
///
/// A backdrop filter of a descendant filters only the backdrop inside that
/// ancestor. The boxes of a page are flat, so the ancestor is the innermost
/// earlier root box that holds the descendant.
fn backdrop_root(
    block: &zip_layout::BlockBox,
    layout: &zip_layout::Layout,
    position: Option<usize>,
) -> Option<Rect> {
    // An absolutely positioned box whose containing block is the viewport has
    // no ancestor box to limit its backdrop; overlapping earlier roots are
    // siblings, not ancestors.
    if matches!(
        block.containing_block,
        zip_layout::ContainingBlock::Viewport
    ) {
        return None;
    }
    let children = layout.children();
    let end = position.unwrap_or(children.len()).min(children.len());
    let mut found = None;
    for ancestor in &children[..end] {
        if !holds(ancestor, block) {
            continue;
        }
        let root = ancestor.mask_gradient.is_some()
            || ancestor.clip_path.is_some()
            || ancestor.opacity < 1.0
            || ancestor.blend_mode != zip_layout::BlendMode::Normal
            || ancestor
                .filter
                .iter()
                .any(|op| !matches!(op, zip_layout::FilterOp::None))
            || ancestor
                .backdrop_filter
                .iter()
                .any(|op| !matches!(op, zip_layout::FilterOp::None));
        if root {
            found = Some(Rect::of_box(ancestor));
        }
    }
    found
}

/// Paints one box, then puts back the pixels its ancestor masks reject.
fn paint_box_masked(
    image: &mut RgbaImage,
    block: &zip_layout::BlockBox,
    masks: &[clip::Polygon],
    assets: &asset::Assets<'_>,
    layout: &zip_layout::Layout,
    position: Option<usize>,
    fonts: &FontSet,
) {
    let mut effective = *block;
    if let Some((x, y, matrix)) = composed_transform(block, layout, position) {
        effective.x = x;
        effective.y = y;
        effective.transform = Some(matrix);
    }
    if effective.blend_mode == zip_layout::BlendMode::Normal {
        effective.blend_mode = inherited_blend(block, layout);
    }
    let group_opacity = inherited_opacity(block, layout, position);
    // A translucent group paints its children flattened before the group
    // opacity applies. When an opaque child covers this box completely, the
    // box's own paint is hidden in that flattened layer, so painting it
    // separately would blend it through the opacity twice.
    if block.opacity < 1.0
        && let Some(index) = position
    {
        let children = layout.children();
        let covered = children
            .iter()
            .enumerate()
            .skip(index + 1)
            .any(|(other_index, other)| {
                other.opacity >= 1.0
                    && other.x <= block.x + 0.5
                    && other.y <= block.y + 0.5
                    && other.x + other.width >= block.x + block.width - 0.5
                    && other.y + other.height >= block.y + block.height - 0.5
                    && inherited_opacity(other, layout, Some(other_index)) >= block.opacity - 1.0e-4
            });
        if covered {
            return;
        }
    }
    if group_opacity < 1.0 {
        effective.opacity *= group_opacity;
    }
    let block = &effective;
    let backdrop_limit = backdrop_root(block, layout, position);
    if masks.is_empty() {
        paint_box(image, block, assets, backdrop_limit);
        paint_box_svg(image, block, layout, fonts, assets);
        return;
    }
    let bounds = Rect::of_box(block);
    if bounds.clip(block.clip).is_empty() {
        return;
    }
    let mut area = clip::region(block, bounds);
    if let Some(matrix) = block.transform {
        if let Some(mapped) = transform::mapped(bounds, &matrix) {
            area = union(area, mapped);
        } else if let Some(bounds) = transform::bounds(bounds, &matrix) {
            area = union(area, bounds);
        }
    }
    let saved = clip::save(image, area);
    paint_box(image, block, assets, backdrop_limit);
    paint_box_svg(image, block, layout, fonts, assets);
    clip::restore_masks(image, area, masks, &saved);
}

/// Paints the SVG shapes that belong to one inline `<svg>` box.
fn paint_box_svg(
    image: &mut RgbaImage,
    block: &zip_layout::BlockBox,
    layout: &zip_layout::Layout,
    fonts: &FontSet,
    assets: &asset::Assets<'_>,
) {
    let (start, count) = block.svg_range;
    if count == 0 {
        return;
    }
    let shapes = layout.svg_shapes();
    let start = start as usize;
    let end = start.saturating_add(count as usize).min(shapes.len());
    if start < end {
        svg::paint(image, &shapes[start..end], fonts, assets);
    }
}

/// Returns the smallest rectangle that holds both `first` and `second`.
fn union(first: Rect, second: Rect) -> Rect {
    let left = first.x.min(second.x);
    let top = first.y.min(second.y);
    let right = (first.x + first.width as i32).max(second.x + second.width as i32);
    let bottom = (first.y + first.height as i32).max(second.y + second.height as i32);
    Rect {
        x: left,
        y: top,
        width: (right - left).max(0) as u32,
        height: (bottom - top).max(0) as u32,
    }
}

/// Returns the color when it paints something, so a transparent one is absent.
pub(super) fn visible(color: Option<[u8; 4]>) -> Option<[u8; 4]> {
    color.filter(|color| color[3] > 0)
}

/// Returns the opacity of the groups that hold one box.
///
/// An element with `opacity` below one paints its whole subtree as a group.
/// The boxes of a page are flat, so an absolutely positioned descendant finds
/// its group through its containing-block chain, and a flow descendant
/// through the smallest translucent box that contains it.
fn inherited_opacity(
    block: &zip_layout::BlockBox,
    layout: &zip_layout::Layout,
    position: Option<usize>,
) -> f32 {
    let children = layout.children();
    let same = |other: &zip_layout::BlockBox| -> bool {
        std::ptr::eq(other, block)
            || ((other.x - block.x).abs() <= 0.5
                && (other.y - block.y).abs() <= 0.5
                && (other.width - block.width).abs() <= 0.5
                && (other.height - block.height).abs() <= 0.5
                && (other.opacity - block.opacity).abs() <= 1.0e-4
                && other.containing_block == block.containing_block)
    };
    let Some(position) = position.or_else(|| children.iter().position(same)) else {
        return 1.0;
    };
    let mut factor = 1.0_f32;
    let mut current = Some(position);
    let mut first = true;
    let mut steps = 0usize;
    while let Some(index) = current {
        let Some(current_box) = children.get(index) else {
            break;
        };
        if !first && current_box.opacity < 1.0 {
            factor *= current_box.opacity;
        }
        first = false;
        steps += 1;
        if steps > 64 {
            break;
        }
        current = match current_box.containing_block {
            zip_layout::ContainingBlock::Box(owner) if owner != index => Some(owner),
            _ => None,
        };
    }
    if factor < 1.0 {
        return factor;
    }
    let mut best: Option<(u64, f32)> = None;
    for other in &children[..position] {
        if other.opacity >= 1.0 {
            continue;
        }
        let inside = block.x >= other.x - 0.5
            && block.y >= other.y - 0.5
            && block.x + block.width <= other.x + other.width + 0.5
            && block.y + block.height <= other.y + other.height + 0.5;
        if !inside {
            continue;
        }
        let area = (other.width * other.height).max(0.0) as u64;
        if best.is_none_or(|(smallest, _)| area < smallest) {
            best = Some((area, other.opacity));
        }
    }
    if let Some((_, opacity)) = best {
        return opacity;
    }
    // A fragmented box with `opacity` below one can be split into zero-height
    // fragments in the same column as the boxes it holds, such as an
    // absolutely positioned child that overflows the fragment.
    for (index, other) in children.iter().enumerate() {
        if index == position || other.opacity >= 1.0 || other.height > 0.5 {
            continue;
        }
        if (other.x - block.x).abs() <= 0.5
            && (other.width - block.width).abs() <= 0.5
            && block.width > 0.0
        {
            return other.opacity;
        }
    }
    1.0
}

/// Returns the blend mode a box inherits from a containing group.
///
/// A box that blends as a group composites its whole subtree together. The
/// boxes of a page are flat, so a child without its own blend mode takes the
/// mode of the smallest box that contains it and blends as a group.
fn inherited_blend(
    block: &zip_layout::BlockBox,
    layout: &zip_layout::Layout,
) -> zip_layout::BlendMode {
    let mut best: Option<(u64, zip_layout::BlendMode)> = None;
    for other in layout.children() {
        if std::ptr::eq(other, block) || other.blend_mode == zip_layout::BlendMode::Normal {
            continue;
        }
        if other.width < block.width - 0.5 || other.height < block.height - 0.5 {
            continue;
        }
        let inside = block.x >= other.x - 0.5
            && block.y >= other.y - 0.5
            && block.x + block.width <= other.x + other.width + 0.5
            && block.y + block.height <= other.y + other.height + 0.5;
        if !inside {
            continue;
        }
        let area = (other.width * other.height).max(0.0) as u64;
        if best.is_none_or(|(smallest, _)| area < smallest) {
            best = Some((area, other.blend_mode));
        }
    }
    best.map_or(zip_layout::BlendMode::Normal, |(_, mode)| mode)
}

/// Composes the transforms of a box and its transformed ancestors.
///
/// The ancestors come from the containing-block chain. Returns the
/// transformed frame origin and matrix, or `None` when no ancestor or the box
/// itself carries a transform.
fn composed_transform(
    block: &zip_layout::BlockBox,
    layout: &zip_layout::Layout,
    position: Option<usize>,
) -> Option<(f32, f32, zip_layout::Transform)> {
    let children = layout.children();
    let position =
        position.or_else(|| children.iter().position(|other| std::ptr::eq(other, block)))?;
    let mut chain = Vec::new();
    let mut current = Some(position);
    let mut steps = 0usize;
    while let Some(index) = current {
        let Some(current_box) = children.get(index) else {
            break;
        };
        chain.push(index);
        steps += 1;
        if steps > 64 {
            break;
        }
        current = match current_box.containing_block {
            zip_layout::ContainingBlock::Box(owner) if owner != index => Some(owner),
            _ => None,
        };
    }
    // A filtered box keeps its own transform; ancestor transforms with a
    // perspective or a depth translation are not mapped for its filter yet.
    if block
        .filter
        .iter()
        .any(|op| !matches!(op, zip_layout::FilterOp::None))
    {
        chain.truncate(1);
    }
    let own = children[position].transform;
    let has_ancestor = chain
        .iter()
        .skip(1)
        .any(|index| children[*index].transform.is_some());
    if own.is_none() && !has_ancestor {
        return None;
    }
    let identity = zip_layout::Transform {
        a: 1.0,
        b: 0.0,
        c: 0.0,
        d: 1.0,
        e: 0.0,
        f: 0.0,
        origin: [0.0, 0.0],
    };
    let mut matrix = own.unwrap_or(identity);
    let mut frame_x = block.x;
    let mut frame_y = block.y;
    for index in chain.iter().skip(1).rev() {
        let Some(parent) = children[*index].transform else {
            continue;
        };
        let parent_frame_x = children[*index].x;
        let parent_frame_y = children[*index].y;
        let dx = frame_x - parent_frame_x;
        let dy = frame_y - parent_frame_y;
        let mapped_x = parent_frame_x + parent.a * dx + parent.c * dy;
        let mapped_y = parent_frame_y + parent.b * dx + parent.d * dy;
        let composed = zip_layout::Transform {
            a: parent.a * matrix.a + parent.c * matrix.b,
            b: parent.b * matrix.a + parent.d * matrix.b,
            c: parent.a * matrix.c + parent.c * matrix.d,
            d: parent.b * matrix.c + parent.d * matrix.d,
            e: parent.a * matrix.e + parent.c * matrix.f + parent.e,
            f: parent.b * matrix.e + parent.d * matrix.f + parent.f,
            origin: matrix.origin,
        };
        frame_x = mapped_x;
        frame_y = mapped_y;
        matrix = composed;
    }
    Some((frame_x, frame_y, matrix))
}
