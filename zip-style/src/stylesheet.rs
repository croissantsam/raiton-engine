//! A stylesheet with parsed selectors, ready for the cascade.

use crate::supports;
use zip_css::{
    AtRule, Declaration, ParseError, SelectorList, parse_declarations, parse_selector_list,
    parse_stylesheet,
};

/// Depth of nested `@media` blocks that this crate flattens.
const MAX_MEDIA_DEPTH: usize = 4;

/// One style rule: its selector list and the declarations of its block.
#[derive(Clone, Debug)]
pub struct StyleRule<'a> {
    selectors: SelectorList,
    declarations: Vec<Declaration<'a>>,
    order: usize,
}

impl<'a> StyleRule<'a> {
    /// Returns the parsed selector list.
    pub fn selectors(&self) -> &SelectorList {
        &self.selectors
    }

    /// Returns the declarations in source order.
    pub fn declarations(&self) -> &[Declaration<'a>] {
        &self.declarations
    }

    /// Returns the position of the rule in its sheet, counting from zero.
    pub fn order(&self) -> usize {
        self.order
    }
}

/// One keyframe of an `@keyframes` rule.
#[derive(Clone, Debug)]
pub(crate) struct Keyframe<'a> {
    /// Offset from 0 to 1.
    pub(crate) offset: f32,
    /// Declarations of the keyframe.
    pub(crate) declarations: Vec<Declaration<'a>>,
}

/// One `@keyframes` rule: its name and its frames.
#[derive(Clone, Debug)]
pub(crate) struct Keyframes<'a> {
    /// The animation name, without quotes.
    pub(crate) name: String,
    /// The frames, in source order.
    pub(crate) frames: Vec<Keyframe<'a>>,
}

/// One `@position-try` rule: its dashed name and its declarations.
#[derive(Clone, Debug)]
pub(crate) struct PositionTryRule<'a> {
    /// The try-rule name, such as `--bottom`.
    pub(crate) name: String,
    /// The declarations of the rule, in source order.
    pub(crate) declarations: Vec<Declaration<'a>>,
}

impl PositionTryRule<'_> {
    /// Reports whether this rule answers one `position-try` name.
    pub(crate) fn matches(&self, name: &str) -> bool {
        self.name.eq_ignore_ascii_case(name.trim())
            || self
                .name
                .strip_prefix("--")
                .zip(name.trim().strip_prefix("--"))
                .is_some_and(|(left, right)| left.eq_ignore_ascii_case(right))
    }
}

/// A parsed stylesheet that can be cascaded.
///
/// A rule whose selector list is invalid is dropped and counted in
/// [`StyleSheet::skipped_rules`]. An `@media` block whose query applies to a
/// screen render of any size is flattened, so its rules reach the cascade.
/// The flattened rules come after the top-level rules, because the CSS parser
/// reports at-rules apart from the qualified rules. Other at-rules are kept
/// but not applied and counted in [`StyleSheet::at_rules`].
#[derive(Clone, Debug, Default)]
pub struct StyleSheet<'a> {
    rules: Vec<StyleRule<'a>>,
    skipped_rules: usize,
    at_rules: usize,
    keyframes: Vec<Keyframes<'a>>,
    position_tries: Vec<PositionTryRule<'a>>,
    viewport: Option<(f32, f32)>,
}

impl StyleSheet<'_> {
    /// Formats one list marker value in the named counter style.
    ///
    /// The custom styles come from the `@counter-style` rules of the last
    /// document that was computed on this thread. Layout calls this after
    /// the styles of a document are computed, so the styles match the page.
    pub fn format_marker(value: i32, style: &str) -> String {
        crate::content::format_marker_text(value, style)
    }

    /// Formats one counter value in the named counter style, with no suffix.
    pub fn format_counter(value: i32, style: &str) -> String {
        crate::content::format_counter_text(value, style)
    }
}

impl<'a> StyleSheet<'a> {
    /// Parses CSS text into a stylesheet.
    ///
    /// Returns the fatal parse error of `zip_css::parse_stylesheet`; ordinary
    /// CSS errors, including invalid selectors, are recovered from.
    pub fn parse(text: &'a str) -> Result<Self, ParseError> {
        let mut sheet = Self::default();
        sheet.add_stylesheet(text, 0)?;
        Ok(sheet)
    }

