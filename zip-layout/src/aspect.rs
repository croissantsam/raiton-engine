//! The preferred aspect ratio of a box, from `aspect-ratio`.

use zip_style::{ComputedStyle, PropertyId};

/// The preferred aspect ratio of one box: width divided by height, and whether
/// the `auto` keyword makes the ratio follow the content box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct AspectRatio {
    /// Preferred width divided by height, always positive.
    pub(crate) ratio: f32,
    /// True when the `auto` keyword was present.
    pub(crate) auto: bool,
}

/// Reads the `aspect-ratio` property of a box.
pub(crate) fn read(style: Option<&ComputedStyle<'_>>) -> Option<AspectRatio> {
    let text = style?.get(PropertyId::AspectRatio).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return None;
    }
    let (auto, ratio_text) = if text.len() > 5
        && text
            .get(..5)
            .is_some_and(|head| head.eq_ignore_ascii_case("auto "))
    {
        (true, text.get(5..)?.trim())
    } else {
        (false, text)
    };
    let mut ratio_parts = ratio_text.split('/');
    let width: f32 = ratio_parts.next()?.trim().parse().ok()?;
    let height: f32 = match ratio_parts.next() {
        Some(part) => part.trim().parse().ok()?,
        None => 1.0,
    };
    if ratio_parts.next().is_some() {
        return None;
    }
    if !width.is_finite() || !height.is_finite() || width <= 0.0 || height <= 0.0 {
        return None;
    }
    let ratio = width / height;
    (ratio.is_finite() && ratio > 0.0).then_some(AspectRatio { ratio, auto })
}

impl AspectRatio {
    /// Returns the content width that goes with a content height.
    pub(crate) fn width_for_height(
        self,
        content_height: f32,
        edges_x: f32,
        edges_y: f32,
        border_box: bool,
    ) -> f32 {
        let (height, edges) = if self.auto || !border_box {
            (content_height, 0.0)
        } else {
            (content_height + edges_y, edges_x)
        };
        (height * self.ratio - edges).max(0.0)
    }

    /// Returns the content height that goes with a content width.
    pub(crate) fn height_for_width(
        self,
        content_width: f32,
        edges_x: f32,
        edges_y: f32,
        border_box: bool,
    ) -> f32 {
        let (width, edges) = if self.auto || !border_box {
            (content_width, 0.0)
        } else {
            (content_width + edges_x, edges_y)
        };
        (width / self.ratio - edges).max(0.0)
    }
}
