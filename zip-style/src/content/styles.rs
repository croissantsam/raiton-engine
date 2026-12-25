//! Predefined counter style lookup and descriptor data.

mod styles_a_c;
mod styles_d_g;
mod styles_h;
mod styles_j;
mod styles_ki;
mod styles_ko;
mod styles_l;
mod styles_m_p;
mod styles_q_s;
mod styles_t_z;

/// The algorithm a counter style uses to turn a value into text.
#[derive(Clone, Copy, Debug)]
pub(super) enum System {
    /// Symbols repeat in a cycle.
    Cyclic,
    /// Symbols map to a finite range that starts at the given value.
    Fixed(i32),
    /// Symbols repeat and double on later passes.
    Symbolic,
    /// Symbols are bijective digits.
    Alphabetic,
    /// Symbols are positional digits.
    Numeric,
    /// Symbols add up to the value.
    Additive,
    /// Longhand East Asian numerals with the extended algorithm.
    ComplexCjk,
    /// Ethiopic numerals with the two-digit grouping algorithm.
    Ethiopic,
}

/// One counter style definition from the W3C data.
#[derive(Clone, Copy, Debug)]
pub(super) struct StyleDef {
    /// The style name, lower case.
    pub(super) name: &'static str,
    /// The counter algorithm.
    pub(super) system: System,
    /// The cyclic, fixed, symbolic, alphabetic or numeric symbols.
    pub(super) symbols: &'static [&'static str],
    /// The additive tuples, from the largest value to the smallest.
    pub(super) additive: &'static [(i32, &'static str)],
    /// The value ranges. An empty list means the range is auto.
    pub(super) range: &'static [(i32, i32)],
    /// The negative sign prefix and suffix.
    pub(super) negative: (&'static str, &'static str),
    /// The fallback style name.
    pub(super) fallback: &'static str,
    /// The pad width and pad symbol.
    pub(super) pad: (u32, &'static str),
}

/// The largest counter value handled as a range bound.
pub(super) const INFINITE: i32 = i32::MAX / 2;

/// All table parts, in name order.
static PARTS: &[&[StyleDef]] = &[
    styles_a_c::STYLES,
    styles_d_g::STYLES,
    styles_h::STYLES,
    styles_j::STYLES,
    styles_ki::STYLES,
    styles_ko::STYLES,
    styles_l::STYLES,
    styles_m_p::STYLES,
    styles_q_s::STYLES,
    styles_t_z::STYLES,
];

/// Finds a counter style by name, ignoring ASCII case.
pub(super) fn lookup(name: &str) -> Option<&'static StyleDef> {
    let lower = name.trim().to_ascii_lowercase();
    for part in PARTS {
        if let Ok(index) = part.binary_search_by(|style| style.name.cmp(lower.as_str())) {
            return part.get(index);
        }
    }
    None
}
