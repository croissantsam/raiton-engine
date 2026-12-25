//! Real fonts of a page: their metrics and their glyph outlines.
//!
//! A host registers font files on a page, and the layout and paint passes read
//! them. A font is a TrueType or OpenType file, parsed with `ttf-parser`; the
//! engine itself ships no font data. Ahem, the test font of WPT, keeps its
//! synthetic square glyphs and needs no file.
//!
//! A font file may be a collection holding several faces. Each face carries
//! its family name, weight, style and width from its tables, so a page that
//! names a family draws with the face that matches the requested weight and
//! style. Fallback faces draw a character that the selected face has no glyph
//! for.

use std::fmt;
use std::sync::Arc;
use ttf_parser::name::name_id;
use ttf_parser::{Face, GlyphId, OutlineBuilder};

/// Number of segments a quadratic curve is flattened into.
const QUAD_STEPS: usize = 8;
/// Number of segments a cubic curve is flattened into.
const CUBIC_STEPS: usize = 12;

/// One parsed font face.
#[derive(Clone)]
struct FaceFont {
    /// The font file, kept because every query reads it again. Shared, so a
    /// clone of a font set copies no font bytes.
    data: Arc<[u8]>,
    /// Index of this face inside a collection file.
    face_index: u32,
    /// Font units per em of the face.
    units_per_em: f32,
    /// Ascender as a share of the em, clamped to a sensible range.
    ascent: f32,
    /// Descender as a positive share of the em.
    descent: f32,
    /// Family name in lowercase, or empty for the default font roles.
    family: String,
    /// Weight from 1 to 1000.
    weight: u16,
    /// True when the face is italic or oblique.
    italic: bool,
}

/// The fonts a page can draw text with.
///
/// An empty set means the page draws only the synthetic Ahem glyphs. Once a
/// default font is set, text that names no font uses it.
#[derive(Clone, Default)]
pub struct FontSet {
    faces: Vec<FaceFont>,
    default: Option<u16>,
    bold: Option<u16>,
    italic: Option<u16>,
    bold_italic: Option<u16>,
    fallbacks: Vec<u16>,
}

impl FontSet {
    /// Returns an empty set.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Registers `data` as the default font and returns true when it parses.
    pub fn set_default(&mut self, data: &[u8]) -> bool {
        self.set_default_variant(false, false, data)
    }

    /// Registers `data` as one styled face of the default font.
    pub fn set_default_variant(&mut self, bold: bool, italic: bool, data: &[u8]) -> bool {
        let weight = if bold { 700 } else { 400 };
        let Some(id) = self.push_one(data, 0, "", Some(weight), Some(italic)) else {
            return false;
        };
        match (bold, italic) {
            (true, true) => self.bold_italic = Some(id),
            (true, false) => self.bold = Some(id),
            (false, true) => self.italic = Some(id),
            (false, false) => self.default = Some(id),
        }
        true
    }

    /// Registers `data` as a fallback face and returns true when it parses.
    pub fn add_fallback(&mut self, data: &[u8]) -> bool {
        let mut ok = false;
        let count = collection_count(data);
        for index in 0..count {
            if let Some(id) = self.push_one(data, index, "", None, None) {
                self.fallbacks.push(id);
                ok = true;
            }
        }
        ok
    }

    /// Registers `data` as the face of one `@font-face` family.
    pub fn add_face(&mut self, family: &str, data: &[u8]) -> bool {
        self.add_face_styled(family, data, None, None, None)
    }

    /// Registers `data` as a face of `family`, with optional descriptors.
    pub fn add_face_styled(
        &mut self,
        family: &str,
        data: &[u8],
        weight: Option<u16>,
        italic: Option<bool>,
        oblique: Option<bool>,
    ) -> bool {
        let mut ok = false;
        let merged_italic = match (italic, oblique) {
            (Some(true), _) | (_, Some(true)) => Some(true),
            (Some(false), Some(false)) => Some(false),
            (Some(false), None) => Some(false),
            (None, Some(false)) => Some(false),
            _ => None,
        };
        let count = collection_count(data);
        for index in 0..count {
            if self
                .push_one(data, index, family, weight, merged_italic)
                .is_some()
            {
                ok = true;
            }
        }
        ok
    }

