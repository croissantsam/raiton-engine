//! The text style of one stretch of inline text.

use super::value::{
    NORMAL_LINE_HEIGHT, decoration, inline_paint, inset, line_height as value_line_height, spacing,
    tab_size, underline_offset, vertical_align,
};
use super::{BidiKind, FaceKind, Inset, TextTransform, WhiteSpace};
use crate::font::FontSet;
use crate::types::InlinePaint;
use crate::{Decoration, color};
use zip_style::{ComputedStyle, PropertyId};

/// The `line-break` mode of one stretch of inline text.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum LineBreakMode {
    /// The initial `auto` value.
    Auto,
    /// `strict`.
    Strict,
    /// `normal`.
    Normal,
    /// `loose`.
    Loose,
    /// `anywhere`.
    Anywhere,
}

/// The keyword form of `vertical-align` a vertical writing mode places by.
///
/// A length or a percentage of `vertical-align` stays in `TextStyle::vertical`;
/// this enum names the keyword that moves a run across the column. A keyword
/// outside the list, such as `baseline`, keeps the baseline placement.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum VerticalAlign {
    /// `baseline`: the run sits on the baseline of the column.
    #[default]
    Baseline,
    /// `top`: the line-height box meets the right edge of the line box.
    Top,
    /// `bottom`: the line-height box meets the left edge of the line box.
    Bottom,
    /// `middle`: the run centres on the parent baseline and x-height.
    Middle,
    /// `text-top`: the content area meets the parent content area at the top.
    TextTop,
    /// `text-bottom`: the content area meets the parent content area at the bottom.
    TextBottom,
}

impl VerticalAlign {
    /// Reads the keyword of `vertical-align`, or `Baseline` for a length.
    fn read(text: &str) -> Self {
        let text = text.trim();
        if text.eq_ignore_ascii_case("top") {
            Self::Top
        } else if text.eq_ignore_ascii_case("bottom") {
            Self::Bottom
        } else if text.eq_ignore_ascii_case("middle") {
            Self::Middle
        } else if text.eq_ignore_ascii_case("text-top") {
            Self::TextTop
        } else if text.eq_ignore_ascii_case("text-bottom") {
            Self::TextBottom
        } else {
            Self::Baseline
        }
    }
}

