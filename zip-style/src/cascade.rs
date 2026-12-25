//! Ordering the declarations that apply to one element.
//!
//! This is the cascade as far as Zip implements it: declarations come from the
//! author sheets and from the `style` attribute of the element. The weight of a
//! declaration is `!important`, then the inline style, then specificity, then
//! sheet order, then rule order, then declaration order. The winner is the last
//! declaration written.
//!
//! The `margin`, `padding`, `background`, `border`, `border-radius`,
//! `border-<side>`, `text-decoration` and `outline` shorthands are expanded
//! here, so the rest of the crate sees one declaration per longhand. The value
//! reads live in [`crate::shorthand`].
//!
//! The computed style keeps one uniform value per border longhand, so a value
//! that names four sides that differ is reduced to its top side, and a
//! `border-<side>` shorthand other than `border-top` applies nothing.
//!
//! The properties that place a box in the flow — `position`, the four offsets,
//! `float` and `overflow` — are read here too, with `inset` and
//! `overflow-x`/`overflow-y` as shorthands. Their readers live in
//! [`crate::shorthand`], so a value the layout cannot resolve is dropped before
//! it reaches the computed style.
//!
//! The text properties — `line-height`, `letter-spacing`, `word-spacing`,
//! `white-space`, `text-align`, `text-indent`, `text-decoration-*`,
//! `text-shadow`, `outline-*`, `box-shadow`, `overflow-wrap` and `word-break` —
//! pass the same gate, and the simple form of `font` fills the size, the line
//! height, the weight and the style. `text-decoration` and `outline` expand to
//! their longhands, with the initial value of a part they omit.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use crate::selector::DomFacts;
use crate::stylesheet::StyleSheet;
use crate::variables::{self, CustomMap};
use std::borrow::Cow;
use zip_css::{Declaration, PseudoElement, Specificity};
use zip_dom::NodeId;

mod attr;
pub(crate) mod color;
mod expand;
mod logical;
mod push;
mod radius;

pub use color::is_color;

use push::push;

/// How one declaration weighs in the cascade.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Weight {
    pub(crate) specificity: Specificity,
    pub(crate) inline: bool,
    pub(crate) sheet: usize,
    pub(crate) order: usize,
}

/// One declaration that applies to an element, before expansion.
#[derive(Clone, Copy, Debug)]
pub(crate) struct RawDeclaration<'a> {
    pub(crate) important: bool,
    pub(crate) weight: Weight,
    pub(crate) index: usize,
    pub(crate) name: &'a str,
    pub(crate) value: &'a str,
}

/// One expanded longhand that applies to an element, with its cascade weight.
#[derive(Clone, Debug)]
pub(crate) struct Candidate<'a> {
    important: bool,
    weight: Weight,
    index: usize,
    property: PropertyId,
    value: Cow<'a, str>,
}

/// Collects the declarations of the sheets that apply to `node` into `out`.
pub(crate) fn collect<'a>(
    facts: &DomFacts<'a>,
    node: NodeId,
    sheets: &[&StyleSheet<'a>],
    out: &mut Vec<RawDeclaration<'a>>,
) {
    out.clear();
    for (sheet, stylesheet) in sheets.iter().enumerate() {
        for rule in stylesheet.rules() {
            let Some(specificity) = rule.selectors().matching_specificity(facts, node) else {
                continue;
            };
            let weight = Weight {
                specificity,
                inline: false,
                sheet,
                order: rule.order(),
            };
            for (index, declaration) in rule.declarations().iter().enumerate() {
                out.push(RawDeclaration {
                    important: declaration.is_important(),
                    weight,
                    index,
                    name: declaration.name(),
                    value: declaration.value(),
                });
            }
        }
    }
}

/// Collects the declarations of the sheets that name `pseudo` on `node` into
/// `out`.
pub(crate) fn collect_pseudo<'a>(
    facts: &DomFacts<'a>,
    node: NodeId,
    sheets: &[&StyleSheet<'a>],
    pseudo: PseudoElement,
    out: &mut Vec<RawDeclaration<'a>>,
) {
    out.clear();
    for (sheet, stylesheet) in sheets.iter().enumerate() {
        for rule in stylesheet.rules() {
            let Some(specificity) = rule
                .selectors()
                .matching_specificity_with_pseudo(facts, node, pseudo)
            else {
                continue;
            };
            let weight = Weight {
                specificity,
                inline: false,
                sheet,
                order: rule.order(),
            };
            for (index, declaration) in rule.declarations().iter().enumerate() {
                out.push(RawDeclaration {
                    important: declaration.is_important(),
                    weight,
                    index,
                    name: declaration.name(),
                    value: declaration.value(),
                });
            }
        }
    }
}

