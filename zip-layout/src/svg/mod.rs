//! Layout of a root SVG document into paint shapes.
//!
//! The slice reads a root `<svg>` element of an XML document. It computes the
//! root viewport from `width`, `height`, `viewBox` and `preserveAspectRatio`,
//! walks the element tree, and emits one [`SvgShape`] per basic shape with
//! its outline already in viewport pixels. Paint comes from presentation
//! attributes, simple stylesheet rules and the `style` attribute.
//!
//! The slice covers `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`,
//! `path` and Ahem `text` with `textPath`, groups with transforms, fill and
//! stroke colors with opacity, geometry properties in CSS, percentages and
//! `calc()`. Patterns, markers, `use`, filters, clipping and other fonts are
//! not painted yet, so a shape that names them keeps only its plain color or
//! paints nothing.

mod foreign;
mod gradient;
mod layout;
mod length;
mod path;
mod rules;
mod selectors;
mod values;
mod walker;

use crate::ImageSize;
use crate::types::SvgShape;
pub(crate) use foreign::{ForeignRequest, fill_foreign};
use layout::{ancestor_transform, layout_root, root_group_blend, transform_shapes};
use length::{Matrix, parse_length};
use rules::{collect_rules, style_of};
use std::cell::RefCell;
use std::collections::HashMap;
use values::parse_viewbox;
use zip_base::ViewportSize;
use zip_dom::{Document, Namespace, NodeId};

/// Animated presentation values installed by the host around one layout.
///
/// The SMIL engine computes these values in the script realm. Each value wins
/// over the presentation attribute, the stylesheet rules and the `style`
/// attribute of its element, as an animated value does.
#[derive(Clone, Debug, Default)]
pub struct SvgAnimations {
    /// Values by raw node identifier, then by lowercased attribute name.
    values: HashMap<u32, Vec<(String, String)>>,
}

impl SvgAnimations {
    /// Adds one animated value of one node.
    pub fn insert(&mut self, node: u32, name: &str, value: String) {
        let name = name.to_ascii_lowercase();
        let entries = self.values.entry(node).or_default();
        if let Some(entry) = entries.iter_mut().find(|entry| entry.0 == name) {
            entry.1 = value;
        } else {
            entries.push((name, value));
        }
    }
}

thread_local! {
    /// The animations of the layout running on this thread.
    static ACTIVE_ANIMATIONS: RefCell<Option<SvgAnimations>> = const { RefCell::new(None) };
}

/// Runs `layout` with `animations` as the active animated values.
pub(crate) fn with_animations<R>(animations: &SvgAnimations, layout: impl FnOnce() -> R) -> R {
    let previous = ACTIVE_ANIMATIONS.with(|slot| slot.replace(Some(animations.clone())));
    let result = layout();
    ACTIVE_ANIMATIONS.with(|slot| *slot.borrow_mut() = previous);
    result
}

/// Applies the active animated values of one node to its style map.
fn apply_animations(node: NodeId, map: &mut HashMap<String, String>) {
    ACTIVE_ANIMATIONS.with(|slot| {
        if let Some(animations) = slot.borrow().as_ref()
            && let Some(values) = animations.values.get(&node.get())
        {
            for (name, value) in values {
                map.insert(name.clone(), value.clone());
            }
        }
    });
}

/// One declaration block of a `<style>` element.
struct Rule {
    /// Selectors of the rule, split at commas.
    selectors: Vec<String>,
    /// Property names and values in source order.
    declarations: Vec<(String, String)>,
}

/// Lays out a document whose root element is an SVG `svg` element.
///
/// Returns `None` when the document root is not an SVG element, so a caller
/// keeps the HTML layout path.
pub(crate) fn layout_svg_document(
    document: &Document,
    viewport: ViewportSize,
    image_sizes: &HashMap<String, ImageSize>,
) -> Option<Vec<SvgShape>> {
    let root = document.node(document.root())?;
    let svg_root = root.children().iter().copied().find(|node| {
        document
            .element_name(*node)
            .is_some_and(|name| name == "svg")
            && document.element_namespace(*node) == Some(Namespace::Svg)
    })?;
    let rules = collect_rules(document);
    let root_style = style_of(document, svg_root, &rules, None, None);
    let viewport_width = viewport.width() as f32;
    let viewport_height = viewport.height() as f32;
    let width = root_style
        .get("width")
        .and_then(|value| parse_length(value, viewport_width, 16.0))
        .filter(|value| *value >= 0.0)
        .unwrap_or(viewport_width);
    let height = root_style
        .get("height")
        .and_then(|value| parse_length(value, viewport_height, 16.0))
        .filter(|value| *value >= 0.0)
        .unwrap_or(viewport_height);
    Some(
        layout_root(
            document,
            &rules,
            svg_root,
            &root_style,
            width,
            height,
            [0.0, 0.0],
            image_sizes,
        )
        .0,
    )
}