/// The style of one stretch of inline text.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct TextStyle {
    /// Raw identifier of the element node this style belongs to, or zero.
    pub(crate) owner_node: u32,
    /// Font size in CSS pixels, which is the width and the height of a glyph.
    pub(crate) font_size: f32,
    /// The face the text draws with.
    pub(crate) face: FaceKind,
    /// Height of the line box this text asks for, in CSS pixels.
    pub(crate) line_height: f32,
    /// Extra space after every character, in CSS pixels.
    letter_spacing: f32,
    /// Extra space of a space, in CSS pixels.
    word_spacing: f32,
    /// Text color as 8-bit sRGB with straight alpha.
    pub(crate) color: [u8; 4],
    /// False when `visibility` is `hidden` or `collapse`.
    pub(crate) visible: bool,
    /// How the text treats white space.
    pub(crate) white_space: WhiteSpace,
    /// True when a word may break between two glyphs to avoid overflow, from
    /// `overflow-wrap` or `word-break`.
    pub(crate) break_words: bool,
    /// `word-break: break-all`, which breaks between any two glyphs.
    pub(crate) break_all: bool,
    /// True when a break is allowed between any two glyphs, as `word-break:
    /// break-all` or `line-break: anywhere` asks.
    pub(crate) break_anywhere: bool,
    /// True when a break is allowed before a preserved space, as
    /// `overflow-wrap: break-word` or `line-break: anywhere` asks.
    pub(crate) break_space: bool,
    /// How `line-break` treats non-starter punctuation.
    pub(crate) line_break: LineBreakMode,
    /// True when a break between two glyphs lowers the min-content width.
    pub(crate) breaks_min_content: bool,
    /// True for `word-break: keep-all`, which forbids glyph breaks.
    pub(crate) keep_all: bool,
    /// True for `word-break: auto-phrase`, which breaks at phrase boundaries.
    pub(crate) auto_phrase: bool,
    /// Character case and width transform.
    pub(crate) transform: TextTransform,
    /// True when `direction` is `rtl`.
    pub(crate) rtl: bool,
    /// The explicit bidi scope `unicode-bidi` asks for.
    pub(crate) bidi: BidiKind,
    /// Raise of the text from `vertical-align`, in CSS pixels, positive up.
    pub(crate) vertical: f32,
    /// Keyword of `vertical-align` that a vertical writing mode places by.
    pub(crate) vertical_keyword: VerticalAlign,
    /// Font size of the parent box, in CSS pixels; `text-top` and
    /// `text-bottom` align the content area against it.
    pub(crate) parent_font_size: f32,
    /// Decoration lines of this text, from `text-decoration-*`.
    pub(crate) decoration: Option<Decoration>,
    /// Number of character cells between two tab stops, from `tab-size`.
    tab_size: f32,
    /// The pixel length of one tab stop when `tab-size` gives a length.
    tab_length: Option<f32>,
    /// Vertical offset of the underline and the overline, in CSS pixels.
    underline_offset: f32,
    /// `[start, end]` shortening of the decoration lines.
    pub(crate) inset: [Inset; 2],
    /// True when `box-decoration-break: clone` resolves the decoration per
    /// fragment instead of across the whole inline box.
    pub(crate) decoration_clone: bool,
    /// What the inline element paints behind this text, when it declares a
    /// background or a border.
    pub(crate) paint: Option<InlinePaint>,
    /// Left padding of the inline element, in CSS pixels.
    pub(crate) left_padding: f32,
    /// Right padding of the inline element, in CSS pixels.
    pub(crate) right_padding: f32,
    /// Left margin of the inline element, in CSS pixels; negative pulls in.
    pub(crate) left_margin: f32,
    /// Right margin of the inline element, in CSS pixels; negative pulls in.
    pub(crate) right_margin: f32,
    /// Left border width of the inline element, in CSS pixels.
    pub(crate) left_border: f32,
    /// Right border width of the inline element, in CSS pixels.
    pub(crate) right_border: f32,
    /// True when the writing mode runs the inline axis down the page.
    pub(crate) vertical_mode: bool,
    /// True when a vertical writing mode stacks its lines right to left, as
    /// `vertical-rl` and `sideways-rl` do.
    pub(crate) vertical_rl: bool,
    /// True when a soft hyphen may break the word, from `hyphens`.
    pub(crate) hyphenate: bool,
}

/// Returns the width of one side of an inline border, in CSS pixels.
///
/// A side whose style is `none` or `hidden` has no width, whatever width its
/// longhand names.
fn side_border(
    style: &ComputedStyle<'_>,
    width: PropertyId,
    kind: PropertyId,
    font_size: f32,
) -> f32 {
    let side_style = style.get(kind).trim();
    if side_style.is_empty()
        || side_style.eq_ignore_ascii_case("none")
        || side_style.eq_ignore_ascii_case("hidden")
    {
        return 0.0;
    }
    spacing(style.get(width), font_size).max(0.0)
}

/// Reads `text-transform` into the forms the text pass applies.
fn transform(text: &str) -> TextTransform {
    let text = text.trim();
    if text.eq_ignore_ascii_case("uppercase") {
        TextTransform::Uppercase
    } else if text.eq_ignore_ascii_case("lowercase") {
        TextTransform::Lowercase
    } else if text.eq_ignore_ascii_case("capitalize") {
        TextTransform::Capitalize
    } else if text.eq_ignore_ascii_case("full-width") {
        TextTransform::FullWidth
    } else if text.eq_ignore_ascii_case("math-auto") {
        TextTransform::MathAuto
    } else {
        TextTransform::None
    }
}