    /// Parses one face and stores it, returning its id.
    fn push_one(
        &mut self,
        data: &[u8],
        face_index: u32,
        family_override: &str,
        weight_override: Option<u16>,
        italic_override: Option<bool>,
    ) -> Option<u16> {
        let decoded;
        let bytes = if data.starts_with(b"wOFF") {
            decoded = crate::woff::decode(data)?;
            decoded.as_slice()
        } else {
            data
        };
        let face = Face::parse(bytes, face_index).ok()?;
        if self.faces.len() >= usize::from(u16::MAX) {
            return None;
        }
        let units = f32::from(face.units_per_em().max(1));
        let ascent = (f32::from(face.ascender()) / units).clamp(0.5, 1.5);
        let descent = (-f32::from(face.descender()) / units).clamp(0.0, 1.0);
        let table_weight = face.weight().to_number();
        let table_weight = if table_weight == 0 { 400 } else { table_weight };
        let weight = weight_override.unwrap_or(table_weight);
        let italic = italic_override.unwrap_or(face.is_italic() || face.is_oblique());
        let family = if family_override.trim().is_empty() {
            face_family_name(&face)
        } else {
            family_override
                .trim()
                .trim_matches(['"', '\''])
                .trim()
                .to_ascii_lowercase()
        };
        let id = u16::try_from(self.faces.len()).ok()?;
        self.faces.push(FaceFont {
            data: Arc::from(bytes),
            face_index,
            units_per_em: units,
            ascent,
            descent,
            family,
            weight,
            italic,
        });
        Some(id)
    }

    /// Returns the default face for a weight and a style.
    #[must_use]
    pub fn default_for(&self, bold: bool, italic: bool) -> Option<u16> {
        let weight = if bold { 700 } else { 400 };
        self.best_match(&self.default_faces(), weight, italic)
    }

    /// Resolves a `font-family` list to a face.
    #[must_use]
    pub fn resolve(&self, families: &str, weight: u16, italic: bool) -> Option<u16> {
        let weight = weight.clamp(1, 1000);
        for family in families.split(',') {
            let family = family.trim().trim_matches(['"', '\'']).trim();
            if family.is_empty() {
                continue;
            }
            let lower = family.to_ascii_lowercase();
            if lower == "ahem" {
                return None;
            }
            if let Some(id) = self.generic_face(&lower, weight, italic) {
                return Some(id);
            }
            let ids = self.family_ids(&lower);
            if !ids.is_empty()
                && let Some(id) = self.best_match(&ids, weight, italic)
            {
                return Some(id);
            }
        }
        if let Some(id) = self.best_match(&self.default_faces(), weight, italic) {
            return Some(id);
        }
        None
    }

    /// Returns the face for a CSS generic family name.
    ///
    /// The default font is the host's choice, so sans-serif and system-ui use
    /// it first. The other generic names prefer a registered family with the
    /// right shape (a monospace or a serif face) before falling back to the
    /// default font. A name that is not generic returns `None` so the caller
    /// can look it up as a family.
    fn generic_face(&self, name: &str, weight: u16, italic: bool) -> Option<u16> {
        // A host or an `@font-face` rule may register a face under the
        // generic name itself; that face is the generic family.
        let exact = self.family_ids(name);
        if let Some(id) = self.best_match(&exact, weight, italic) {
            return Some(id);
        }
        let preferred: &[&str] = match name {
            "serif" | "ui-serif" => &[
                "times new roman",
                "times",
                "georgia",
                "new york",
                "palatino",
                "baskerville",
            ],
            "monospace" | "ui-monospace" => &[
                "sf mono",
                "menlo",
                "monaco",
                "courier new",
                "courier",
                "consolas",
                "dejavu sans mono",
            ],
            "sans-serif" | "ui-sans-serif" | "system-ui" | "ui-rounded" => {
                &["helvetica neue", "helvetica", "arial"]
            }
            "cursive" | "fantasy" | "math" | "emoji" | "fangsong" | "initial" | "inherit" => {
                return self.best_match(&self.default_faces(), weight, italic);
            }
            _ => return None,
        };
        for family in preferred {
            let ids = self.family_ids(family);
            if let Some(id) = self.best_match(&ids, weight, italic) {
                return Some(id);
            }
        }
        // A monospace request prefers any registered face the font tables
        // mark as fixed pitch, even when its family has another name.
        if matches!(name, "monospace" | "ui-monospace") {
            let fixed = self.monospaced_ids();
            if let Some(id) = self.best_match(&fixed, weight, italic) {
                return Some(id);
            }
        }
        self.best_match(&self.default_faces(), weight, italic)
    }

    /// Returns the ids of the registered faces that are fixed pitch.
    fn monospaced_ids(&self) -> Vec<u16> {
        self.faces
            .iter()
            .enumerate()
            .filter(|(_, face)| parsed_face(face).is_some_and(|parsed| parsed.is_monospaced()))
            .map(|(id, _)| id as u16)
            .collect()
    }

