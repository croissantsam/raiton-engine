//! Size containment reads of a computed style.

use zip_style::{ComputedStyle, PropertyId};

/// Reads the repeated background layer of a box that starts at `x`, `y` and is
/// `width` by `height` CSS pixels.
///
/// The layer is absent when one tile covers the border box, which is what the
/// painter already does: `repeat`, `0% 0%`, `auto` and `border-box` are the
/// initial values, so a page that declares none of them paints as it did. A
/// gradient has no intrinsic size, so `auto`, `cover` and `contain` all fill
/// the area.
/// Returns the intrinsic content width and height of a box with size
/// containment, when `contain: size` and `contain-intrinsic-size` set one.
/// Reports whether `contain` includes inline size containment.
pub(crate) fn contained_inline_size(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::Contain)
            .split(|c: char| c.is_whitespace() || c == ',')
            .any(|word| word.eq_ignore_ascii_case("inline-size"))
    })
}

/// Returns the intrinsic content width of a box under inline size containment.
pub(crate) fn contain_inline_width(style: Option<&ComputedStyle<'_>>) -> Option<f32> {
    if !contained_inline_size(style) {
        return None;
    }
    let style = style?;
    let inline = style.get(PropertyId::ContainIntrinsicInlineSize).trim();
    if !inline.is_empty()
        && !inline.eq_ignore_ascii_case("none")
        && !inline.eq_ignore_ascii_case("auto")
    {
        return Some(contain_intrinsic_value(inline));
    }
    let text = style.get(PropertyId::ContainIntrinsicSize).trim();
    let word = text.split_whitespace().next()?;
    Some(contain_intrinsic_value(word))
}

/// Reads one `contain-intrinsic-*` value: a pixel length, or `none`/`auto`
/// which give no intrinsic size.
fn contain_intrinsic_value(word: &str) -> f32 {
    if word.eq_ignore_ascii_case("none") || word.eq_ignore_ascii_case("auto") {
        return 0.0;
    }
    crate::pixel(word).unwrap_or(0.0).max(0.0)
}

/// Reports whether a writing mode runs its inline axis vertically.
fn vertical_writing(style: &ComputedStyle<'_>) -> bool {
    let mode = style.get(PropertyId::WritingMode).trim();
    mode.eq_ignore_ascii_case("vertical-rl")
        || mode.eq_ignore_ascii_case("vertical-lr")
        || mode.eq_ignore_ascii_case("sideways-rl")
        || mode.eq_ignore_ascii_case("sideways-lr")
}

pub(crate) fn contain_intrinsic_size(style: Option<&ComputedStyle<'_>>) -> Option<(f32, f32)> {
    let style = style?;
    let contained = style
        .get(PropertyId::Contain)
        .split(|c: char| c.is_whitespace() || c == ',')
        .any(|word| word.eq_ignore_ascii_case("size"));
    if !contained {
        return None;
    }
    let inline = style.get(PropertyId::ContainIntrinsicInlineSize).trim();
    let block = style.get(PropertyId::ContainIntrinsicBlockSize).trim();
    let declared = |text: &str| {
        !text.is_empty() && !text.eq_ignore_ascii_case("none") && !text.eq_ignore_ascii_case("auto")
    };
    if declared(inline) || declared(block) {
        let inline = contain_intrinsic_value(inline);
        let block = contain_intrinsic_value(block);
        return Some(if vertical_writing(style) {
            (block, inline)
        } else {
            (inline, block)
        });
    }
    let text = style.get(PropertyId::ContainIntrinsicSize).trim();
    let mut values = [None, None];
    let mut count = 0;
    for word in text.split_whitespace() {
        if word.eq_ignore_ascii_case("none") || word.eq_ignore_ascii_case("auto") {
            continue;
        }
        let value = crate::pixel(word)?;
        if count < 2 {
            values[count] = Some(value.max(0.0));
        }
        count += 1;
    }
    match count {
        1 => {
            let width = values[0]?;
            Some((width, width))
        }
        2 => Some((values[0]?, values[1]?)),
        _ => None,
    }
}
