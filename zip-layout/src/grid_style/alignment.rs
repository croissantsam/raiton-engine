//! Grid alignment values and their readers.

use zip_style::{ComputedStyle, PropertyId};

/// How one item sits inside its grid area.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Align {
    /// At the start edge.
    Start,
    /// In the middle.
    Center,
    /// At the end edge.
    End,
    /// Filled to the area.
    Stretch,
    /// First baselines of the items align.
    Baseline,
    /// Last baselines of the items align.
    LastBaseline,
}

/// How the tracks sit inside the grid container.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ContentAlign {
    /// Packed at the start; `normal` stretches the auto tracks first.
    Start,
    /// Packed at the end.
    End,
    /// Packed in the middle.
    Center,
    /// Stretched to the container.
    Stretch,
    /// Equal space between the tracks.
    Between,
    /// Equal space around each track.
    Around,
    /// Equal space around and between the tracks.
    Evenly,
}

/// One alignment keyword and its `safe` overflow behavior.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Alignment {
    /// Where the box or the tracks sit along the axis.
    pub(crate) align: Align,
    /// True for `safe`: an overflowing box falls back to the start edge.
    pub(crate) safe: bool,
    /// True for `flow-start` or `flow-end`, which follow the lane flow.
    pub(crate) flow: bool,
}

/// Reads one alignment value of an item or of the container's items.
fn align_keyword(text: &str) -> Alignment {
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("");
    let (safe, word) = if first.eq_ignore_ascii_case("safe") {
        (true, words.last().unwrap_or(""))
    } else if first.eq_ignore_ascii_case("unsafe") {
        (false, words.last().unwrap_or(""))
    } else {
        let mut word = first;
        for next in words {
            word = next;
        }
        (false, word)
    };
    let lower = text.to_ascii_lowercase();
    let flow = word.eq_ignore_ascii_case("flow-start") || word.eq_ignore_ascii_case("flow-end");
    let align = if word.eq_ignore_ascii_case("baseline") || lower.contains("baseline") {
        if lower.contains("last") {
            Align::LastBaseline
        } else {
            Align::Baseline
        }
    } else if word.eq_ignore_ascii_case("start")
        || word.eq_ignore_ascii_case("self-start")
        || word.eq_ignore_ascii_case("flex-start")
        || word.eq_ignore_ascii_case("flow-start")
        || word.eq_ignore_ascii_case("left")
        || word.eq_ignore_ascii_case("first")
        || word.eq_ignore_ascii_case("last")
    {
        Align::Start
    } else if word.eq_ignore_ascii_case("end")
        || word.eq_ignore_ascii_case("self-end")
        || word.eq_ignore_ascii_case("flex-end")
        || word.eq_ignore_ascii_case("flow-end")
        || word.eq_ignore_ascii_case("right")
    {
        Align::End
    } else if word.eq_ignore_ascii_case("center") {
        Align::Center
    } else {
        Align::Stretch
    };
    Alignment { align, safe, flow }
}

/// Reads `align-items`; `normal` stretches the items.
pub(crate) fn align_items(style: Option<&ComputedStyle<'_>>) -> Alignment {
    style.map_or(
        Alignment {
            align: Align::Stretch,
            safe: false,
            flow: false,
        },
        |style| align_keyword(style.get(PropertyId::AlignItems)),
    )
}

/// Reads `align-self` of one item; `auto` keeps the container value.
pub(crate) fn align_self(style: Option<&ComputedStyle<'_>>, container: Alignment) -> Alignment {
    let Some(style) = style else {
        return container;
    };
    let text = style.get(PropertyId::AlignSelf).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return container;
    }
    align_keyword(text)
}

/// Reads `justify-items`; `normal` stretches the items.
pub(crate) fn justify_items(style: Option<&ComputedStyle<'_>>) -> Alignment {
    style.map_or(
        Alignment {
            align: Align::Stretch,
            safe: false,
            flow: false,
        },
        |style| align_keyword(style.get(PropertyId::JustifyItems)),
    )
}