/// Lays out an inline `<svg>` element into viewport shapes.
///
/// `origin` is the top-left corner of the SVG content box and `width` and
/// `height` are its content size, both in CSS pixels.
pub(crate) fn layout_inline_svg(
    document: &Document,
    root: NodeId,
    origin: [f32; 2],
    width: f32,
    height: f32,
    inherited_color: Option<&str>,
) -> (Vec<SvgShape>, Vec<ForeignRequest>, bool) {
    let rules = collect_rules(document);
    let mut style = style_of(document, root, &rules, None, None);
    if !style.contains_key("color")
        && let Some(color) = inherited_color
    {
        style.insert("color".to_owned(), color.to_owned());
    }
    let (mut shapes, foreign) = layout_root(
        document,
        &rules,
        root,
        &style,
        width.max(0.0),
        height.max(0.0),
        origin,
        &HashMap::new(),
    );
    let ancestor = ancestor_transform(document, root, &rules);
    if ancestor != Matrix::identity() {
        transform_shapes(&mut shapes, &ancestor);
    }
    let grouped = root_group_blend(&style).is_some() || style.contains_key("mask");
    (shapes, foreign, grouped)
}
/// Returns the content size of an inline `<svg>` element.
///
/// CSS `width` and `height` win over the SVG attributes, a viewBox gives the
/// intrinsic ratio when one side is auto, and an element with neither takes
/// the default replaced size of 300 by 150 (or 300 wide with the viewBox
/// ratio).
pub(crate) fn inline_svg_size(
    document: &Document,
    node: NodeId,
    style: Option<&zip_style::ComputedStyle<'_>>,
    base_width: f32,
    base_height: Option<f32>,
    viewport: ViewportSize,
    edges: f32,
) -> (f32, f32) {
    let font = style.map_or(16.0, crate::font_size_px);
    let viewbox = document
        .node(node)
        .and_then(|node| node.data().as_element())
        .and_then(|element| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case("viewbox"))
                .and_then(|attribute| parse_viewbox(attribute.value()))
        });
    let ratio = viewbox
        .filter(|box_| box_[2] > 0.0 && box_[3] > 0.0)
        .map(|box_| box_[2] / box_[3]);
    let attribute_length = |name: &str, basis: f32| -> Option<f32> {
        let element = document.node(node)?.data().as_element()?;
        let value = element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(name))?
            .value();
        parse_length(value, basis, font).filter(|value| *value >= 0.0)
    };
    let css_width = crate::specified_width(style, base_width, viewport, edges);
    let css_height = crate::specified_height(style, base_height, viewport);
    let attr_width = attribute_length("width", base_width);
    let attr_height = attribute_length("height", base_height.unwrap_or(viewport.height() as f32));
    let width = css_width.or(attr_width);
    let height = css_height.or(attr_height);
    match (width, height) {
        (Some(width), Some(height)) => (width.max(0.0), height.max(0.0)),
        (Some(width), None) => {
            let height = ratio.map_or(150.0, |ratio| width / ratio);
            (width.max(0.0), height.max(0.0))
        }
        (None, Some(height)) => {
            let width = ratio.map_or(300.0, |ratio| height * ratio);
            (width.max(0.0), height.max(0.0))
        }
        (None, None) => match ratio {
            Some(ratio) => (300.0, 300.0 / ratio),
            None => (300.0, 150.0),
        },
    }
}

/// Returns the positive viewBox aspect ratio of an inline `<svg>` element.
pub(crate) fn inline_svg_ratio(document: &Document, node: NodeId) -> Option<f32> {
    let element = document.node(node)?.data().as_element()?;
    let value = element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case("viewbox"))?
        .value();
    parse_viewbox(value)
        .filter(|box_| box_[2] > 0.0 && box_[3] > 0.0)
        .map(|box_| box_[2] / box_[3])
}
/// Walks the SVG subtree and collects the shapes.
struct Walker<'a> {
    document: &'a Document,
    rules: &'a [Rule],
    view_width: f32,
    view_height: f32,
    diagonal: f32,
    image_sizes: &'a HashMap<String, ImageSize>,
    clip: Option<[f32; 4]>,
    clip_outline: Option<Vec<[f32; 2]>>,
    root_scale: f32,
    use_depth: usize,
    context_fill: Option<String>,
    context_stroke: Option<String>,
    shapes: Vec<SvgShape>,
    behind: Vec<(i32, Vec<SvgShape>)>,
    ahead: Vec<(i32, Vec<SvgShape>)>,
    foreign: Vec<ForeignRequest>,
    mask_depth: u8,
}
