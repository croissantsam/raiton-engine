//! Replaced element sizing and image element lookups.

use crate::*;
use std::collections::HashMap;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, PropertyId};

/// Reports whether a node is an `img` element.
pub(crate) fn is_image_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|current| current.as_element())
        .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case("img"))
}

/// Reports whether a node is an inline SVG `svg` element.
pub(crate) fn is_svg_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|current| current.data().as_element())
        .is_some_and(|element| {
            element.namespace() == zip_dom::Namespace::Svg
                && element.name().eq_ignore_ascii_case("svg")
        })
}

/// Reads one HTML presentational dimension of an `img` element.
///
/// A percentage resolves against the given base, or counts as unset when the
/// base is not definite.
pub(crate) fn html_dimension(
    document: &Document,
    node: NodeId,
    name: &str,
    base: Option<f32>,
) -> Option<f32> {
    let element = document.node(node)?.as_element()?;
    let text = element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))?
        .value()
        .trim();
    if let Some(percent) = text.strip_suffix('%') {
        let value = percent.trim().parse::<f32>().ok()?;
        let base = base?;
        return (value.is_finite() && base.is_finite()).then_some((base * value / 100.0).max(0.0));
    }
    let number: String = text
        .chars()
        .take_while(|character| character.is_ascii_digit() || *character == '.')
        .collect();
    let value = number.parse::<f32>().ok()?;
    value.is_finite().then_some(value.max(0.0))
}

/// Reads the declared content width of an element from its `width` property.
pub(crate) fn specified_width(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    viewport: ViewportSize,
    edges: f32,
) -> Option<f32> {
    let style = style?;
    match length(Some(style), PropertyId::Width)? {
        Length::Auto => None,
        declared => declared.resolve_in(base, Some(viewport)).map(|value| {
            let value = value.max(0.0);
            if border_box(Some(style)) {
                (value - edges).max(0.0)
            } else {
                value
            }
        }),
    }
}

/// Reads the declared content height of an element from its `height` property.
pub(crate) fn specified_height(
    style: Option<&ComputedStyle<'_>>,
    base: Option<f32>,
    viewport: ViewportSize,
) -> Option<f32> {
    used_height_in(style, base, Some(viewport))
}

/// The containing geometry that sizes a replaced element.
#[derive(Clone, Copy)]
pub(crate) struct ReplacedBox {
    /// Width basis for a percentage width.
    pub(crate) base_width: f32,
    /// Height basis for a percentage height, when definite.
    pub(crate) base_height: Option<f32>,
    /// The viewport that viewport units resolve against.
    pub(crate) viewport: ViewportSize,
    /// Width of the border and padding along the inline axis.
    pub(crate) edges: f32,
}

/// Returns the size of a replaced image element from its styles, attributes
/// and decoded intrinsic image size.
pub(crate) fn replaced_size(
    document: &Document,
    node: NodeId,
    style: Option<&ComputedStyle<'_>>,
    sizing: ReplacedBox,
    image_sizes: &HashMap<String, ImageSize>,
) -> Option<(f32, f32)> {
    let ReplacedBox {
        base_width,
        base_height,
        viewport,
        edges,
    } = sizing;
    let url = image_source(document, node);
    let image_intrinsic = url
        .as_ref()
        .and_then(|url| image_sizes.get(url))
        .map(|size| (size.width as f32, size.height as f32));
    let intrinsic = crate::contain_intrinsic_size(style).or(image_intrinsic);
    let css_width = specified_width(style, base_width, viewport, edges);
    let css_height = specified_height(style, base_height, viewport);
    let attr_width = html_dimension(document, node, "width", Some(base_width));
    let attr_height = html_dimension(document, node, "height", base_height);
    let width = css_width;
    let height = css_height;
    let natural = url
        .as_ref()
        .and_then(|url| image_sizes.get(url))
        .and_then(|size| size.ratio);
    let aspect = crate::aspect::read(style);
    let content_box = aspect.is_none_or(|aspect| aspect.auto) || !border_box(style);
    let ratio = match aspect {
        Some(aspect) if aspect.auto => natural.or(Some(aspect.ratio)),
        Some(aspect) => Some(aspect.ratio),
        None => natural,
    };
    let edges_y = vertical_edges(style, base_width);
    let (used_width, used_height) = match (width, height) {
        (Some(width), Some(height)) => (width, height),
        (Some(width), None) => {
            let height = ratio.map_or_else(
                || intrinsic.map_or(0.0, |(_, height)| height),
                |ratio| {
                    if content_box {
                        width / ratio
                    } else {
                        ((width + edges) / ratio - edges_y).max(0.0)
                    }
                },
            );
            (width, height)
        }
        (None, Some(height)) => {
            let width = ratio.map_or_else(
                || intrinsic.map_or(0.0, |(width, _)| width),
                |ratio| {
                    if content_box {
                        height * ratio
                    } else {
                        ((height + edges_y) * ratio - edges).max(0.0)
                    }
                },
            );
            (width, height)
        }
        (None, None) => match (attr_width, attr_height) {
            (Some(width), Some(height)) => (width, height),
            (Some(width), None) => {
                let height = ratio.map_or_else(
                    || intrinsic.map_or(0.0, |(_, height)| height),
                    |ratio| width / ratio,
                );
                (width, height)
            }
            (None, Some(height)) => {
                let width = ratio.map_or_else(
                    || intrinsic.map_or(0.0, |(width, _)| width),
                    |ratio| height * ratio,
                );
                (width, height)
            }
            (None, None) => intrinsic.unwrap_or((0.0, 0.0)),
        },
    };
    Some((used_width.max(0.0), used_height.max(0.0)))
}