    /// Parses CSS text with an explicit viewport size for media queries.
    ///
    /// `width` and `height` are in CSS pixels. Media queries that depend on
    /// the viewport use this size instead of the default 800 by 600.
    pub fn parse_with_viewport(text: &'a str, width: f32, height: f32) -> Result<Self, ParseError> {
        let mut sheet = Self {
            viewport: Some((width, height)),
            ..Self::default()
        };
        sheet.add_stylesheet(text, 0)?;
        Ok(sheet)
    }

    /// Returns the viewport size used to evaluate media queries.
    fn viewport_size(&self) -> (f32, f32) {
        self.viewport.unwrap_or((800.0, 600.0))
    }

    /// Adds the qualified rules of one sheet and flattens the at-rules that
    /// apply, keeping the source order of the sheet.
    fn add_stylesheet(&mut self, text: &'a str, depth: usize) -> Result<(), ParseError> {
        let parsed = parse_stylesheet(text)?;
        let mut items: Vec<(usize, Result<&zip_css::QualifiedRule<'a>, &AtRule<'a>>)> = Vec::new();
        for rule in parsed.rules() {
            items.push((rule.order(), Ok(rule)));
        }
        for at_rule in parsed.at_rules() {
            items.push((at_rule.order(), Err(at_rule)));
        }
        items.sort_by_key(|(order, _)| *order);
        for (_, item) in items {
            match item {
                Ok(rule) => {
                    let Ok(selectors) = parse_selector_list(rule.prelude()) else {
                        self.skipped_rules += 1;
                        continue;
                    };
                    let order = self.rules.len();
                    self.rules.push(StyleRule {
                        selectors,
                        declarations: rule.declarations().to_vec(),
                        order,
                    });
                }
                Err(at_rule) => {
                    if at_rule.name().eq_ignore_ascii_case("keyframes")
                        || at_rule.name().eq_ignore_ascii_case("-webkit-keyframes")
                    {
                        self.add_keyframes(at_rule)?;
                    } else if at_rule.name().eq_ignore_ascii_case("position-try") {
                        self.add_position_try(at_rule);
                    } else if !self.flatten_media(at_rule, depth)? {
                        self.at_rules += 1;
                    }
                }
            }
        }
        Ok(())
    }

    /// Flattens one at-rule when it is an `@media` block that applies to the
    /// screen, an `@supports` block whose condition holds, and reports whether
    /// it did.
    fn flatten_media(&mut self, at_rule: &AtRule<'a>, depth: usize) -> Result<bool, ParseError> {
        if depth >= MAX_MEDIA_DEPTH {
            return Ok(false);
        }
        let applies = if at_rule.name().eq_ignore_ascii_case("media") {
            media_applies(at_rule.prelude(), self.viewport_size())
        } else if at_rule.name().eq_ignore_ascii_case("supports") {
            supports::condition_applies(at_rule.prelude())
        } else {
            false
        };
        if !applies {
            return Ok(false);
        }
        let Some(block) = at_rule.block() else {
            return Ok(false);
        };
        self.add_stylesheet(block, depth + 1)?;
        Ok(true)
    }

    /// Parses one `@keyframes` rule into the sheet.
    fn add_keyframes(&mut self, at_rule: &AtRule<'a>) -> Result<(), ParseError> {
        let Some(block) = at_rule.block() else {
            return Ok(());
        };
        let name = at_rule
            .prelude()
            .trim()
            .trim_matches(['"', '\''])
            .to_owned();
        if name.is_empty() {
            return Ok(());
        }
        let parsed = parse_stylesheet(block)?;
        let mut frames = Vec::new();
        for rule in parsed.rules() {
            let declarations = rule.declarations().to_vec();
            for part in rule.prelude().split(',') {
                let Some(offset) = keyframe_offset(part) else {
                    continue;
                };
                frames.push(Keyframe {
                    offset,
                    declarations: declarations.clone(),
                });
            }
        }
        if !frames.is_empty() {
            self.keyframes.push(Keyframes { name, frames });
        }
        Ok(())
    }