/// Returns the numeric value of a computed `font-weight`.
fn weight_value(weight: &str) -> u16 {
    let weight = weight.trim();
    if weight.eq_ignore_ascii_case("bold") || weight.eq_ignore_ascii_case("bolder") {
        return 700;
    }
    if weight.eq_ignore_ascii_case("normal")
        || weight.eq_ignore_ascii_case("lighter")
        || weight.is_empty()
    {
        return 400;
    }
    weight.parse::<u16>().unwrap_or(400).clamp(1, 1000)
}

/// Reports whether a computed `font-style` asks for an italic or oblique face.
fn style_is_italic(style: &str) -> bool {
    let style = style.trim();
    style.eq_ignore_ascii_case("italic")
        || style.eq_ignore_ascii_case("oblique")
        || style.to_ascii_lowercase().starts_with("oblique ")
}

impl TextStyle {
    /// Reads the text properties of one element whose font size is resolved.
    ///
    /// `inherited_line_height` is the computed `line-height` of the parent, for
    /// the `inherit`, `unset` and `revert` keywords.
    pub(crate) fn read(
        style: Option<&ComputedStyle<'_>>,
        font_size: f32,
        fonts: &FontSet,
        inherited_line_height: f32,
        parent_font_size: f32,
    ) -> Self {
        let Some(style) = style else {
            let face = match fonts.default_font() {
                Some(id) => FaceKind::Face(id),
                None => FaceKind::Ahem,
            };
            return Self {
                owner_node: 0,
                font_size,
                face,
                line_height: font_size * NORMAL_LINE_HEIGHT,
                letter_spacing: 0.0,
                word_spacing: 0.0,
                color: [0, 0, 0, 255],
                visible: true,
                white_space: WhiteSpace::Normal,
                break_words: false,
                break_all: false,
                break_anywhere: false,
                break_space: false,
                line_break: LineBreakMode::Auto,
                breaks_min_content: false,
                keep_all: false,
                auto_phrase: false,
                transform: TextTransform::None,
                vertical: 0.0,
                vertical_keyword: VerticalAlign::Baseline,
                parent_font_size,
                rtl: false,
                bidi: BidiKind::Normal,
                decoration: None,
                tab_size: 8.0,
                tab_length: None,
                underline_offset: 0.0,
                inset: [Inset::Px(0.0), Inset::Px(0.0)],
                decoration_clone: false,
                paint: None,
                left_padding: 0.0,
                right_padding: 0.0,
                left_margin: 0.0,
                right_margin: 0.0,
                left_border: 0.0,
                right_border: 0.0,
                vertical_mode: false,
                vertical_rl: false,
                hyphenate: true,
            };
        };
        let color = color::parse(style.get(PropertyId::Color)).unwrap_or([0, 0, 0, 255]);
        let visibility = style.get(PropertyId::Visibility).trim();
        let visible = !visibility.eq_ignore_ascii_case("hidden")
            && !visibility.eq_ignore_ascii_case("collapse");
        let decoration = decoration(style, color, font_size).map(|mut decoration| {
            decoration.offset =
                underline_offset(style.get(PropertyId::TextUnderlineOffset), font_size);
            decoration
        });
        let overflow_wrap = style.get(PropertyId::OverflowWrap);
        let word_break = style.get(PropertyId::WordBreak);
        let break_words = overflow_wrap.eq_ignore_ascii_case("break-word")
            || overflow_wrap.eq_ignore_ascii_case("anywhere")
            || word_break.eq_ignore_ascii_case("break-all")
            || word_break.eq_ignore_ascii_case("break-word");
        let line_break = style.get(PropertyId::LineBreak);
        let line_break_mode = if line_break.trim().eq_ignore_ascii_case("loose") {
            LineBreakMode::Loose
        } else if line_break.trim().eq_ignore_ascii_case("normal") {
            LineBreakMode::Normal
        } else if line_break.trim().eq_ignore_ascii_case("strict") {
            LineBreakMode::Strict
        } else if line_break.trim().eq_ignore_ascii_case("anywhere") {
            LineBreakMode::Anywhere
        } else {
            LineBreakMode::Auto
        };
        let keep_all = word_break.trim().eq_ignore_ascii_case("keep-all");
        let auto_phrase = word_break.trim().eq_ignore_ascii_case("auto-phrase");
        let break_anywhere = word_break.eq_ignore_ascii_case("break-all")
            || line_break.eq_ignore_ascii_case("anywhere");
        let break_all = word_break.eq_ignore_ascii_case("break-all");
        let break_space = overflow_wrap.eq_ignore_ascii_case("break-word")
            || overflow_wrap.eq_ignore_ascii_case("anywhere")
            || word_break.eq_ignore_ascii_case("break-word")
            || line_break.eq_ignore_ascii_case("anywhere");
        let breaks_min_content = overflow_wrap.eq_ignore_ascii_case("anywhere")
            || word_break.eq_ignore_ascii_case("break-all")
            || word_break.eq_ignore_ascii_case("break-word");
        let declared = style.get(PropertyId::LineHeight).trim();
        let line_height = if declared.eq_ignore_ascii_case("inherit")
            || declared.eq_ignore_ascii_case("unset")
            || declared.eq_ignore_ascii_case("revert")
        {
            inherited_line_height
        } else if declared.eq_ignore_ascii_case("initial") {
            font_size * NORMAL_LINE_HEIGHT
        } else {
            value_line_height(declared, font_size)
        };
        // In a vertical writing mode the inline axis runs down the page, so
        // the left and right borders lie on the block axis and add no advance
        // to the line.
        let writing = style
            .get(PropertyId::WritingMode)
            .trim()
            .to_ascii_lowercase();
        let vertical_mode = matches!(
            writing.as_str(),
            "vertical-rl" | "vertical-lr" | "sideways-rl" | "sideways-lr"
        );
        let vertical_rl = matches!(writing.as_str(), "vertical-rl" | "sideways-rl");
        let weight = weight_value(style.get(PropertyId::FontWeight));
        let italic = style_is_italic(style.get(PropertyId::FontStyle));
        Self {
            owner_node: 0,
            font_size,
            face: match fonts.resolve(style.get(PropertyId::FontFamily), weight, italic) {
                Some(id) => FaceKind::Face(id),
                None => FaceKind::Ahem,
            },
            line_height,
            letter_spacing: spacing(style.get(PropertyId::LetterSpacing), font_size),
            word_spacing: spacing(style.get(PropertyId::WordSpacing), font_size),
            color,
            visible,
            white_space: white_space(style),
            break_words,
            break_all,
            break_anywhere,
            break_space,
            line_break: line_break_mode,
            breaks_min_content,
            keep_all,
            auto_phrase,
            transform: transform(style.get(PropertyId::TextTransform)),
            vertical: text_vertical(
                style.get(PropertyId::VerticalAlign),
                effective_alignment(style),
                line_height,
                font_size,
                parent_font_size,
            ),
            vertical_keyword: VerticalAlign::read(style.get(PropertyId::VerticalAlign)),
            parent_font_size,
            rtl: style
                .get(PropertyId::Direction)
                .trim()
                .eq_ignore_ascii_case("rtl"),
            bidi: BidiKind::read(style.get(PropertyId::UnicodeBidi)),
            decoration,
            tab_size: tab_size(style.get(PropertyId::TabSize), font_size).0,
            tab_length: tab_size(style.get(PropertyId::TabSize), font_size).1,
            underline_offset: underline_offset(
                style.get(PropertyId::TextUnderlineOffset),
                font_size,
            ),
            inset: inset(style.get(PropertyId::TextDecorationInset), font_size),
            decoration_clone: style
                .get(PropertyId::BoxDecorationBreak)
                .trim()
                .eq_ignore_ascii_case("clone"),
            paint: inline_paint(style, color, font_size),
            // The inline-axis edges of an inline element take room in the
            // line. In a vertical writing mode the inline axis runs down the
            // page, so the top and bottom margins, padding and borders are
            // the start and end edges of the line.
            left_padding: spacing(
                style.get(if vertical_mode {
                    PropertyId::PaddingTop
                } else {
                    PropertyId::PaddingLeft
                }),
                font_size,
            )
            .max(0.0),
            right_padding: spacing(
                style.get(if vertical_mode {
                    PropertyId::PaddingBottom
                } else {
                    PropertyId::PaddingRight
                }),
                font_size,
            )
            .max(0.0),
            left_margin: spacing(
                style.get(if vertical_mode {
                    PropertyId::MarginTop
                } else {
                    PropertyId::MarginLeft
                }),
                font_size,
            ),
            right_margin: spacing(
                style.get(if vertical_mode {
                    PropertyId::MarginBottom
                } else {
                    PropertyId::MarginRight
                }),
                font_size,
            ),
            left_border: side_border(
                style,
                if vertical_mode {
                    PropertyId::BorderTopWidth
                } else {
                    PropertyId::BorderLeftWidth
                },
                if vertical_mode {
                    PropertyId::BorderTopStyle
                } else {
                    PropertyId::BorderLeftStyle
                },
                font_size,
            ),
            right_border: side_border(
                style,
                if vertical_mode {
                    PropertyId::BorderBottomWidth
                } else {
                    PropertyId::BorderRightWidth
                },
                if vertical_mode {
                    PropertyId::BorderBottomStyle
                } else {
                    PropertyId::BorderRightStyle
                },
                font_size,
            ),
            vertical_mode,
            vertical_rl,
            hyphenate: !style
                .get(PropertyId::Hyphens)
                .trim()
                .eq_ignore_ascii_case("none"),
        }
    }

