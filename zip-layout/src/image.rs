//! Image resources in layout: background tiles and replaced `img` content.
//!
//! The layout keeps only image URLs and geometry. The decoded pixels stay in
//! the painter, and the size of each decoded resource comes from the host in a
//! map keyed by the URL as written in the document.

pub(crate) mod background;
mod content;
mod image_set;
mod link_params;
mod replaced;

pub(crate) use background::{BackgroundLayer, background_layer};
pub(crate) use content::{ContentImage, content_layer, image_source};
pub(crate) use link_params::layer_url;
pub(crate) use replaced::{
    ReplacedBox, is_image_element, is_svg_element, replaced_size, specified_height, specified_width,
};
