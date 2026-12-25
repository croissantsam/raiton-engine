//! Text, decoration and border style types of a page.

use crate::Outline;

/// The decoration lines of one text run.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Decoration {
    /// A line under the text.
    pub underline: bool,
    /// A line over the text.
    pub overline: bool,
    /// A line through the middle of the text.
    pub line_through: bool,
    /// Color of the lines as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
    /// Thickness of the lines, in CSS pixels.
    pub thickness: f32,
    /// Vertical shift of the underline and the overline, from
    /// `text-underline-offset`: down for the underline, up for the overline.
    pub offset: f32,
    /// `[start, end]` shortening of the lines, from `text-decoration-inset`.
    pub inset: [f32; 2],
}

/// What an inline element paints behind its text.
///
/// An inline element has no box of its own: its paint covers the runs of its
/// text on one line, grown by its padding, and the border frame sits inside that
/// grown rectangle. One fragment per line keeps a wrapped element to two
/// rectangles, which is what CSS draws.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct InlinePaint {
    /// Background color as 8-bit sRGB with straight alpha, when it paints.
    pub background: Option<[u8; 4]>,
    /// Width of the border on each side: `top`, `right`, `bottom`, `left`.
    pub border_widths: [f32; 4],
    /// Border color of each side, in `top`, `right`, `bottom`, `left` order.
    pub border_colors: [Option<[u8; 4]>; 4],
    /// Style of the border on each side, in `top`, `right`, `bottom`, `left`
    /// order.
    pub border_styles: [BorderStyle; 4],
    /// Padding of the fragment: `top`, `right`, `bottom`, `left`, in CSS pixels.
    pub padding: [f32; 4],
    /// Owning element identifier, so separate elements with equal paint do not
    /// merge into one fragment. Zero for ordinary text runs.
    pub owner: u32,
    /// Outline of the inline element, when `outline-style` paints one.
    pub outline: Option<Outline>,
}

impl InlinePaint {
    /// Reports whether the fragment paints anything at all.
    ///
    /// A transparent background and a border that paints nothing leave the
    /// pixels alone, so the run carries no paint.
    #[must_use]
    pub fn is_visible(&self) -> bool {
        let background = self.background.is_some_and(|color| color[3] > 0);
        let border = (0..4).any(|side| {
            self.border_widths[side] > 0.0
                && self.border_styles[side] != BorderStyle::None
                && self.border_colors[side].is_some_and(|color| color[3] > 0)
        });
        let outline = self.outline.is_some_and(|outline| {
            outline.width > 0.0 && outline.style != BorderStyle::None && outline.color[3] > 0
        });
        background || border || outline
    }
}

/// The border styles a box can carry.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BorderStyle {
    /// No border, or a style this slice paints as nothing.
    #[default]
    None,
    /// A solid frame.
    Solid,
    /// A frame of dashes.
    Dashed,
    /// A frame of dots.
    Dotted,
    /// Two solid lines with a gap between them.
    Double,
    /// A carved frame: a dark inner edge and a light outer one.
    Groove,
    /// A raised frame: a light inner edge and a dark outer one.
    Ridge,
    /// A frame that looks pressed in.
    Inset,
    /// A frame that looks raised.
    Outset,
}

/// One glyph of a real font, drawn instead of an Ahem square.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Glyph {
    /// The character the glyph draws.
    pub character: char,
    /// Index of the face in the page's font set.
    pub font: u16,
}

/// One stretch of text, in viewport coordinates.
///
/// Ahem, the test font of WPT, draws each glyph is a filled square of the font
/// size and a space is empty, so a run without a [`Glyph`] carries the box of a
/// stretch of characters and the painter fills it. A run with a glyph draws the
/// outline of that character from the page font instead. `height` is the font
/// size, and `y` is the top of the em box, one ascent above the baseline.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct TextRun {
    /// The text or inline element node this run belongs to, when known.
    pub node: Option<zip_dom::NodeId>,
    /// Distance from the left edge of the viewport to the first glyph.
    pub x: f32,
    /// Distance from the top edge of the viewport to the top of the run.
    pub y: f32,
    /// Width of the run: the advance of its glyph, spacing included.
    pub width: f32,
    /// Height of the run, which is the font size.
    pub height: f32,
    /// The glyph to draw with a real font, or `None` for an Ahem square.
    pub glyph: Option<Glyph>,
    /// Color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
    /// Decoration lines of the run, when `text-decoration-line` declares one.
    pub decoration: Option<Decoration>,
    /// Clip rectangle of the run, in viewport pixels: `left`, `top`, `right`,
    /// `bottom`. Absent when nothing clips it.
    pub clip: Option<[f32; 4]>,
    /// What the inline element of this run paints behind it, when it declares
    /// a background or a border. Absent for text of the block itself.
    pub paint: Option<InlinePaint>,
    /// `z-index` of the block that holds the run.
    pub z_index: i32,
    /// Index in the box list of the block that owns the run, when known.
    pub owner: Option<u32>,
}
