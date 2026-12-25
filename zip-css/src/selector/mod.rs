//! Selector parsing and matching.
//!
//! A selector list is parsed from the prelude of a rule and matched against
//! element facts that the caller supplies through [`ElementFacts`]. This crate
//! never reads a document: `zip-style` implements the trait over `zip-dom`.

mod error;
mod matching;
mod parse;
mod serialize;
mod simple;

pub use error::SelectorError;
pub use matching::ElementFacts;
pub use parse::{parse_selector_list, parse_selector_list_strict};
pub use simple::{
    AnPlusB, AttributeCase, AttributeOperator, AttributeSelector, CompoundSelector, HasSelector,
    Namespace, PseudoClass, PseudoElement, SimpleSelector, Specificity, TypeSelector,
};

use matching::matches;

/// Largest number of compound selectors in one complex selector.
///
/// Deeper input returns [`SelectorError::MaxCompounds`] instead of spending
/// unbounded time on backtracking.
pub const MAX_COMPOUNDS: usize = 64;

/// How two compound selectors are joined.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Combinator {
    /// Whitespace: any ancestor matches the compound to the left.
    Descendant,
    /// `>`: the parent matches the compound to the left.
    Child,
    /// `+`: the previous sibling matches the compound to the left.
    NextSibling,
    /// `~`: one of the previous siblings matches the compound to the left.
    SubsequentSibling,
}

/// One complex selector: compound selectors joined by combinators.
///
/// `compounds` and `combinators` are parallel: `combinators[i]` joins
/// `compounds[i]` and `compounds[i + 1]`, so there is always one combinator
/// fewer than compounds.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Selector {
    compounds: Vec<CompoundSelector>,
    combinators: Vec<Combinator>,
    specificity: Specificity,
}

impl Selector {
    pub(crate) fn new(compounds: Vec<CompoundSelector>, combinators: Vec<Combinator>) -> Self {
        let mut specificity = Specificity::default();
        for compound in &compounds {
            specificity = specificity.add(compound.specificity());
        }
        Self {
            compounds,
            combinators,
            specificity,
        }
    }

    /// Returns the compound selectors from left to right.
    pub fn compounds(&self) -> &[CompoundSelector] {
        &self.compounds
    }

    /// Returns the combinators between the compounds.
    pub fn combinators(&self) -> &[Combinator] {
        &self.combinators
    }

    /// Returns the summed specificity of every compound.
    pub fn specificity(&self) -> Specificity {
        self.specificity
    }

    /// Returns true when this selector matches `node`.
    ///
    /// `:scope` stands for the root element here. A query that knows its scope
    /// calls [`Selector::matches_with_scope`].
    pub fn matches<F: ElementFacts>(&self, facts: &F, node: F::Node) -> bool {
        self.matches_with_scope(facts, node, None)
    }

    /// Returns true when this selector names `pseudo` on `node`.
    ///
    /// The pseudo-element is ignored for the element part of the match, so a
    /// cascade can build the style of that part. A query for elements uses
    /// [`Selector::matches`] instead, which never matches a pseudo-element.
    pub fn matches_pseudo_element<F: ElementFacts>(
        &self,
        facts: &F,
        node: F::Node,
        pseudo: PseudoElement,
    ) -> bool {
        matching::matches_pseudo_element(facts, node, self, pseudo, None)
    }

    /// Returns true when this selector matches `node`, with `scope` for
    /// `:scope`.
    pub fn matches_with_scope<F: ElementFacts>(
        &self,
        facts: &F,
        node: F::Node,
        scope: Option<F::Node>,
    ) -> bool {
        matches(facts, node, self, scope)
    }
}

/// A comma separated selector list, as a rule prelude holds it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SelectorList {
    selectors: Vec<Selector>,
    /// Canonical text of a forgiving list whose source must be kept, such as
    /// the argument of `:is()` or `:where()`.
    serialized: Option<String>,
}

impl SelectorList {
    pub(crate) fn new(selectors: Vec<Selector>) -> Self {
        Self {
            selectors,
            serialized: None,
        }
    }

    /// Returns the canonical text kept from a forgiving parse, if any.
    pub(crate) fn serialized(&self) -> Option<&str> {
        self.serialized.as_deref()
    }

    /// Keeps canonical source text for a forgiving list.
    pub(crate) fn with_serialized(mut self, text: String) -> Self {
        self.serialized = Some(text);
        self
    }

    /// Serializes the list in canonical CSSOM form.
    pub fn to_css(&self) -> String {
        serialize::selector_list(self)
    }

    /// Returns the selectors in source order.
    pub fn selectors(&self) -> &[Selector] {
        &self.selectors
    }

    /// Returns the number of selectors in the list.
    pub fn len(&self) -> usize {
        self.selectors.len()
    }

    /// Returns true when the list holds no selector.
    pub fn is_empty(&self) -> bool {
        self.selectors.is_empty()
    }

    /// Returns true when any selector in the list matches `node`.
    pub fn matches<F: ElementFacts>(&self, facts: &F, node: F::Node) -> bool {
        self.matches_with_scope(facts, node, None)
    }

    /// Returns true when any selector in the list matches `node`, with `scope`
    /// for `:scope`.
    pub fn matches_with_scope<F: ElementFacts>(
        &self,
        facts: &F,
        node: F::Node,
        scope: Option<F::Node>,
    ) -> bool {
        self.selectors
            .iter()
            .any(|selector| selector.matches_with_scope(facts, node, scope))
    }

    /// Returns the highest specificity of the selectors that match `node`.
    ///
    /// Returns `None` when no selector matches. The cascade uses this value, so
    /// a longer list cannot lower a rule's weight.
    pub fn matching_specificity<F: ElementFacts>(
        &self,
        facts: &F,
        node: F::Node,
    ) -> Option<Specificity> {
        self.selectors
            .iter()
            .filter(|selector| selector.matches(facts, node))
            .map(Selector::specificity)
            .max()
    }

    /// Returns the highest specificity of the selectors that name `pseudo` on
    /// `node`.
    ///
    /// Returns `None` when no selector names that pseudo-element on the node.
    pub fn matching_specificity_with_pseudo<F: ElementFacts>(
        &self,
        facts: &F,
        node: F::Node,
        pseudo: PseudoElement,
    ) -> Option<Specificity> {
        self.selectors
            .iter()
            .filter(|selector| selector.matches_pseudo_element(facts, node, pseudo))
            .map(Selector::specificity)
            .max()
    }
}
