//! Parsing one grid track template.

use super::tracks::{Track, parse_tracks, split_once_top};
use crate::*;
/// One parsed track template, with its line names.
#[derive(Clone, Debug)]
pub(super) struct Template {
    /// Each track and whether it comes from an `auto-fit` repeat.
    pub(super) tracks: Vec<(Track, bool)>,
    /// Line names of each grid line; length is tracks length plus one.
    pub(super) lines: Vec<Vec<String>>,
}

impl Template {
    /// Starts an empty template with one unnamed line.
    fn new() -> Self {
        Self {
            tracks: Vec::new(),
            lines: vec![Vec::new()],
        }
    }

    /// Adds names to the last line, without duplicates.
    fn add_names(&mut self, names: &[String]) {
        let Some(line) = self.lines.last_mut() else {
            return;
        };
        for name in names {
            if !line
                .iter()
                .any(|existing| existing.eq_ignore_ascii_case(name))
            {
                line.push(name.clone());
            }
        }
    }

    /// Adds one track and the new line after it.
    fn add_track(&mut self, track: Track, fit: bool, force_fit: bool) {
        self.tracks.push((track, fit || force_fit));
        self.lines.push(Vec::new());
    }

    /// Appends another template, optionally marking all its tracks `auto-fit`.
    fn append(&mut self, inner: &Template, force_fit: bool) {
        if let Some(first) = inner.lines.first() {
            self.add_names(first);
        }
        for (index, (track, fit)) in inner.tracks.iter().enumerate() {
            self.add_track(*track, *fit, force_fit);
            if let Some(names) = inner.lines.get(index + 1) {
                self.add_names(names);
            }
        }
    }

    /// Splits the tracks from the `auto-fit` marks.
    pub(super) fn into_tracks(self) -> (Vec<Track>, Vec<bool>) {
        let mut tracks = Vec::with_capacity(self.tracks.len());
        let mut fit = Vec::with_capacity(self.tracks.len());
        for (track, is_fit) in self.tracks {
            tracks.push(track);
            fit.push(is_fit);
        }
        (tracks, fit)
    }
}

/// One top-level part of a track template.
enum Part<'a> {
    /// Names in brackets, attached to the current line.
    Names(Vec<String>),
    /// A track token.
    Token(&'a str),
}

/// Splits a track template into bracket names and top-level tokens.
fn template_parts(value: &str) -> Vec<Part<'_>> {
    let mut parts = Vec::new();
    let mut rest = value;
    loop {
        rest = rest.trim_start();
        if rest.is_empty() {
            break;
        }
        if let Some(after) = rest.strip_prefix('[') {
            let Some(end) = after.find(']') else {
                break;
            };
            let names = after[..end]
                .split_whitespace()
                .map(str::to_owned)
                .collect::<Vec<_>>();
            if !names.is_empty() {
                parts.push(Part::Names(names));
            }
            rest = &after[end + 1..];
            continue;
        }
        let mut depth = 0_i32;
        let mut quote: Option<char> = None;
        let mut end = rest.len();
        for (index, character) in rest.char_indices() {
            if let Some(open) = quote {
                if character == open {
                    quote = None;
                }
                continue;
            }
            match character {
                '\'' | '"' => quote = Some(character),
                '(' => depth += 1,
                ')' => depth -= 1,
                other if other.is_ascii_whitespace() && depth == 0 => {
                    end = index;
                    break;
                }
                _ => {}
            }
        }
        parts.push(Part::Token(&rest[..end]));
        rest = &rest[end..];
    }
    parts
}

/// Parses one track template with line names, `repeat()` and auto repeats.
pub(super) fn parse_template(
    value: &str,
    base: f32,
    font: f32,
    definite: bool,
    gap: f32,
) -> Template {
    parse_template_sized(value, base, font, definite, gap, None, None)
}