    /// The advance of a tab written at `position` of its line box.
    ///
    /// A tab reaches the next tab stop, and the stops sit every `tab_size`
    /// character cells from the start of the line box, as CSS says. The
    /// position includes the `text-indent` of the line. When the position is
    /// closer to the next stop than half a `ch`, the tab skips that stop and
    /// reaches the one after it.
    pub(crate) fn tab_advance(self, position: f32, fonts: &FontSet) -> f32 {
        let stop = match self.tab_length {
            Some(pixels) => pixels,
            None => self.tab_size * self.space_width(fonts),
        }
        .max(1.0);
        let mut next = ((position / stop).floor() + 1.0) * stop;
        let half_ch = 0.5 * self.glyph_width('0', fonts);
        if next - position < half_ch {
            next += stop;
        }
        (next - position).max(0.0)
    }

    /// Resolves the shortening of the decoration lines against a line width.
    pub(crate) fn resolved_inset(self, width: f32) -> [f32; 2] {
        // A negative inset extends the line past the edge, so the sign stays.
        self.inset.map(|value| match value {
            Inset::Px(pixels) => pixels,
            Inset::Percent(share) => width * share,
        })
    }

    /// The advance of one glyph of `character`, spacing included.
    pub(crate) fn glyph_width(self, character: char, fonts: &FontSet) -> f32 {
        let body = match self.face {
            FaceKind::Ahem => self.font_size,
            FaceKind::Face(id) => fonts.advance(id, character, self.font_size),
        };
        (body + self.letter_spacing).max(0.0)
    }

