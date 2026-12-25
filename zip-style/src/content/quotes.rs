//! Default language quote pairs and the `quotes` property reader.

use super::scan::read_string;

/// One quote pair: the opening and closing mark.
pub(super) type Pair = (String, String);

/// The quote marks used by one element.
#[derive(Clone, Debug, Default)]
pub(super) struct QuoteSet {
    pairs: Vec<Pair>,
}

impl QuoteSet {
    /// Reads the `quotes` value for an element.
    ///
    /// `auto` and empty values use the parent language; `none` gives no marks.
    pub(super) fn read(value: &str, parent_lang: &str, root_lang: &str) -> Self {
        let lower = value.trim().to_ascii_lowercase();
        if lower.is_empty() || lower == "auto" || lower == "match-parent" {
            return Self::from_defaults(default_pairs(parent_lang, root_lang));
        }
        if lower == "none" {
            return Self::default();
        }
        let mut pairs = Vec::new();
        let mut index = 0;
        let bytes = value.as_bytes();
        loop {
            while index < bytes.len() && bytes[index].is_ascii_whitespace() {
                index += 1;
            }
            if index >= bytes.len() {
                break;
            }
            let Some((first, next)) = read_string(value, index) else {
                return Self::from_defaults(default_pairs(parent_lang, root_lang));
            };
            index = next;
            while index < bytes.len() && bytes[index].is_ascii_whitespace() {
                index += 1;
            }
            let Some((second, next)) = read_string(value, index) else {
                break;
            };
            index = next;
            pairs.push((first, second));
        }
        if pairs.is_empty() {
            return Self::from_defaults(default_pairs(parent_lang, root_lang));
        }
        Self { pairs }
    }

    /// Builds a set from static default pairs.
    fn from_defaults(pairs: &'static [(&'static str, &'static str)]) -> Self {
        Self {
            pairs: pairs
                .iter()
                .map(|(open, close)| ((*open).to_owned(), (*close).to_owned()))
                .collect(),
        }
    }

    /// Returns the pair for a quote depth, clamped to the last pair.
    fn pair(&self, depth: usize) -> Option<&Pair> {
        if self.pairs.is_empty() {
            return None;
        }
        let index = depth.min(self.pairs.len() - 1);
        self.pairs.get(index)
    }

    /// Returns the opening mark for the next quote at `depth`.
    pub(super) fn open(&self, depth: usize) -> Option<&str> {
        self.pair(depth).map(|pair| pair.0.as_str())
    }

    /// Returns the closing mark for a quote at `depth`.
    pub(super) fn close(&self, depth: usize) -> Option<&str> {
        self.pair(depth).map(|pair| pair.1.as_str())
    }
}

/// Pair lists for the languages with special CLDR quotation marks.
fn language_pairs(
    primary: &str,
    language: &str,
) -> Option<&'static [(&'static str, &'static str)]> {
    let pairs: &'static [(&'static str, &'static str)] = match primary {
        "am" => &[("«", "»"), ("‹", "›")],
        "ar" => &[("”", "“"), ("’", "‘")],
        "de" => &[("„", "“"), ("‚", "‘")],
        "el" => &[("«", "»"), ("“", "”")],
        "fa" => &[("«", "»"), ("‹", "›")],
        "fi" => &[("”", "”"), ("’", "’")],
        "fr" if language == "fr-ch" => &[("«", "»"), ("‹", "›")],
        "fr" => &[("«", "»"), ("«", "»")],
        "he" => &[("”", "”"), ("’", "’")],
        "hu" => &[("„", "”"), ("»", "«")],
        "ja" => &[("「", "」"), ("『", "』")],
        "nl" => &[("‘", "’"), ("‘", "’")],
        "zh" if is_marked_hant(language) => &[("「", "」"), ("『", "』")],
        "zh" => &[("“", "”"), ("‘", "’")],
        _ => return None,
    };
    Some(pairs)
}

/// Reports whether a Chinese tag uses traditional quotation marks.
fn is_marked_hant(language: &str) -> bool {
    language
        .split('-')
        .any(|part| matches!(part, "hant" | "tw" | "hk" | "mo"))
}

/// Returns the default quote pairs for one language tag.
fn default_pairs(lang: &str, root: &str) -> &'static [(&'static str, &'static str)] {
    const ENGLISH: &[(&str, &str)] = &[("“", "”"), ("‘", "’")];
    let language = lang.trim().to_ascii_lowercase();
    let primary = language.split('-').next().unwrap_or("");
    if let Some(pairs) = language_pairs(primary, &language) {
        return pairs;
    }
    if language != "en" && !language.is_empty() {
        let root_lower = root.trim().to_ascii_lowercase();
        if root_lower != language {
            let root_primary = root_lower.split('-').next().unwrap_or("");
            if let Some(pairs) = language_pairs(root_primary, &root_lower) {
                return pairs;
            }
        }
    }
    ENGLISH
}
