//! The `min()`, `max()` and `clamp()` length functions.
//!
//! Every argument is kept as a pixel part plus a percentage part, because a
//! percentage inside the list resolves against the base of the caller, and the
//! comparison needs that base. A list whose arguments are all pixels, or all
//! percentages, compares without a base and folds into one value at read time,
//! which is how a list of twenty arguments still fits here.

use super::Length;
use super::calc::{Sum, arguments, expression};

/// The most arguments the reader keeps while it compares.
const MAX: usize = 20;

/// The three length functions that compare their arguments.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Function {
    /// The smallest of the arguments.
    Min,
    /// The largest of the arguments.
    Max,
    /// The middle argument, kept between the other two.
    Clamp,
}

/// Reads a `min()`, `max()` or `clamp()` into a length.
///
/// `min()` and `max()` take one argument or more and `clamp()` takes three, as
/// CSS says. A list that compares without a base becomes one sum; a list that
/// mixes pixels and percentages keeps its arguments, up to four of them.
pub(super) fn read(kind: &str, inside: &str, font_size: f32, ch: f32) -> Option<Length> {
    let (kind, count) = parse(kind, inside)?;
    let mut args = [Sum::default(); MAX];
    evaluate(inside, font_size, ch, &mut args)?;
    if let Some(sum) = fold(kind, &args[..count]) {
        return Some(Length::Calc {
            px: sum.px,
            percent: sum.percent,
        });
    }
    if count > 4 {
        return None;
    }
    Some(Length::Function {
        kind,
        count: u8::try_from(count).ok()?,
        args: {
            let mut kept = [Sum::default(); 4];
            for (slot, value) in kept.iter_mut().zip(args) {
                *slot = value;
            }
            kept
        },
    })
}

/// Reads a nested length function into one sum, when its list compares without
/// a base.
pub(super) fn sum(kind: &str, inside: &str, font_size: f32, ch: f32) -> Option<Sum> {
    let (kind, count) = parse(kind, inside)?;
    let mut args = [Sum::default(); MAX];
    evaluate(inside, font_size, ch, &mut args)?;
    fold(kind, &args[..count])
}

/// Returns the function and the number of arguments it holds.
fn parse(kind: &str, inside: &str) -> Option<(Function, usize)> {
    let mut text = [""; MAX];
    let count = arguments(inside, &mut text)?;
    let kind = match kind {
        "min" => Function::Min,
        "max" => Function::Max,
        "clamp" => Function::Clamp,
        _ => return None,
    };
    if kind == Function::Clamp && count != 3 {
        return None;
    }
    (count <= MAX).then_some((kind, count))
}

/// Reads every argument of the list into `out`.
fn evaluate(inside: &str, font_size: f32, ch: f32, out: &mut [Sum; MAX]) -> Option<usize> {
    let mut text = [""; MAX];
    let count = arguments(inside, &mut text)?;
    for (slot, argument) in out.iter_mut().take(count).zip(text) {
        *slot = expression(argument, font_size, ch)?;
    }
    Some(count)
}

/// Compares the arguments that need no base, when they all share one kind.
///
/// A list of pixel arguments and a list of percentage arguments both compare
/// on their own; a mixed list needs the base of the caller and gives nothing
/// here.
fn fold(kind: Function, args: &[Sum]) -> Option<Sum> {
    let pixels = args.iter().all(|arg| arg.percent == 0.0);
    let percents = args.iter().all(|arg| arg.px == 0.0);
    if !pixels && !percents {
        return None;
    }
    let value = |sum: &Sum| if pixels { sum.px } else { sum.percent };
    let first = *args.first()?;
    let picked = match kind {
        Function::Min => args.iter().copied().fold(first, |left, right| {
            if value(&right) < value(&left) {
                right
            } else {
                left
            }
        }),
        Function::Max => args.iter().copied().fold(first, |left, right| {
            if value(&right) > value(&left) {
                right
            } else {
                left
            }
        }),
        Function::Clamp => {
            let low = *args.first()?;
            let middle = *args.get(1)?;
            let high = *args.get(2)?;
            if value(&middle) < value(&low) {
                low
            } else if value(&middle) > value(&high) {
                high
            } else {
                middle
            }
        }
    };
    picked.px.is_finite().then_some(picked)
}

/// Picks one value out of the arguments of a length function.
///
/// `clamp()` keeps the middle argument between the other two, and a low bound
/// above the high one wins, as CSS says.
pub(super) fn resolve(kind: Function, count: u8, args: &[Sum; 4], base: f32) -> Option<f32> {
    let mut values = [0.0; 4];
    for (index, value) in values.iter_mut().enumerate().take(usize::from(count)) {
        let argument = args.get(index)?;
        let resolved = argument.px + base * argument.percent;
        if !resolved.is_finite() {
            return None;
        }
        *value = resolved;
    }
    let count = usize::from(count);
    let first = *values.first()?;
    let result = match kind {
        Function::Min => values[..count].iter().copied().fold(first, f32::min),
        Function::Max => values[..count].iter().copied().fold(first, f32::max),
        Function::Clamp => {
            let middle = *values.get(1)?;
            let high = *values.get(2)?;
            if middle < first {
                first
            } else if middle > high {
                high
            } else {
                middle
            }
        }
    };
    result.is_finite().then_some(result)
}