/// Adds the declarations of an element's `style` attribute to `out`.
pub(crate) fn collect_inline<'a>(
    declarations: &[Declaration<'a>],
    out: &mut Vec<RawDeclaration<'a>>,
) {
    let weight = Weight {
        specificity: Specificity::default(),
        inline: true,
        sheet: 0,
        order: 0,
    };
    for (index, declaration) in declarations.iter().enumerate() {
        out.push(RawDeclaration {
            important: declaration.is_important(),
            weight,
            index,
            name: declaration.name(),
            value: declaration.value(),
        });
    }
}

/// Inputs that affect how one element's declarations expand.
pub(crate) struct ExpandContext<'a> {
    /// The writing mode declared on this element or inherited from its parent.
    pub(crate) writing: &'a str,
    /// The direction declared on this element or inherited from its parent.
    pub(crate) direction: &'a str,
    /// True when the parent is a flex or grid container.
    pub(crate) parent_flex_or_grid: bool,
}

/// Expands the declarations of one element into longhand candidates.
///
/// Custom property declarations are skipped: they feed the custom map, whose
/// values resolve every `var()` reference before a declaration is expanded.
/// Returns how often a declaration named a property the crate does not know.
pub(crate) fn expand<'a>(
    declarations: &[RawDeclaration<'a>],
    custom: &CustomMap<'a>,
    facts: &DomFacts<'a>,
    node: NodeId,
    context: ExpandContext<'_>,
    out: &mut Vec<Candidate<'a>>,
) -> usize {
    let mut writing_mode = context.writing;
    let mut direction = context.direction;
    let parent_flex_or_grid = context.parent_flex_or_grid;
    for declaration in declarations {
        if declaration.name.eq_ignore_ascii_case("writing-mode") {
            let value = declaration.value.trim();
            if !["inherit", "initial", "unset", "revert"]
                .iter()
                .any(|keyword| value.eq_ignore_ascii_case(keyword))
            {
                writing_mode = value;
            }
        } else if declaration.name.eq_ignore_ascii_case("direction") {
            let value = declaration.value.trim();
            if value.eq_ignore_ascii_case("rtl") || value.eq_ignore_ascii_case("ltr") {
                direction = value;
            }
        }
    }
    let mut legacy_box = false;
    let mut legacy_horizontal = false;
    for declaration in declarations {
        if declaration.name.eq_ignore_ascii_case("display") {
            legacy_box = matches!(
                declaration.value.trim().to_ascii_lowercase().as_str(),
                "-webkit-box" | "-webkit-inline-box"
            );
        } else if declaration.name.eq_ignore_ascii_case("-webkit-box-orient") {
            legacy_horizontal = declaration.value.trim().eq_ignore_ascii_case("horizontal");
        }
    }
    let legacy_box = legacy_box && !legacy_horizontal;
    let mut writing = LogicalWriting::read(writing_mode, direction);
    // Absolute boxes need their physical offsets resolved for the box axes;
    // layout does not yet map logical sizes of out-of-flow boxes in a vertical
    // writing mode, so keep the old horizontal mapping for them.
    let out_of_flow = declarations.iter().any(|declaration| {
        declaration.name.eq_ignore_ascii_case("position")
            && (declaration.value.trim().eq_ignore_ascii_case("absolute")
                || declaration.value.trim().eq_ignore_ascii_case("fixed"))
    });
    let flex_or_grid = declarations.iter().any(|declaration| {
        declaration.name.eq_ignore_ascii_case("display") && {
            let value = declaration.value.trim();
            value.eq_ignore_ascii_case("flex")
                || value.eq_ignore_ascii_case("inline-flex")
                || value.eq_ignore_ascii_case("grid")
                || value.eq_ignore_ascii_case("inline-grid")
                || value.eq_ignore_ascii_case("grid-lanes")
                || value.eq_ignore_ascii_case("inline-grid-lanes")
        }
    });
    if out_of_flow || !(flex_or_grid || parent_flex_or_grid) {
        // Block flow still lays out horizontal physical axes; vertical logical
        // mapping is enabled for flex and grid containers and their items until
        // block layout maps vertical writing modes.
        writing.0.vertical_ok = false;
    }
    let mut ignored = 0;
    for declaration in declarations {
        if variables::is_custom(declaration.name) {
            continue;
        }
        ignored += push(out, declaration, custom, facts, node, writing, legacy_box);
    }
    ignored
}