    /// The letter spacing this style adds after a character.
    ///
    /// CSS does not add it at the end of a line, so a line drops it from its
    /// last glyph.
    pub(crate) fn spacing_after(self) -> f32 {
        self.letter_spacing.max(0.0)
    }

    /// The width of the glyph itself, without the letter spacing that follows
    /// it. A line can end after this width: its spacing falls off the end.
    pub(crate) fn glyph_body(self, character: char, fonts: &FontSet) -> f32 {
        self.glyph_width(character, fonts) - self.spacing_after()
    }

    /// The width of a space without the letter spacing that follows it.
    pub(crate) fn space_body(self, fonts: &FontSet) -> f32 {
        (self.space_width(fonts) - self.spacing_after()).max(0.0)
    }

    /// The advance of one space, which paints nothing in Ahem.
    pub(crate) fn space_width(self, fonts: &FontSet) -> f32 {
        let body = match self.face {
            FaceKind::Ahem => self.font_size,
            FaceKind::Face(id) => fonts.advance(id, ' ', self.font_size),
        };
        (body + self.letter_spacing + self.word_spacing).max(0.0)
    }

    /// The real face of the style, or `None` for synthetic Ahem glyphs.
    pub(crate) fn face_id(self) -> Option<u16> {
        match self.face {
            FaceKind::Ahem => None,
            FaceKind::Face(id) => Some(id),
        }
    }
}

