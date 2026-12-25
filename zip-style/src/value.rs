//! Reads one property value into the text this crate keeps.
//!
//! These are the longhand values the cascade filters: a keyword list, a
//! decoration line, a style, a length or a color. The parts of a `border` and
//! of a `background` value are read here too, because a value reader and a
//! shorthand reader use the same words. The shorthands that set several
//! longhands are in `shorthand.rs`.

mod background;
mod color;
mod keyword;
mod keywords;
mod length;
mod mask;
mod text;

pub(crate) use background::{
    background_attachment, background_clip, background_layers, background_origin,
    background_position, background_repeat, background_size,
};
pub(crate) use keyword::{
    align_content, clear, corner_shape, direction, flex_direction, flex_wrap, flex_wrap_longhand,
    number,
};
pub(crate) use keywords::{
    box_sizing, decoration_line, decoration_style, line_break, outline_style, overflow_wrap,
    tab_size, text_align_last, text_box_trim, text_decoration_inset, text_underline_offset,
    text_wrap, unicode_bidi, word_break,
};
pub(crate) use length::{
    aspect_ratio, is_border_width, is_percentage, is_pixel, offset_distance, offset_path,
    offset_rotate,
};
pub(crate) use mask::mask_layers;
pub(crate) use text::{border, outline, text_decoration, top_side};