/// The axis mapping of logical properties for the writing mode and direction
/// of a box.
#[derive(Clone, Copy, Debug)]
pub(crate) struct LogicalWriting(logical::LogicalAxes);

impl LogicalWriting {
    fn read(writing: &str, direction: &str) -> Self {
        let writing = writing.trim();
        let vertical = writing.eq_ignore_ascii_case("vertical-rl")
            || writing.eq_ignore_ascii_case("sideways-rl")
            || writing.eq_ignore_ascii_case("vertical-lr")
            || writing.eq_ignore_ascii_case("sideways-lr");
        let right_to_left_blocks = writing.eq_ignore_ascii_case("vertical-rl")
            || writing.eq_ignore_ascii_case("sideways-rl");
        let rtl = direction.trim().eq_ignore_ascii_case("rtl");
        Self(logical::LogicalAxes {
            vertical,
            right_to_left_blocks,
            rtl,
            vertical_ok: true,
        })
    }
}

/// Returns a copy of `base` with the declarations of one `@position-try`
/// rule applied over it.
///
/// The declarations override only the properties they name, so the rest of the
/// box keeps its cascaded style. Shorthands expand to their longhands with the
/// writing mode and direction of `base`.
pub(crate) fn position_try<'a>(
    base: &ComputedStyle<'a>,
    declarations: &[Declaration<'a>],
) -> ComputedStyle<'a> {
    let writing = LogicalWriting::read(
        base.get(PropertyId::WritingMode),
        base.get(PropertyId::Direction),
    );
    let weight = Weight {
        specificity: Specificity::default(),
        inline: true,
        sheet: 0,
        order: 0,
    };
    let mut candidates = Vec::new();
    for (index, declaration) in declarations.iter().enumerate() {
        let name = declaration.name();
        if variables::is_custom(name)
            || name.eq_ignore_ascii_case("position-try")
            || name.eq_ignore_ascii_case("position-try-fallbacks")
        {
            continue;
        }
        let value = declaration.value();
        let important = declaration.is_important();
        let mut add = |property: PropertyId, value: &'a str, offset: usize| {
            candidates.push(Candidate {
                important,
                weight,
                index: index * 8 + offset,
                property,
                value: Cow::Borrowed(value),
            });
        };
        expand::expand_properties(name, value, writing, false, &mut add);
    }
    let mut style = base.clone();
    let inherited = base.clone();
    apply(&mut candidates, &mut style, &inherited);
    style
}

/// Writes the winning value of every property into `style`.
pub(crate) fn apply<'a>(
    candidates: &mut [Candidate<'a>],
    style: &mut ComputedStyle<'a>,
    inherited: &ComputedStyle<'a>,
) {
    candidates.sort_by_key(|candidate| {
        (
            candidate.important,
            candidate.weight.inline,
            candidate.weight.specificity,
            candidate.weight.sheet,
            candidate.weight.order,
            candidate.index,
        )
    });
    // The style holds the user agent defaults and any presentational hints
    // before the author cascade starts; `revert` rolls back to them.
    let user_agent = style.clone();
    for candidate in candidates.iter() {
        let trimmed = candidate.value.trim();
        let value = if trimmed.eq_ignore_ascii_case("inherit") {
            inherited.value(candidate.property)
        } else if trimmed.eq_ignore_ascii_case("unset") {
            if candidate.property.is_inherited() {
                inherited.value(candidate.property)
            } else {
                Cow::Borrowed(candidate.property.initial())
            }
        } else if trimmed.eq_ignore_ascii_case("revert")
            || trimmed.eq_ignore_ascii_case("revert-layer")
        {
            user_agent.value(candidate.property)
        } else if trimmed.eq_ignore_ascii_case("initial") {
            Cow::Borrowed(candidate.property.initial())
        } else {
            candidate.value.clone()
        };
        style.set(candidate.property, value.clone());
        if candidate.property == PropertyId::BorderRadius {
            if trimmed.eq_ignore_ascii_case("inherit") {
                for (_, corner) in radius::CORNERS {
                    style.set(corner, inherited.value(corner));
                }
            } else if trimmed.eq_ignore_ascii_case("revert")
                || trimmed.eq_ignore_ascii_case("revert-layer")
            {
                for (_, corner) in radius::CORNERS {
                    style.set(corner, user_agent.value(corner));
                }
            } else {
                radius::apply_border_radius(style, value.as_ref());
            }
        }
    }
}
