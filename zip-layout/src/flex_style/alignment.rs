//! Alignment properties of a flex container.

use zip_style::{ComputedStyle, PropertyId};

/// How `justify-content` places the items on the main axis.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Justify {
    /// Packed at the flex main start.
    FlexStart,
    /// Packed at the flex main end.
    FlexEnd,
    /// Packed at the writing-mode start of the axis.
    Start,
    /// Packed at the writing-mode end of the axis.
    End,
    /// Packed at the physical left, on a horizontal main axis.
    Left,
    /// Packed at the physical right, on a horizontal main axis.
    Right,
    /// Packed in the middle.
    Center,
    /// Equal space between the items.
    Between,
    /// Equal space around each item.
    Around,
    /// Equal space around and between.
    Evenly,
}

/// Reads `justify-content`; `normal` packs at the start.
pub(crate) fn justify(style: Option<&ComputedStyle<'_>>) -> Justify {
    let Some(style) = style else {
        return Justify::Start;
    };
    let text = style.get(PropertyId::JustifyContent);
    let words: Vec<&str> = text.split_whitespace().collect();
    let text = words.last().copied().unwrap_or(text);
    if text.eq_ignore_ascii_case("flow-start") {
        Justify::FlexStart
    } else if text.eq_ignore_ascii_case("flow-end") {
        Justify::FlexEnd
    } else if text.eq_ignore_ascii_case("flex-start") {
        Justify::FlexStart
    } else if text.eq_ignore_ascii_case("flex-end") {
        Justify::FlexEnd
    } else if text.eq_ignore_ascii_case("start") {
        Justify::Start
    } else if text.eq_ignore_ascii_case("end") {
        Justify::End
    } else if text.eq_ignore_ascii_case("left") {
        Justify::Left
    } else if text.eq_ignore_ascii_case("right") {
        Justify::Right
    } else if text.eq_ignore_ascii_case("center") {
        Justify::Center
    } else if text.eq_ignore_ascii_case("space-between") {
        Justify::Between
    } else if text.eq_ignore_ascii_case("space-around") {
        Justify::Around
    } else if text.eq_ignore_ascii_case("space-evenly") {
        Justify::Evenly
    } else {
        Justify::FlexStart
    }
}

/// Resolves `justify-content` to a packing offset along the increasing
/// coordinate of the main axis (left for rows, top for columns).
///
/// `horizontal` is true for a row main axis. `rtl_dir` is the inline
/// direction. `reversed` is true for a reversed flex-direction.
pub(crate) fn resolve(
    justify: Justify,
    horizontal: bool,
    rtl_dir: bool,
    reversed: bool,
) -> Justify {
    let single = |packed_at_start: bool| {
        if packed_at_start {
            Justify::Start
        } else {
            Justify::End
        }
    };
    if horizontal {
        let main_start_left = reversed == rtl_dir;
        match justify {
            Justify::FlexStart => single(main_start_left),
            Justify::FlexEnd => single(!main_start_left),
            Justify::Start => single(!rtl_dir),
            Justify::End => single(rtl_dir),
            Justify::Left => Justify::Start,
            Justify::Right => Justify::End,
            other => other,
        }
    } else {
        match justify {
            Justify::FlexStart => single(!reversed),
            Justify::FlexEnd => single(reversed),
            Justify::Start | Justify::Left | Justify::Right => Justify::Start,
            Justify::End => Justify::End,
            other => other,
        }
    }
}

/// Returns the offset of the first item and the space between two items.
pub(crate) fn share(justify: Justify, free: f32, count: usize) -> (f32, f32) {
    let gaps = count.saturating_sub(1) as f32;
    match justify {
        Justify::FlexStart | Justify::Start | Justify::Left => (0.0, 0.0),
        Justify::FlexEnd | Justify::End | Justify::Right => (free, 0.0),
        Justify::Center => (free / 2.0, 0.0),
        Justify::Between => (0.0, if gaps > 0.0 { free / gaps } else { 0.0 }),
        Justify::Around => {
            let unit = free / count as f32;
            (unit / 2.0, unit)
        }
        Justify::Evenly => {
            let unit = free / (count + 1) as f32;
            (unit, unit)
        }
    }
}

/// How `align-items` places an item on the cross axis.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Align {
    /// At the start of the line.
    Start,
    /// In the middle of the line.
    Center,
    /// At the end of the line.
    End,
    /// Grown to the line.
    Stretch,
    /// First baselines of the items share one line.
    Baseline,
}

/// Reads `align-items`; `normal` and `stretch` grow the item.
pub(crate) fn align(style: Option<&ComputedStyle<'_>>) -> Align {
    let Some(style) = style else {
        return Align::Stretch;
    };
    read_align(style.get(PropertyId::AlignItems), Align::Stretch)
}

/// Reads `align-self` of one item; `auto` keeps the align of the container.
pub(crate) fn align_self(style: Option<&ComputedStyle<'_>>, container: Align) -> Align {
    let Some(style) = style else {
        return container;
    };
    read_align(style.get(PropertyId::AlignSelf), container)
}

/// Reads one align keyword, with `fallback` for a value it does not know.
fn read_align(text: &str, fallback: Align) -> Align {
    let words: Vec<&str> = text.split_whitespace().collect();
    let text = words.last().copied().unwrap_or(text);
    if text.eq_ignore_ascii_case("flex-start")
        || text.eq_ignore_ascii_case("start")
        || text.eq_ignore_ascii_case("flow-start")
    {
        Align::Start
    } else if text.eq_ignore_ascii_case("center") {
        Align::Center
    } else if text.eq_ignore_ascii_case("flex-end")
        || text.eq_ignore_ascii_case("end")
        || text.eq_ignore_ascii_case("flow-end")
    {
        Align::End
    } else if text.eq_ignore_ascii_case("normal") || text.eq_ignore_ascii_case("stretch") {
        Align::Stretch
    } else if text.to_ascii_lowercase().contains("baseline") {
        Align::Baseline
    } else {
        fallback
    }
}