    /// Returns the ids of every registered face with the given family name.
    fn family_ids(&self, family: &str) -> Vec<u16> {
        self.faces
            .iter()
            .enumerate()
            .filter(|(_, face)| face.family == family)
            .map(|(id, _)| id as u16)
            .collect()
    }

    /// Returns the id of the default font, when one is registered.
    #[must_use]
    pub fn default_font(&self) -> Option<u16> {
        self.default
    }

    /// Reports whether the set holds no font at all.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.faces.is_empty()
    }

    /// Reports whether `character` has a glyph in the given face or a
    /// fallback face.
    #[must_use]
    pub fn has_glyph(&self, font: u16, character: char) -> bool {
        self.glyph_face(font, character).is_some()
    }

    /// Finds the face and glyph that draw `character`.
    fn glyph_face(&self, font: u16, character: char) -> Option<(&FaceFont, Face<'_>, GlyphId)> {
        let primary = self.faces.get(usize::from(font))?;
        let candidates = std::iter::once(primary).chain(
            self.fallbacks
                .iter()
                .filter_map(|&id| self.faces.get(usize::from(id))),
        );
        for entry in candidates {
            let Some(face) = parsed_face(entry) else {
                continue;
            };
            if let Some(glyph) = face.glyph_index(character) {
                return Some((entry, face, glyph));
            }
        }
        None
    }

    /// Returns the advance of `character` in CSS pixels.
    #[must_use]
    pub fn advance(&self, font: u16, character: char, font_size: f32) -> f32 {
        let Some(primary) = self.faces.get(usize::from(font)) else {
            return 0.0;
        };
        if let Some((entry, face, glyph)) = self.glyph_face(font, character) {
            let advance = face.glyph_hor_advance(glyph).unwrap_or(0);
            return f32::from(advance) * font_size / entry.units_per_em;
        }
        let Some(face) = parsed_face(primary) else {
            return 0.0;
        };
        let advance = face.glyph_hor_advance(GlyphId(0)).unwrap_or(0);
        f32::from(advance) * font_size / primary.units_per_em
    }

    /// Returns the ascent of a face as a share of the em.
    #[must_use]
    pub fn ascent_ratio(&self, font: u16) -> f32 {
        self.faces
            .get(usize::from(font))
            .map_or(0.8, |entry| entry.ascent)
    }

    /// Returns the ascent plus descent of a face as a share of the em.
    #[must_use]
    pub fn line_height_ratio(&self, font: u16) -> f32 {
        self.faces
            .get(usize::from(font))
            .map_or(1.0, |entry| (entry.ascent + entry.descent).clamp(0.8, 2.0))
    }

    /// Returns the fraction of the content area above the baseline.
    #[must_use]
    pub fn baseline_ratio(&self, font: u16) -> f32 {
        self.faces.get(usize::from(font)).map_or(0.8, |entry| {
            let total = entry.ascent + entry.descent;
            if total > 0.0 {
                entry.ascent / total
            } else {
                0.8
            }
        })
    }

    /// Returns the contours of a glyph in pixels.
    #[must_use]
    pub fn outline(
        &self,
        font: u16,
        character: char,
        font_size: f32,
    ) -> Option<Vec<Vec<[f32; 2]>>> {
        let (entry, face, glyph) = self.glyph_face(font, character)?;
        let mut builder = Contours {
            scale: font_size / entry.units_per_em,
            contours: Vec::new(),
            current: Vec::new(),
            last: None,
        };
        face.outline_glyph(glyph, &mut builder)?;
        builder.finish();
        if builder.contours.is_empty() {
            None
        } else {
            Some(builder.contours)
        }
    }

    /// Returns the face ids that make up the default font.
    fn default_faces(&self) -> Vec<u16> {
        [self.default, self.bold, self.italic, self.bold_italic]
            .into_iter()
            .flatten()
            .collect()
    }

    /// Picks the best face among `ids` for a weight and style.
    fn best_match(&self, ids: &[u16], weight: u16, italic: bool) -> Option<u16> {
        if ids.is_empty() {
            return None;
        }
        let mut best: Option<(u16, i32)> = None;
        for &id in ids {
            let face = &self.faces[usize::from(id)];
            let style_penalty = if face.italic == italic { 0 } else { 10000 };
            let weight_distance = (i32::from(face.weight) - i32::from(weight)).abs();
            let score = style_penalty + weight_distance;
            if best.is_none_or(|(_, score_best)| score < score_best) {
                best = Some((id, score));
            }
        }
        best.map(|(id, _)| id)
    }

    /// Returns the face registered for a family name, when one exists.
    #[must_use]
    pub fn face_for_family(&self, family: &str) -> Option<u16> {
        let family = family
            .trim()
            .trim_matches(['"', '\''])
            .trim()
            .to_ascii_lowercase();
        self.faces
            .iter()
            .enumerate()
            .find(|(_, face)| face.family == family)
            .map(|(id, _)| id as u16)
    }
}