/// Parses one track template, using `repeat_sizes` as the hypothetical size of
/// each track of a relaxed auto repeat when the caller knows the item
/// contributions.
pub(super) fn parse_template_sized(
    value: &str,
    base: f32,
    font: f32,
    definite: bool,
    gap: f32,
    repeat_sizes: Option<&[f32]>,
    repeat_limit: Option<usize>,
) -> Template {
    let text = value.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return Template::new();
    }
    let parts = template_parts(text);
    // The count of an auto repeat depends on the other tracks of the list,
    // because their sizes and the gutters leave room for fewer repetitions.
    let mut fixed_total = 0.0;
    let mut fixed_count = 0usize;
    let mut has_auto_repeat = false;
    let mut has_intrinsic = false;
    for part in &parts {
        let Part::Token(token) = part else {
            continue;
        };
        if auto_repeat(token).is_some() {
            has_auto_repeat = true;
            continue;
        }
        let mut fixed = Vec::new();
        push_track(token, base, font, definite, gap, &mut fixed);
        for (track, _) in fixed {
            if !matches!(track, Track::Px(_)) {
                has_intrinsic = true;
            }
            fixed_total += track_min(track);
            fixed_count += 1;
        }
    }
    // An auto repeat is only valid when every other track is fixed-size.
    if has_auto_repeat && has_intrinsic {
        return Template::new();
    }
    let mut template = Template::new();
    for part in parts {
        match part {
            Part::Names(names) => template.add_names(&names),
            Part::Token(token) => {
                if let Some((fit, rest)) = auto_repeat(token) {
                    let inner = parse_template(rest, base, font, definite, gap);
                    let inner_tracks: Vec<Track> =
                        inner.tracks.iter().map(|(track, _)| *track).collect();
                    if inner_tracks.is_empty() {
                        continue;
                    }
                    let repeats = repeat_sizes.filter(|sizes| sizes.len() == inner_tracks.len());
                    let repetitions = auto_repeat_count(
                        &inner_tracks,
                        base,
                        gap,
                        fixed_total,
                        fixed_count,
                        repeats,
                    );
                    let total = repetitions.saturating_mul(inner.tracks.len());
                    let capped = repeat_limit.map_or(total, |limit| total.min(limit));
                    if capped == total {
                        for _ in 0..repetitions {
                            template.append(&inner, fit);
                        }
                    } else {
                        for index in 0..capped {
                            let (track, inner_fit) = inner.tracks[index % inner.tracks.len()];
                            template.add_track(track, inner_fit, fit);
                        }
                    }
                    continue;
                }
                let lower = token.to_ascii_lowercase();
                if let Some(inner_text) = call_inside(&lower, token, "repeat") {
                    if let Some((count, rest)) = split_once_top(inner_text, ',') {
                        let inner = parse_template(rest, base, font, definite, gap);
                        if !inner.tracks.is_empty() {
                            let repetitions = count
                                .trim()
                                .parse::<usize>()
                                .map_or(0, |count| count.min(64));
                            for _ in 0..repetitions {
                                template.append(&inner, false);
                            }
                            continue;
                        }
                    }
                }
                if let Some(track) = single_track(token, base, font, definite) {
                    template.add_track(track, false, false);
                }
            }
        }
    }
    template
}

/// Adds the tracks of one token to `out`.
fn push_track(
    token: &str,
    base: f32,
    font: f32,
    definite: bool,
    gap: f32,
    out: &mut Vec<(Track, bool)>,
) {
    let lower = token.to_ascii_lowercase();
    if let Some(inner) = call_inside(&lower, token, "repeat") {
        push_repeat(inner, base, font, definite, gap, out);
        return;
    }
    if let Some(track) = single_track(token, base, font, definite) {
        out.push((track, false));
    }
}

/// Returns the repeated track list of a top-level `repeat(auto-fill|auto-fit,
/// ...)` token, when the template has one.
pub(crate) fn auto_repeat_listing(value: &str) -> Option<String> {
    for part in template_parts(value) {
        if let Part::Token(token) = part
            && let Some((_, rest)) = auto_repeat(token)
        {
            return Some(rest.to_owned());
        }
    }
    None
}

/// Splits a track template around its top-level auto repeat into the fixed
/// tracks before it, the repeated listing text and the fixed tracks after it.
/// Returns `None` when the template has no single auto repeat, or holds an
/// intrinsic track outside it, which the auto repeat does not support.
pub(crate) fn auto_repeat_segments(
    value: &str,
    base: f32,
    font: f32,
    definite: bool,
    gap: f32,
) -> Option<(Vec<Track>, String, Vec<Track>)> {
    let parts = template_parts(value);
    let mut before = Vec::new();
    let mut after = Vec::new();
    let mut inner: Option<String> = None;
    for part in &parts {
        let Part::Token(token) = part else {
            continue;
        };
        if let Some((_, rest)) = auto_repeat(token) {
            if inner.is_some() {
                return None;
            }
            inner = Some(rest.to_owned());
            continue;
        }
        let mut parsed = Vec::new();
        push_track(token, base, font, definite, gap, &mut parsed);
        let target = if inner.is_some() {
            &mut after
        } else {
            &mut before
        };
        for (track, _) in parsed {
            if !matches!(track, Track::Px(_)) {
                return None;
            }
            target.push(track);
        }
    }
    Some((before, inner?, after))
}

/// Splits a `repeat(auto-fill|auto-fit, ...)` token into whether it is
/// `auto-fit` and the repeated track list, or returns `None` for any other
/// token.
fn auto_repeat(token: &str) -> Option<(bool, &str)> {
    let open = token.find('(')?;
    if !token.get(..open)?.trim().eq_ignore_ascii_case("repeat") {
        return None;
    }
    let inner = token.get(open + 1..)?.strip_suffix(')')?.trim();
    let (count, rest) = split_once_top(inner, ',')?;
    let kind = count.trim();
    if kind.eq_ignore_ascii_case("auto-fill") {
        Some((false, rest))
    } else if kind.eq_ignore_ascii_case("auto-fit") {
        Some((true, rest))
    } else {
        None
    }
}