    /// Finds the last `@keyframes` rule with one name.
    pub(crate) fn keyframes(&self, name: &str) -> Option<&Keyframes<'a>> {
        self.keyframes.iter().rev().find(|rule| rule.name == name)
    }

    /// Parses one `@position-try` rule into the sheet.
    fn add_position_try(&mut self, at_rule: &AtRule<'a>) {
        let Some(block) = at_rule.block() else {
            return;
        };
        let name = at_rule
            .prelude()
            .trim()
            .trim_matches(['"', '\''])
            .to_owned();
        if !name.starts_with("--") {
            return;
        }
        let declarations = parse_declarations(block);
        self.position_tries
            .push(PositionTryRule { name, declarations });
    }

    /// Returns every `@position-try` rule of the sheet, in source order.
    pub(crate) fn position_tries(&self) -> &[PositionTryRule<'a>] {
        &self.position_tries
    }

    /// Returns the rules that the cascade uses, in source order.
    pub fn rules(&self) -> &[StyleRule<'a>] {
        &self.rules
    }

    /// Returns the number of rules dropped because their selector is invalid.
    pub fn skipped_rules(&self) -> usize {
        self.skipped_rules
    }

    /// Returns the number of at-rules that are not applied.
    pub fn at_rules(&self) -> usize {
        self.at_rules
    }

    /// Returns true when the sheet holds no usable rule.
    pub fn is_empty(&self) -> bool {
        self.rules.is_empty()
    }
}

/// Reports whether a media query list applies to an 800 by 600 screen.
///
/// The viewport of the reftest harness is 800 by 600 CSS pixels. Queries that
/// depend on user preferences or features the engine does not track are false
/// unless their `not` form turns them true, as CSS Conditional Rules says.
fn media_applies(prelude: &str, viewport: (f32, f32)) -> bool {
    let prelude = prelude.trim();
    if prelude.is_empty() {
        return false;
    }
    prelude
        .split(',')
        .any(|query| media_query_applies(query.trim(), viewport))
}

/// Evaluates one media query: optional `not`, a media type and features.
fn media_query_applies(query: &str, viewport: (f32, f32)) -> bool {
    let lower = query.to_ascii_lowercase();
    let (negated, rest) = match lower.strip_prefix("not ") {
        Some(rest) => (true, rest.trim()),
        None => (false, lower.as_str()),
    };
    let rest = rest.strip_prefix("only ").unwrap_or(rest).trim();
    if negated && rest.starts_with('(') {
        // The older media query grammar has no `not (feature)` form.
        return false;
    }
    let mut applies = true;
    let mut parts = split_and(rest);
    if let Some(first) = parts.next() {
        let first = first.trim();
        if !first.is_empty() && !first.starts_with('(') {
            if matches!(first, "and" | "or" | "only" | "not" | "layer") {
                return false;
            }
            applies = matches!(first, "all" | "screen");
        } else if !first.is_empty() {
            applies = feature_applies(first, viewport);
        }
    }
    for part in parts {
        applies = applies && feature_applies(part.trim(), viewport);
    }
    if negated { !applies } else { applies }
}

/// Splits a media query at top-level ` and ` keywords.
fn split_and(text: &str) -> impl Iterator<Item = &str> {
    let mut parts = Vec::new();
    let bytes = text.as_bytes();
    let mut depth = 0usize;
    let mut start = 0usize;
    let mut index = 0usize;
    while index < bytes.len() {
        match bytes[index] {
            b'(' => depth += 1,
            b')' => depth = depth.saturating_sub(1),
            b' ' if depth == 0 && text[index..].starts_with(" and ") => {
                parts.push(&text[start..index]);
                start = index + 5;
                index += 4;
            }
            _ => {}
        }
        index += 1;
    }
    parts.push(&text[start..]);
    parts.into_iter()
}

