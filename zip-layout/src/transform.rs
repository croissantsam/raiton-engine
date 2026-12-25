//! Reading a 2D `transform` list into one matrix.
//!
//! CSS composes the functions of a `transform` list from right to left, so the
//! product of the list is `M1 * M2 * ... * Mn`. A percentage of `translate`
//! resolves against the border box, which is why this reader needs the final
//! size of the box: layout calls it once the box knows its width and height.
//!
//! Only 2D forms are read: `matrix`, `translate`, `translateX`, `translateY`,
//! `scale`, `scaleX`, `scaleY`, `rotate`, `skewX`, `skewY` and `skew`. A list
//! with a function this reader does not know gives no transform at all, never a
//! partial matrix, because a wrong matrix paints a wrong page.

use crate::font_size_px;
use crate::types::Transform;
use zip_style::{ComputedStyle, PropertyId};

mod parse;

use parse::{angle, factor, length, list};

/// The sizes a percentage and a font-relative unit resolve against.
#[derive(Clone, Copy, Debug)]
struct Basis {
    /// Width of the border box, for `%`, `em` and `ch`.
    width: f32,
    /// Height of the border box, for a vertical percentage.
    height: f32,
    /// Font size of the element.
    font: f32,
}

/// Reads `transform` and `transform-origin` of a box of `width` by `height`.
///
/// Returns `None` for `none`, for an empty list and for a form this reader does
/// not know. The matrix already includes the origin, so the painter applies it
/// to a point in viewport pixels.
pub(crate) fn of(style: Option<&ComputedStyle<'_>>, width: f32, height: f32) -> Option<Transform> {
    let style = style?;
    let basis = Basis {
        width,
        height,
        font: font_size_px(style),
    };
    let transform_text = style.get(PropertyId::Transform).trim();
    let base = if transform_text.is_empty() || transform_text.eq_ignore_ascii_case("none") {
        None
    } else {
        Some(list(transform_text, basis)?)
    };
    let translate = individual(style, PropertyId::Translate, basis)?;
    let rotate = individual(style, PropertyId::Rotate, basis)?;
    let scale = individual(style, PropertyId::Scale, basis)?;
    let mut matrix = base.unwrap_or(Matrix::IDENTITY);
    let mut found = base.is_some();
    for part in [scale, rotate, translate].into_iter().flatten() {
        matrix = part.multiply(matrix);
        found = true;
    }
    if !found {
        return None;
    }
    // `transform-box` moves the reference box that `transform-origin`
    // resolves against. On a CSS box, `content-box` and `fill-box` use the
    // content box, `stroke-box` and `view-box` act as the border box.
    let insets = match crate::transform_box(Some(style)) {
        crate::TransformBox::ContentBox | crate::TransformBox::FillBox => {
            let metrics = crate::horizontal_in(Some(style), basis.width, 0.0, None);
            [
                metrics.border_left + metrics.padding_left,
                metrics.border_top + metrics.padding_top,
            ]
        }
        _ => [0.0, 0.0],
    };
    let mut origin = origin(style.get(PropertyId::TransformOrigin), basis);
    origin[0] += insets[0];
    origin[1] += insets[1];
    Some(matrix.pivot(origin))
}