/// Returns the alignment-baseline name that applies to the text of `style`.
///
/// A `baseline` alignment-baseline defers to the inherited `dominant-baseline`
/// of the element; an explicit alignment-baseline wins.
pub(crate) fn effective_alignment<'a>(style: &'a ComputedStyle<'a>) -> &'a str {
    let alignment = style.get(PropertyId::AlignmentBaseline);
    if alignment.trim().is_empty() || alignment.eq_ignore_ascii_case("baseline") {
        let dominant = style.get(PropertyId::DominantBaseline);
        if !dominant.trim().is_empty() && !dominant.eq_ignore_ascii_case("auto") {
            return dominant;
        }
    }
    alignment
}

/// The raise of one text run from `vertical-align` and `alignment-baseline`.
///
/// A keyword of `vertical-align` other than `baseline` wins over
/// `alignment-baseline`. A length, a percentage or `baseline` keeps the
/// alignment move and adds the shift on top of it.
fn text_vertical(
    vertical: &str,
    alignment: &str,
    line_height: f32,
    font_size: f32,
    parent_font_size: f32,
) -> f32 {
    let vertical = vertical.trim();
    let alignment = alignment.trim();
    let shift = vertical_align(vertical, line_height, font_size);
    let keyword = matches!(
        vertical.to_ascii_lowercase().as_str(),
        "middle" | "bottom" | "text-bottom" | "sub" | "super" | "top" | "text-top"
    );
    if keyword {
        return shift;
    }
    let aligned = if alignment.eq_ignore_ascii_case("text-top")
        || alignment.eq_ignore_ascii_case("text-before-edge")
        || alignment.eq_ignore_ascii_case("text-over")
    {
        0.8 * (parent_font_size - font_size)
    } else if alignment.eq_ignore_ascii_case("text-bottom")
        || alignment.eq_ignore_ascii_case("text-after-edge")
        || alignment.eq_ignore_ascii_case("text-under")
    {
        0.2 * (font_size - parent_font_size)
    } else {
        0.0
    };
    shift + aligned
}

/// Reads `white-space` with the wrap style from `text-wrap`.
fn white_space(style: &ComputedStyle<'_>) -> WhiteSpace {
    let base = WhiteSpace::read(style.get(PropertyId::WhiteSpace));
    let wrap = style.get(PropertyId::TextWrap);
    let nowrap = wrap
        .split_whitespace()
        .any(|word| word.eq_ignore_ascii_case("nowrap"));
    if !nowrap {
        return base;
    }
    match base {
        WhiteSpace::Normal | WhiteSpace::NoWrap => WhiteSpace::NoWrap,
        WhiteSpace::PreWrap | WhiteSpace::Pre => WhiteSpace::Pre,
        WhiteSpace::PreLine | WhiteSpace::BreakSpaces => WhiteSpace::PreLine,
    }
}

impl TextStyle {
    /// Reports whether a line may break between two adjacent glyphs of
    /// this text, honoring `word-break: keep-all` and `auto-phrase`.
    pub(crate) fn breaks_between(&self, before: char, after: char) -> bool {
        if self.keep_all {
            return false;
        }
        if self.auto_phrase && crate::text::lines::wide(before) && crate::text::lines::wide(after) {
            return crate::text::lines::phrase_break(before, after);
        }
        crate::text::lines::breaks_between(before, after, self.line_break)
    }
}