impl fmt::Debug for FontSet {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("FontSet")
            .field("faces", &self.faces.len())
            .field("default", &self.default)
            .field("fallbacks", &self.fallbacks.len())
            .finish()
    }
}

/// Parses one face and applies its requested weight on the `wght` axis.
///
/// A variable font stores one set of outlines, so a bold role or a bold
/// family face over a variable file gets the bold instance from the axis.
fn parsed_face(entry: &FaceFont) -> Option<Face<'_>> {
    let mut face = Face::parse(&entry.data, entry.face_index).ok()?;
    if face
        .variation_axes()
        .into_iter()
        .any(|axis| axis.tag == ttf_parser::Tag::from_bytes(b"wght"))
    {
        face.set_variation(
            ttf_parser::Tag::from_bytes(b"wght"),
            f32::from(entry.weight),
        );
    }
    Some(face)
}

/// Returns the number of faces in a (possibly collection) font file.
fn collection_count(data: &[u8]) -> u32 {
    if let Some(count) = ttf_parser::fonts_in_collection(data) {
        return count.max(1);
    }
    1
}

/// Extracts a family name from the name table of a face.
fn face_family_name(face: &Face) -> String {
    let mut family = String::new();
    for name in face.names() {
        if name.name_id == name_id::TYPOGRAPHIC_FAMILY
            && let Some(value) = name.to_string()
            && !value.trim().is_empty()
        {
            family = value;
            break;
        }
    }
    if family.is_empty() {
        for name in face.names() {
            if name.name_id == name_id::FAMILY
                && let Some(value) = name.to_string()
                && !value.trim().is_empty()
            {
                family = value;
                break;
            }
        }
    }
    family.trim().to_ascii_lowercase()
}

/// Builds the flattened contours of one glyph.
struct Contours {
    scale: f32,
    contours: Vec<Vec<[f32; 2]>>,
    current: Vec<[f32; 2]>,
    last: Option<[f32; 2]>,
}

impl Contours {
    fn point(&self, x: f32, y: f32) -> [f32; 2] {
        [x * self.scale, -y * self.scale]
    }

    fn flush(&mut self) {
        if !self.current.is_empty() {
            let contour = std::mem::take(&mut self.current);
            self.contours.push(contour);
        }
        self.last = None;
    }

    fn finish(&mut self) {
        self.flush();
        self.contours.retain(|contour| contour.len() >= 3);
    }
}

impl OutlineBuilder for Contours {
    fn move_to(&mut self, x: f32, y: f32) {
        self.flush();
        let point = self.point(x, y);
        self.current.push(point);
        self.last = Some(point);
    }

    fn line_to(&mut self, x: f32, y: f32) {
        let point = self.point(x, y);
        self.current.push(point);
        self.last = Some(point);
    }

    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        let Some(start) = self.last else {
            self.move_to(x, y);
            return;
        };
        let control = self.point(x1, y1);
        let end = self.point(x, y);
        for step in 1..=QUAD_STEPS {
            let t = step as f32 / QUAD_STEPS as f32;
            let u = 1.0 - t;
            let x = u * u * start[0] + 2.0 * u * t * control[0] + t * t * end[0];
            let y = u * u * start[1] + 2.0 * u * t * control[1] + t * t * end[1];
            self.current.push([x, y]);
        }
        self.last = Some(end);
    }

    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        let Some(start) = self.last else {
            self.move_to(x, y);
            return;
        };
        let first = self.point(x1, y1);
        let second = self.point(x2, y2);
        let end = self.point(x, y);
        for step in 1..=CUBIC_STEPS {
            let t = step as f32 / CUBIC_STEPS as f32;
            let u = 1.0 - t;
            let x = u * u * u * start[0]
                + 3.0 * u * u * t * first[0]
                + 3.0 * u * t * t * second[0]
                + t * t * t * end[0];
            let y = u * u * u * start[1]
                + 3.0 * u * u * t * first[1]
                + 3.0 * u * t * t * second[1]
                + t * t * t * end[1];
            self.current.push([x, y]);
        }
        self.last = Some(end);
    }

    fn close(&mut self) {
        self.flush();
    }
}