/// Evaluates one parenthesized media feature or nested condition.
fn feature_applies(text: &str, viewport: (f32, f32)) -> bool {
    let text = text.trim();
    let Some(inner) = text
        .strip_prefix('(')
        .and_then(|rest| rest.strip_suffix(')'))
    else {
        return false;
    };
    let inner = inner.trim();
    if inner.starts_with('(') || inner.to_ascii_lowercase().starts_with("not ") {
        return media_query_applies(inner, viewport);
    }
    // Support `or` between feature expressions.
    if let Some((left, right)) = split_top(inner, " or ") {
        return feature_applies(left, viewport) || feature_applies(right, viewport);
    }
    if let Some((left, right)) = split_top(inner, " and ") {
        return feature_applies(left, viewport) && feature_applies(right, viewport);
    }
    let (name, value) = match inner.split_once(':') {
        Some((name, value)) => (name.trim().to_ascii_lowercase(), Some(value.trim())),
        None => (inner.to_ascii_lowercase(), None),
    };
    let viewport_width = viewport.0;
    let viewport_height = viewport.1;
    let length =
        |value: &str| -> Option<f32> { media_length(value, viewport_width, viewport_height) };
    match name.as_str() {
        "width" => value.is_some_and(|value| length(value) == Some(viewport_width)),
        "height" => value.is_some_and(|value| length(value) == Some(viewport_height)),
        "min-width" | "device-width" | "min-device-width" => {
            value.is_some_and(|value| length(value).is_some_and(|v| viewport_width >= v))
        }
        "max-width" | "max-device-width" => {
            value.is_some_and(|value| length(value).is_some_and(|v| viewport_width <= v))
        }
        "min-height" | "device-height" | "min-device-height" => {
            value.is_some_and(|value| length(value).is_some_and(|v| viewport_height >= v))
        }
        "max-height" | "max-device-height" => {
            value.is_some_and(|value| length(value).is_some_and(|v| viewport_height <= v))
        }
        "orientation" => match value.map(str::to_ascii_lowercase).as_deref() {
            Some("landscape") => viewport_width >= viewport_height,
            Some("portrait") => viewport_height > viewport_width,
            _ => false,
        },
        "aspect-ratio" | "device-aspect-ratio" => {
            value.is_some_and(|value| ratio_applies(value, viewport_width / viewport_height))
        }
        "min-aspect-ratio" | "min-device-aspect-ratio" => {
            value.is_some_and(|value| ratio_at_least(value, viewport_width / viewport_height))
        }
        "max-aspect-ratio" | "max-device-aspect-ratio" => {
            value.is_some_and(|value| ratio_at_most(value, viewport_width / viewport_height))
        }
        "color" => value.is_none_or(|v| v.parse::<f32>().is_ok_and(|n| n >= 8.0)),
        "min-color" => value.is_some_and(|v| v.parse::<f32>().is_ok_and(|n| 8.0 >= n)),
        "max-color" => value.is_some_and(|v| v.parse::<f32>().is_ok_and(|n| 8.0 <= n)),
        "monochrome" => value.is_none_or(|v| v.parse::<f32>().is_ok_and(|n| n == 0.0)),
        "min-monochrome" => value.is_some_and(|v| v.parse::<f32>().is_ok_and(|n| 0.0 >= n)),
        "max-monochrome" => value.is_some_and(|v| v.parse::<f32>().is_ok_and(|n| 0.0 <= n)),
        "grid" => value.is_none_or(|v| v == "0"),
        "resolution" | "min-resolution" | "max-resolution" => value.is_some_and(|v| {
            !matches!(v.to_ascii_lowercase().as_str(), "infinite") && {
                let lower = v.to_ascii_lowercase();
                if let Some(x) = lower.strip_suffix("dppx") {
                    x.trim().parse::<f32>().is_ok_and(|n| n > 0.0 && n <= 2.0)
                } else if let Some(x) = lower.strip_suffix("dpi") {
                    x.trim().parse::<f32>().is_ok_and(|n| n > 0.0 && n <= 192.0)
                } else if let Some(x) = lower.strip_suffix("dpcm") {
                    x.trim().parse::<f32>().is_ok_and(|n| n > 0.0 && n <= 75.6)
                } else {
                    false
                }
            }
        }),
        "prefers-color-scheme" => value.is_some_and(|v| v.eq_ignore_ascii_case("light")),
        "prefers-reduced-motion" => value.is_some_and(|v| v.eq_ignore_ascii_case("no-preference")),
        "prefers-contrast" => value.is_some_and(|v| v.eq_ignore_ascii_case("no-preference")),
        "forced-colors" => value.is_some_and(|v| v.eq_ignore_ascii_case("none")),
        "inverted-colors" => value.is_some_and(|v| v.eq_ignore_ascii_case("none")),
        "hover" => value.is_some_and(|v| v.eq_ignore_ascii_case("hover")),
        "any-hover" => value.is_some_and(|v| v.eq_ignore_ascii_case("hover")),
        "pointer" => {
            value.is_some_and(|v| matches!(v.to_ascii_lowercase().as_str(), "fine" | "coarse"))
        }
        "any-pointer" => {
            value.is_some_and(|v| matches!(v.to_ascii_lowercase().as_str(), "fine" | "coarse"))
        }
        "color-gamut" => value.is_some_and(|v| v.eq_ignore_ascii_case("srgb")),
        "dynamic-range" => value.is_some_and(|v| v.eq_ignore_ascii_case("standard")),
        "video-dynamic-range" => value.is_some_and(|v| v.eq_ignore_ascii_case("standard")),
        "scripting" => value.is_some_and(|v| v.eq_ignore_ascii_case("enabled")),
        "update" => {
            value.is_some_and(|v| matches!(v.to_ascii_lowercase().as_str(), "fast" | "slow"))
        }
        "overflow-block" | "overflow-inline" => {
            value.is_some_and(|v| v.eq_ignore_ascii_case("scroll"))
        }
        "display-mode" => value.is_some_and(|v| v.eq_ignore_ascii_case("browser")),
        _ => false,
    }
}

