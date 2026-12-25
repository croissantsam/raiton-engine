//! Color predicate helpers for property value readers.

/// Names of the color functions whose text the crate keeps as a color.
const COLOR_FUNCTIONS: [&str; 10] = [
    "rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color",
];

/// Reports whether a word is a color function such as `rgb(0 0 0)`.
pub(crate) fn is_color_function(word: &str) -> bool {
    let Some((name, _)) = word.split_once('(') else {
        return false;
    };
    COLOR_FUNCTIONS
        .iter()
        .any(|function| function.eq_ignore_ascii_case(name))
}

/// Reports whether a word can name a color.
pub(crate) fn looks_like_color(word: &str) -> bool {
    word.starts_with('#')
        || word.eq_ignore_ascii_case("transparent")
        || word.eq_ignore_ascii_case("currentcolor")
        || (!word.is_empty()
            && word
                .chars()
                .all(|character| character.is_ascii_alphabetic()))
}
