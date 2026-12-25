//! A small static sample of paused CSS filter animations.
//!
//! The layout does not animate over wall clock time. A paused animation with a
//! negative delay has one fixed time, so this module resolves the `@keyframes`
//! frame at that time and writes the interpolated `filter` or
//! `backdrop-filter` value into the computed style.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use crate::stylesheet::{Keyframe, StyleSheet};
use std::borrow::Cow;

/// Applies the paused animation of one element to its computed style.
pub(crate) fn apply<'a>(style: &mut ComputedStyle<'a>, sheets: &[&StyleSheet<'a>]) {
    let name = first_name(style.get(PropertyId::AnimationName));
    let Some(name) = name else {
        return;
    };
    if !style
        .get(PropertyId::AnimationPlayState)
        .trim()
        .eq_ignore_ascii_case("paused")
    {
        return;
    }
    let duration = seconds(style.get(PropertyId::AnimationDuration));
    if duration <= 0.0 {
        return;
    }
    let Some(keyframes) = sheets.iter().rev().find_map(|sheet| sheet.keyframes(name)) else {
        return;
    };
    let delay = seconds(style.get(PropertyId::AnimationDelay));
    let elapsed = (-delay).max(0.0);
    let iteration = (elapsed / duration).floor();
    let count = iteration_count(style.get(PropertyId::AnimationIterationCount));
    if iteration >= count {
        return;
    }
    let mut progress = (elapsed - iteration * duration) / duration;
    if style
        .get(PropertyId::AnimationDirection)
        .trim()
        .eq_ignore_ascii_case("reverse")
        || (style
            .get(PropertyId::AnimationDirection)
            .trim()
            .eq_ignore_ascii_case("alternate")
            && (iteration as i64) % 2 == 1)
    {
        progress = 1.0 - progress;
    }
    let mut frames: Vec<&Keyframe<'a>> = keyframes.frames.iter().collect();
    frames.sort_by(|a, b| a.offset.total_cmp(&b.offset));
    let Some((lower, upper, t)) = bracket(&frames, progress) else {
        return;
    };
    for declaration in &lower.declarations {
        let property = match declaration.name() {
            name if name.eq_ignore_ascii_case("filter") => PropertyId::Filter,
            name if name.eq_ignore_ascii_case("backdrop-filter") => PropertyId::BackdropFilter,
            _ => continue,
        };
        let to = upper
            .declarations
            .iter()
            .find(|other| other.name().eq_ignore_ascii_case(declaration.name()))
            .map_or("none", |other| other.value());
        let value = interpolate_list(declaration.value(), to, t);
        style.set(property, Cow::Owned(value));
    }
}

/// Reads the first animation name, when it is not `none`.
fn first_name(value: &str) -> Option<&str> {
    let name = value.split(',').next()?.trim();
    (!name.is_empty() && !name.eq_ignore_ascii_case("none")).then_some(name)
}

/// Reads a time in seconds from `s` or `ms`.
fn seconds(value: &str) -> f32 {
    let text = value.trim();
    if let Some(number) = text.strip_suffix("ms") {
        return number.trim().parse::<f32>().map_or(0.0, |n| n / 1000.0);
    }
    if let Some(number) = text.strip_suffix('s') {
        return number.trim().parse::<f32>().unwrap_or(0.0);
    }
    0.0
}

/// Reads an iteration count; `infinite` is a large number.
fn iteration_count(value: &str) -> f32 {
    let text = value.trim();
    if text.eq_ignore_ascii_case("infinite") {
        return 1.0e9;
    }
    text.parse::<f32>().unwrap_or(1.0)
}

/// Finds the frames around one progress and the local fraction.
fn bracket<'a, 'b>(
    frames: &'b [&'a Keyframe<'a>],
    progress: f32,
) -> Option<(&'b &'a Keyframe<'a>, &'b &'a Keyframe<'a>, f32)> {
    let first = frames.first()?;
    let last = frames.last()?;
    if progress <= first.offset {
        return Some((first, last, 0.0));
    }
    if progress >= last.offset {
        return Some((first, last, 1.0));
    }
    for pair in frames.windows(2) {
        let (lower, upper) = (pair.first()?, pair.last()?);
        if progress >= lower.offset && progress <= upper.offset {
            let span = upper.offset - lower.offset;
            let t = if span <= 0.0 {
                0.0
            } else {
                (progress - lower.offset) / span
            };
            return Some((lower, upper, t));
        }
    }
    Some((first, last, 0.0))
}

/// One parsed filter function: its lowercase name and argument text.
struct Function<'a> {
    name: &'a str,
    inner: &'a str,
}