/// Reads `justify-self` of one item; `auto` keeps the container value.
pub(crate) fn justify_self(style: Option<&ComputedStyle<'_>>, container: Alignment) -> Alignment {
    let Some(style) = style else {
        return container;
    };
    let text = style.get(PropertyId::JustifySelf).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return container;
    }
    align_keyword(text)
}

/// Reads one content distribution keyword.
fn content_keyword(text: &str) -> ContentAlign {
    let word = text.split_whitespace().last().unwrap_or("");
    if word.eq_ignore_ascii_case("start")
        || word.eq_ignore_ascii_case("flex-start")
        || word.eq_ignore_ascii_case("flow-start")
        || word.eq_ignore_ascii_case("baseline")
        || word.eq_ignore_ascii_case("left")
    {
        ContentAlign::Start
    } else if word.eq_ignore_ascii_case("end")
        || word.eq_ignore_ascii_case("flex-end")
        || word.eq_ignore_ascii_case("flow-end")
        || word.eq_ignore_ascii_case("right")
    {
        ContentAlign::End
    } else if word.eq_ignore_ascii_case("center") {
        ContentAlign::Center
    } else if word.eq_ignore_ascii_case("space-between") {
        ContentAlign::Between
    } else if word.eq_ignore_ascii_case("space-around") {
        ContentAlign::Around
    } else if word.eq_ignore_ascii_case("space-evenly") {
        ContentAlign::Evenly
    } else {
        ContentAlign::Stretch
    }
}

/// Reads `justify-content`; `normal` stretches the auto tracks.
pub(crate) fn justify_content(style: Option<&ComputedStyle<'_>>) -> ContentAlign {
    style.map_or(ContentAlign::Stretch, |style| {
        content_keyword(style.get(PropertyId::JustifyContent))
    })
}

/// Reads `align-content`; `normal` stretches the auto tracks.
pub(crate) fn align_content(style: Option<&ComputedStyle<'_>>) -> ContentAlign {
    style.map_or(ContentAlign::Stretch, |style| {
        content_keyword(style.get(PropertyId::AlignContent))
    })
}

/// Returns the offset of the first track and the extra space between tracks.
pub(crate) fn share(align: ContentAlign, free: f32, count: usize) -> (f32, f32) {
    let gaps = count.saturating_sub(1) as f32;
    let free = free.max(0.0);
    match align {
        ContentAlign::Start | ContentAlign::Stretch => (0.0, 0.0),
        ContentAlign::End => (free, 0.0),
        ContentAlign::Center => (free / 2.0, 0.0),
        ContentAlign::Between => (0.0, if gaps > 0.0 { free / gaps } else { 0.0 }),
        ContentAlign::Around => {
            let unit = if count > 0 { free / count as f32 } else { 0.0 };
            (unit / 2.0, unit)
        }
        ContentAlign::Evenly => {
            let unit = free / (count + 1) as f32;
            (unit, unit)
        }
    }
}

/// Returns true when the value of a content alignment property follows the
/// lane flow direction: `flow-start`, `flow-end`, `flex-start` or `flex-end`.
pub(crate) fn content_flow(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> bool {
    style.is_some_and(|style| {
        style
            .get(property)
            .split_whitespace()
            .last()
            .is_some_and(|word| {
                word.eq_ignore_ascii_case("flow-start")
                    || word.eq_ignore_ascii_case("flow-end")
                    || word.eq_ignore_ascii_case("flex-start")
                    || word.eq_ignore_ascii_case("flex-end")
            })
    })
}

/// Exchanges the start and end content alignment, for a reversed flow.
pub(crate) fn swap_content(align: ContentAlign) -> ContentAlign {
    match align {
        ContentAlign::Start => ContentAlign::End,
        ContentAlign::End => ContentAlign::Start,
        other => other,
    }
}
