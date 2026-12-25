//! Parsers for a `transform` list and its functions.

use super::{Basis, Matrix};
use crate::ROOT_FONT;

/// Returns the matrix of a `transform` list, or `None` for a form it does not
/// know.
pub(super) fn list(text: &str, basis: Basis) -> Option<Matrix> {
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return None;
    }
    let mut result = Matrix::IDENTITY;
    let mut found = false;
    for (name, arguments) in functions(text) {
        let step = step(name, arguments, basis)?;
        result = result.multiply(step);
        found = true;
    }
    found.then_some(result)
}

/// Splits a `transform` list into its functions and their arguments.
///
/// A word without a parenthesis, or a parenthesis that does not close, gives an
/// empty list, which reads as no transform.
fn functions(text: &str) -> Vec<(&str, &str)> {
    let mut result = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find('(') {
        let name = rest[..start].trim();
        let after = &rest[start + 1..];
        let Some(end) = after.find(')') else {
            return Vec::new();
        };
        let arguments = &after[..end];
        result.push((name, arguments));
        rest = after[end + 1..].trim();
        if rest.is_empty() {
            break;
        }
        if !rest.starts_with(|character: char| character.is_ascii_alphabetic()) {
            return Vec::new();
        }
    }
    if result.is_empty() {
        return Vec::new();
    }
    result
}

/// Returns the matrix of one transform function.
fn step(name: &str, arguments: &str, basis: Basis) -> Option<Matrix> {
    let name = name.trim();
    if name.eq_ignore_ascii_case("matrix") {
        let values = numbers(arguments)?;
        if values.len() != 6 {
            return None;
        }
        return Some(Matrix {
            a: values[0],
            b: values[1],
            c: values[2],
            d: values[3],
            e: values[4],
            f: values[5],
        });
    }
    let words = arguments.split(',').map(str::trim).collect::<Vec<_>>();
    if name.eq_ignore_ascii_case("translate") {
        let x = length(words.first()?, basis, true)?;
        let y = match words.get(1) {
            Some(word) if !word.is_empty() => length(word, basis, false)?,
            _ => 0.0,
        };
        return Some(Matrix {
            e: x,
            f: y,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("translatex") {
        return Some(Matrix {
            e: length(words.first()?, basis, true)?,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("translatey") {
        return Some(Matrix {
            f: length(words.first()?, basis, false)?,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("scale") {
        let x = factor(words.first()?)?;
        let y = match words.get(1) {
            Some(word) if !word.is_empty() => factor(word)?,
            _ => x,
        };
        return Some(Matrix {
            a: x,
            d: y,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("scalex") {
        return Some(Matrix {
            a: factor(words.first()?)?,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("scaley") {
        return Some(Matrix {
            d: factor(words.first()?)?,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("rotate") {
        let (sin, cos) = angle(words.first()?)?.sin_cos();
        return Some(Matrix {
            a: cos,
            b: sin,
            c: -sin,
            d: cos,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("skewx") {
        let (sin, cos) = angle(words.first()?)?.sin_cos();
        return Some(Matrix {
            c: sin / cos,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("skewy") {
        let (sin, cos) = angle(words.first()?)?.sin_cos();
        return Some(Matrix {
            b: sin / cos,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("skew") {
        let (sin, cos) = angle(words.first()?)?.sin_cos();
        let (down_sin, down_cos) = match words.get(1) {
            Some(word) if !word.is_empty() => angle(word)?.sin_cos(),
            _ => (0.0, 1.0),
        };
        return Some(Matrix {
            b: down_sin / down_cos,
            c: sin / cos,
            ..Matrix::IDENTITY
        });
    }
    None
}

/// Reads one length of a transform, against the width for a horizontal axis.
pub(super) fn length(word: &str, basis: Basis, horizontal: bool) -> Option<f32> {
    let word = word.trim();
    let axis = if horizontal {
        basis.width
    } else {
        basis.height
    };
    if let Some(percent) = word.strip_suffix('%') {
        let value = percent.trim().parse::<f32>().ok()?;
        let resolved = value / 100.0 * axis;
        return resolved.is_finite().then_some(resolved);
    }
    if let Some(pixels) = crate::pixel(word) {
        return Some(pixels);
    }
    for (suffix, unit) in [("rem", ROOT_FONT), ("em", basis.font), ("ch", basis.font)] {
        if let Some(number) = word.strip_suffix(suffix) {
            let value = number.trim().parse::<f32>().ok()?;
            return Some(value * unit);
        }
    }
    None
}

/// Reads one scale factor: a number, or a percentage of one.
///
/// `scale(50%)` is legal CSS and means half, which CSS writes as a percentage
/// of the natural size.
pub(super) fn factor(word: &str) -> Option<f32> {
    let word = word.trim();
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .filter(|value| value.is_finite())
            .map(|value| value / 100.0);
    }
    number(word)
}

/// Reads one number of `matrix`, `scale` and `skew`.
fn number(word: &str) -> Option<f32> {
    word.trim()
        .parse::<f32>()
        .ok()
        .filter(|value| value.is_finite())
}

/// Reads a list of numbers separated by commas or spaces.
fn numbers(text: &str) -> Option<Vec<f32>> {
    let words = text
        .split(|character: char| character == ',' || character.is_ascii_whitespace())
        .filter(|word| !word.is_empty())
        .map(number)
        .collect::<Option<Vec<f32>>>()?;
    (!words.is_empty()).then_some(words)
}

/// Reads an angle in radians: `deg`, `rad`, `grad` or `turn`.
pub(super) fn angle(word: &str) -> Option<f32> {
    let word = word.trim();
    for (suffix, factor) in [
        ("deg", std::f32::consts::PI / 180.0),
        ("grad", std::f32::consts::PI / 200.0),
        ("turn", std::f32::consts::TAU),
        ("rad", 1.0),
    ] {
        if let Some(value) = word.strip_suffix(suffix) {
            return value.trim().parse::<f32>().ok().map(|value| value * factor);
        }
    }
    None
}