/// Splits text at a top-level keyword, outside parentheses.
fn split_top<'a>(text: &'a str, needle: &str) -> Option<(&'a str, &'a str)> {
    let mut depth = 0usize;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            _ if depth == 0 && text[index..].starts_with(needle) => {
                return Some((&text[..index], &text[index + needle.len()..]));
            }
            _ => {}
        }
    }
    None
}

/// Reads a media query length in CSS pixels; `em` and `rem` use 16px.
fn media_length(value: &str, viewport_width: f32, viewport_height: f32) -> Option<f32> {
    let value = value.trim().to_ascii_lowercase();
    for (suffix, factor) in [
        ("px", 1.0f32),
        ("em", 16.0),
        ("rem", 16.0),
        ("cm", 96.0 / 2.54),
        ("mm", 96.0 / 25.4),
        ("in", 96.0),
        ("pt", 96.0 / 72.0),
        ("pc", 16.0),
        ("vw", viewport_width / 100.0),
        ("vh", viewport_height / 100.0),
    ] {
        if let Some(number) = value.strip_suffix(suffix) {
            return number.trim().parse::<f32>().ok().map(|n| n * factor);
        }
    }
    value.parse::<f32>().ok().filter(|_| false)
}

/// Reads an aspect ratio as a float.
fn media_ratio(value: &str) -> Option<f32> {
    if let Some((left, right)) = value.split_once('/') {
        let left = left.trim().parse::<f32>().ok()?;
        let right = right.trim().parse::<f32>().ok()?;
        (right != 0.0).then_some(left / right)
    } else {
        value.trim().parse::<f32>().ok()
    }
}

fn ratio_applies(value: &str, actual: f32) -> bool {
    media_ratio(value).is_some_and(|ratio| (ratio - actual).abs() < 0.01)
}

fn ratio_at_least(value: &str, actual: f32) -> bool {
    media_ratio(value).is_some_and(|ratio| actual >= ratio - 0.01)
}

fn ratio_at_most(value: &str, actual: f32) -> bool {
    media_ratio(value).is_some_and(|ratio| actual <= ratio + 0.01)
}

/// Reads one keyframe selector (`from`, `to` or a percentage).
fn keyframe_offset(text: &str) -> Option<f32> {
    let text = text.trim();
    if text.eq_ignore_ascii_case("from") {
        return Some(0.0);
    }
    if text.eq_ignore_ascii_case("to") {
        return Some(1.0);
    }
    let percent = text.strip_suffix('%')?.trim().parse::<f32>().ok()?;
    Some((percent / 100.0).clamp(0.0, 1.0))
}