/// Reads one individual transform property: `translate`, `rotate` or `scale`.
///
/// `Ok`-like `None` means the property is `none` or empty, so it adds no matrix.
fn individual(
    style: &ComputedStyle<'_>,
    property: PropertyId,
    basis: Basis,
) -> Option<Option<Matrix>> {
    let text = style.get(property).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return Some(None);
    }
    let words: Vec<&str> = text.split_whitespace().collect();
    let matrix = if property == PropertyId::Translate {
        if words.is_empty() || words.len() > 3 {
            return Some(None);
        }
        let Some(x) = length(words[0], basis, true) else {
            return Some(None);
        };
        let y = match words.get(1) {
            Some(word) => match length(word, basis, false) {
                Some(value) => value,
                None => return Some(None),
            },
            None => 0.0,
        };
        Matrix {
            e: x,
            f: y,
            ..Matrix::IDENTITY
        }
    } else if property == PropertyId::Scale {
        if words.is_empty() || words.len() > 3 {
            return Some(None);
        }
        let Some(x) = factor(words[0]) else {
            return Some(None);
        };
        let y = match words.get(1) {
            Some(word) => match factor(word) {
                Some(value) => value,
                None => return Some(None),
            },
            None => x,
        };
        let z = match words.get(2) {
            Some(word) => match factor(word) {
                Some(value) => value,
                None => return Some(None),
            },
            None => 1.0,
        };
        if z == 0.0 {
            // A zero z scale makes the matrix non-invertible, so the box is
            // not rendered at all.
            return Some(Some(Matrix {
                a: 0.0,
                b: 0.0,
                c: 0.0,
                d: 0.0,
                e: 0.0,
                f: 0.0,
            }));
        }
        Matrix {
            a: x,
            d: y,
            ..Matrix::IDENTITY
        }
    } else if property == PropertyId::Rotate {
        let value = match words.as_slice() {
            [word] => *word,
            [axis, word] if axis.eq_ignore_ascii_case("z") => *word,
            _ => return Some(None),
        };
        let Some((sin, cos)) = angle(value).map(f32::sin_cos) else {
            return Some(None);
        };
        Matrix {
            a: cos,
            b: sin,
            c: -sin,
            d: cos,
            ..Matrix::IDENTITY
        }
    } else {
        return Some(None);
    };
    Some(Some(matrix))
}

/// One 2D matrix: `x' = a*x + c*y + e`, `y' = b*x + d*y + f`.
#[derive(Clone, Copy, Debug)]
struct Matrix {
    a: f32,
    b: f32,
    c: f32,
    d: f32,
    e: f32,
    f: f32,
}

impl Matrix {
    /// The identity, which paints the box where it already is.
    const IDENTITY: Self = Self {
        a: 1.0,
        b: 0.0,
        c: 0.0,
        d: 1.0,
        e: 0.0,
        f: 0.0,
    };

    /// Returns `self * other`, the product CSS writes from left to right.
    fn multiply(self, other: Self) -> Self {
        Self {
            a: self.a * other.a + self.c * other.b,
            b: self.b * other.a + self.d * other.b,
            c: self.a * other.c + self.c * other.d,
            d: self.b * other.c + self.d * other.d,
            e: self.a * other.e + self.c * other.f + self.e,
            f: self.b * other.e + self.d * other.f + self.f,
        }
    }

    /// Moves the matrix around a point, as `transform-origin` asks.
    fn pivot(self, origin: [f32; 2]) -> Transform {
        let (x, y) = (origin[0], origin[1]);
        Transform {
            a: self.a,
            b: self.b,
            c: self.c,
            d: self.d,
            e: self.e + x - (self.a * x + self.c * y),
            f: self.f + y - (self.b * x + self.d * y),
            origin,
        }
    }
}
/// Reads `transform-origin`, in CSS pixels from the top left of the box.
///
/// The form holds one or two values; the keywords `left`, `center`, `right`,
/// `top` and `bottom` mix with lengths and percentages. A form this reader does
/// not know gives the centre, which is the initial value of CSS.
fn origin(text: &str, basis: Basis) -> [f32; 2] {
    let centre = [basis.width / 2.0, basis.height / 2.0];
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("50%");
    let second = words.next();
    let vertical = first.eq_ignore_ascii_case("top") || first.eq_ignore_ascii_case("bottom");
    let across = match second {
        Some(second) if vertical => place(second, basis.width),
        Some(second) => place(first, basis.width).or_else(|| place(second, basis.width)),
        None if vertical => Some(basis.width / 2.0),
        None => place(first, basis.width),
    };
    let down = match second {
        Some(_) if vertical => place(first, basis.height),
        Some(second) => place(second, basis.height),
        None if vertical => place(first, basis.height),
        None => Some(basis.height / 2.0),
    };
    [
        across
            .filter(|value| value.is_finite())
            .unwrap_or(centre[0]),
        down.filter(|value| value.is_finite()).unwrap_or(centre[1]),
    ]
}

/// Returns one coordinate of the origin.
fn place(word: &str, extent: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("top") {
        return Some(0.0);
    }
    if word.eq_ignore_ascii_case("center") {
        return Some(extent / 2.0);
    }
    if word.eq_ignore_ascii_case("right") || word.eq_ignore_ascii_case("bottom") {
        return Some(extent);
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| extent * value / 100.0);
    }
    crate::pixel(word)
}