/// Splits a filter list into its top-level functions.
fn functions(text: &str) -> Vec<Function<'_>> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut index = 0usize;
    while index < bytes.len() {
        while index < bytes.len() && (bytes[index] as char).is_ascii_whitespace() {
            index += 1;
        }
        if index >= bytes.len() {
            break;
        }
        let start = index;
        while index < bytes.len() && (bytes[index].is_ascii_alphanumeric() || bytes[index] == b'-')
        {
            index += 1;
        }
        if index >= bytes.len() || bytes[index] != b'(' {
            index += 1;
            continue;
        }
        let name = &text[start..index];
        index += 1;
        let inner_start = index;
        let mut depth = 1usize;
        while index < bytes.len() && depth > 0 {
            match bytes[index] {
                b'(' => depth += 1,
                b')' => depth -= 1,
                _ => {}
            }
            index += 1;
        }
        let inner_end = index.saturating_sub(1);
        if inner_end >= inner_start {
            out.push(Function {
                name: &text[start..start + name.len()],
                inner: &text[inner_start..inner_end],
            });
        }
    }
    out
}

/// Interpolates two filter lists at fraction `t`.
fn interpolate_list(from: &str, to: &str, t: f32) -> String {
    let from_trim = from.trim();
    let to_trim = to.trim();
    let from_none = from_trim.eq_ignore_ascii_case("none");
    let to_none = to_trim.eq_ignore_ascii_case("none");
    if from_none && to_none {
        return "none".to_owned();
    }
    let (left, right, t) = if from_none {
        (functions(to_trim), Vec::new(), 1.0 - t)
    } else if to_none {
        (functions(from_trim), Vec::new(), t)
    } else {
        (functions(from_trim), functions(to_trim), t)
    };
    let mut out = Vec::new();
    for (index, function) in left.iter().enumerate() {
        let target = match right.get(index) {
            Some(other) if other.name.eq_ignore_ascii_case(function.name) => Some(other.inner),
            _ => None,
        };
        let name = function.name.to_ascii_lowercase();
        let inner = if name == "drop-shadow" {
            shadow(function.inner, target, t)
        } else {
            interpolate_argument(&name, function.inner, target, t)
        };
        out.push(format!("{}({})", function.name, inner));
    }
    if out.is_empty() {
        "none".to_owned()
    } else {
        out.join(" ")
    }
}

/// The identity argument of one filter function in the unit of `from`.
fn identity(name: &str, from: &str) -> f32 {
    match name {
        "blur" => 0.0,
        "hue-rotate" => 0.0,
        "grayscale" | "invert" | "sepia" => 0.0,
        "brightness" | "contrast" | "opacity" | "saturate" => {
            if from.trim().ends_with('%') {
                100.0
            } else {
                1.0
            }
        }
        _ => 0.0,
    }
}

/// Interpolates one numeric argument, keeping the unit of `from`.
fn interpolate_argument(name: &str, from: &str, to: Option<&str>, t: f32) -> String {
    let from = from.trim();
    let (start, unit) = number_unit(from);
    let end = match to {
        Some(to) => number_unit(to.trim()).0,
        None => identity(name, from),
    };
    let value = start + (end - start) * t;
    format!("{}{}", number(value), unit)
}

/// Splits a numeric value with an optional unit.
fn number_unit(text: &str) -> (f32, &str) {
    let end = text
        .find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-' || c == '+'))
        .unwrap_or(text.len());
    let number = text[..end].parse::<f32>().unwrap_or(0.0);
    (number, &text[end..])
}

/// Formats a number without needless trailing zeros.
fn number(value: f32) -> String {
    let rounded = (value * 1000.0).round() / 1000.0;
    if (rounded - rounded.round()).abs() < f32::EPSILON {
        format!("{}", rounded.round() as i64)
    } else {
        format!("{}", rounded)
    }
}

/// Interpolates the arguments of one `drop-shadow()`.
fn shadow(from: &str, to: Option<&str>, t: f32) -> String {
    let parts: Vec<&str> = from.split_whitespace().collect();
    let target: Vec<&str> = to.unwrap_or("").split_whitespace().collect();
    let mut lengths = Vec::new();
    for (index, part) in parts.iter().take(3).enumerate() {
        let (start, unit) = number_unit(part);
        let end = target.get(index).map_or(0.0, |other| number_unit(other).0);
        lengths.push(format!("{}{}", number(start + (end - start) * t), unit));
    }
    let alpha = if to.is_some() { 1.0 } else { 1.0 - t };
    format!("{} rgba(0, 0, 0, {})", lengths.join(" "), number(alpha))
}