/// Expands one `repeat()` token with an integer count.
fn push_repeat(
    inner: &str,
    base: f32,
    font: f32,
    definite: bool,
    gap: f32,
    out: &mut Vec<(Track, bool)>,
) {
    let Some((count, rest)) = split_once_top(inner, ',') else {
        return;
    };
    let count = count.trim();
    let inner_tracks = parse_tracks(rest, base, font, definite, gap);
    if inner_tracks.is_empty() {
        return;
    }
    let repetitions = count.parse::<usize>().map_or(0, |count| count.min(64));
    for _ in 0..repetitions {
        for track in &inner_tracks {
            out.push((*track, false));
        }
    }
}

/// Returns the minimum size contribution of one track.
fn track_min(track: Track) -> f32 {
    match track {
        Track::Px(value) => value,
        Track::Flex { min, .. } => min,
        Track::Auto { min, .. } => min,
    }
}

/// Returns how many repetitions of an `auto-fill` or `auto-fit` repeat fit in
/// `base`, with the other tracks of the list and their gutters taken out.
fn auto_repeat_count(
    tracks: &[Track],
    base: f32,
    gap: f32,
    fixed_total: f32,
    fixed_count: usize,
    repeat_sizes: Option<&[f32]>,
) -> usize {
    let mut minimum = 0.0;
    if let Some(sizes) = repeat_sizes {
        for size in sizes {
            minimum += size.max(0.0);
        }
    } else {
        for track in tracks {
            minimum += track_min(*track);
        }
    }
    let unit = minimum + gap * tracks.len() as f32;
    let fixed_gaps = if fixed_count > 0 {
        fixed_count as f32 - 1.0
    } else {
        -1.0
    };
    let available = base - fixed_total - gap * fixed_gaps;
    if unit <= 0.0 || available <= 0.0 {
        return 1;
    }
    let count = (available / unit).floor();
    if count.is_finite() && count >= 1.0 {
        count.min(64.0) as usize
    } else {
        1
    }
}

/// Parses one track expression: a length, an `fr`, `minmax()`, `fit-content()`
/// or a content keyword.
fn single_track(token: &str, base: f32, font: f32, definite: bool) -> Option<Track> {
    let lower = token.to_ascii_lowercase();
    if lower == "auto" || lower == "min-content" || lower == "max-content" {
        return Some(Track::Auto {
            min: 0.0,
            max: None,
            stretch: lower == "auto",
            max_content: lower == "max-content",
            max_content_max: lower == "max-content",
        });
    }
    if !definite && token.contains('%') {
        return Some(Track::Auto {
            min: 0.0,
            max: None,
            stretch: true,
            max_content: false,
            max_content_max: false,
        });
    }
    if let Some(inner) = call_inside(&lower, token, "minmax") {
        let (min_text, max_text) = split_once_top(inner, ',')?;
        let min = length_or_zero(min_text, base, font);
        let max_lower = max_text.trim().to_ascii_lowercase();
        if max_lower.ends_with("fr") {
            let fr = max_lower
                .trim_end_matches("fr")
                .trim()
                .parse::<f32>()
                .ok()?;
            return Some(Track::Flex {
                min,
                fr: fr.max(0.0),
                auto_min: min_text.trim().eq_ignore_ascii_case("auto"),
            });
        }
        if max_lower == "auto" || max_lower == "min-content" || max_lower == "max-content" {
            return Some(Track::Auto {
                min,
                max: None,
                stretch: max_lower == "auto",
                max_content: min_text.trim().eq_ignore_ascii_case("max-content"),
                max_content_max: max_lower == "max-content",
            });
        }
        let max = length_or_zero(max_text, base, font);
        return Some(Track::Px(min.max(max)));
    }
    if let Some(inner) = call_inside(&lower, token, "fit-content") {
        let max = length_or_zero(inner, base, font);
        return Some(Track::Auto {
            min: 0.0,
            max: Some(max),
            stretch: false,
            max_content: false,
            max_content_max: false,
        });
    }
    if let Some(fr) = lower.trim().strip_suffix("fr") {
        let fr = fr.trim().parse::<f32>().ok()?.max(0.0);
        return Some(Track::Flex {
            min: 0.0,
            fr,
            auto_min: true,
        });
    }
    let length = Length::read(token, font)?;
    let px = length.resolve(base)?.max(0.0);
    Some(Track::Px(px))
}

/// Reads a length token against a base, with zero for a form that does not
/// resolve.
fn length_or_zero(token: &str, base: f32, font: f32) -> f32 {
    Length::read(token.trim(), font)
        .and_then(|length| match length {
            Length::Auto => Some(0.0),
            other => other.resolve(base),
        })
        .map_or(0.0, |value| value.max(0.0))
}

/// Returns the inside of `name(...)`, when `token` is that call.
fn call_inside<'a>(lower: &'a str, token: &'a str, name: &str) -> Option<&'a str> {
    if !lower.starts_with(name) {
        return None;
    }
    let rest = token.get(name.len()..)?;
    let rest = rest.trim_start().strip_prefix('(')?;
    rest.strip_suffix(')').map(str::trim)
}
