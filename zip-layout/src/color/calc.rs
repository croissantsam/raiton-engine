//! CSS math functions: `calc()`, `min()`, `max()`, `clamp()` and friends.
//!
//! A gradient stop position, a `clip-path` coordinate and a shadow length may
//! be a math expression over lengths, percentages or angles. This module
//! evaluates one expression into pixels or degrees. The unit system is fixed
//! by the caller: in length mode `%` resolves against a base length and font
//! relative units against the font of the element, while in angle mode `%`
//! resolves against a full turn and only angle units are read.
//!
//! The evaluator keeps track of dimension: a unitless number stays a number,
//! and a value with a unit stays a length or an angle. Addition and
//! subtraction require the same dimension, multiplication needs one operand
//! without a unit, and division produces a unitless ratio. An expression the
//! reader does not understand returns `None`, so a box paints nothing rather
//! than a guessed value. An infinite or not-a-number result is kept, as CSS
//! keeps it: a stop at infinity is legal and behaves as CSS says.
mod lexer;
mod parser;

use lexer::tokens;
use parser::Parser;

/// The units a math expression resolves against.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Units {
    /// Value of `100%` in the target unit: pixels or degrees.
    percent: f64,
    /// Font size of the element, in pixels, for `em` and `ch`.
    font: f64,
    /// Line height of the element, in pixels, for `lh`.
    line_height: f64,
    /// True in angle mode, where the target unit is degrees.
    angle: bool,
}

impl Units {
    /// Units of a length in pixels, where `100%` is `percent_base` pixels.
    pub(crate) fn length(percent_base: f64, font: f64, line_height: f64) -> Self {
        Self {
            percent: percent_base,
            font,
            line_height,
            angle: false,
        }
    }

    /// Units of an angle in degrees, where `100%` is a full turn.
    pub(crate) fn angle() -> Self {
        Self {
            percent: 360.0,
            font: 0.0,
            line_height: 0.0,
            angle: true,
        }
    }
}

/// Evaluates a length expression into pixels.
///
/// A plain length (`12px`, `2em`, `50%`) and a math function both work.
pub(crate) fn eval_px(text: &str, percent_base: f64, font: f64, line_height: f64) -> Option<f64> {
    eval(text, Units::length(percent_base, font, line_height))
}

/// Evaluates a unitless expression such as a color channel calc().
pub(crate) fn eval_number(text: &str, font: f64, line_height: f64) -> Option<f64> {
    let tokens = tokens(text)?;
    let mut parser = Parser {
        tokens: &tokens,
        index: 0,
        units: Units::length(0.0, font, line_height),
    };
    let value = parser.expression()?;
    (parser.index == tokens.len() && value.number.is_finite()).then_some(value.number)
}

/// Evaluates an angle expression into degrees.
pub(crate) fn eval_angle(text: &str) -> Option<f64> {
    eval(text, Units::angle())
}

/// Evaluates one expression in the given units.
pub(crate) fn eval(text: &str, units: Units) -> Option<f64> {
    let tokens = tokens(text)?;
    if tokens.is_empty() {
        return None;
    }
    let mut parser = Parser {
        tokens: &tokens,
        index: 0,
        units,
    };
    let value = parser.expression()?;
    if parser.index != tokens.len() {
        return None;
    }
    if value.dimension {
        return Some(value.number);
    }
    // A unitless zero is a valid CSS length or angle; any other number is not.
    (value.number == 0.0).then_some(0.0)
}
