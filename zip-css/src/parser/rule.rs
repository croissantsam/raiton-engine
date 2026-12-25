//! Stylesheet, qualified rule and at-rule types.

use super::declaration::Declaration;

/// A parsed stylesheet.
///
/// Qualified rules and at-rules are kept in separate lists, each in source
/// order. At-rules stay raw because their preludes and blocks need dedicated
/// parsers in later milestones.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Stylesheet<'a> {
    rules: Vec<QualifiedRule<'a>>,
    at_rules: Vec<AtRule<'a>>,
}

impl<'a> Stylesheet<'a> {
    pub(crate) fn new(rules: Vec<QualifiedRule<'a>>, at_rules: Vec<AtRule<'a>>) -> Self {
        Self { rules, at_rules }
    }

    /// Returns the qualified rules in source order.
    pub fn rules(&self) -> &[QualifiedRule<'a>] {
        &self.rules
    }

    /// Returns the at-rules in source order.
    pub fn at_rules(&self) -> &[AtRule<'a>] {
        &self.at_rules
    }

    /// Returns true when the stylesheet holds no rule of either kind.
    pub fn is_empty(&self) -> bool {
        self.rules.is_empty() && self.at_rules.is_empty()
    }
}

/// A style rule: a selector prelude and its declaration list.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct QualifiedRule<'a> {
    prelude: &'a str,
    declarations: Vec<Declaration<'a>>,
    order: usize,
}

impl<'a> QualifiedRule<'a> {
    pub(crate) fn new(prelude: &'a str, declarations: Vec<Declaration<'a>>, order: usize) -> Self {
        Self {
            prelude,
            declarations,
            order,
        }
    }

    /// Returns the position of the rule among the top-level items of its sheet.
    pub fn order(&self) -> usize {
        self.order
    }

    /// Returns the selector text with surrounding whitespace removed.
    ///
    /// The text is raw CSS: escapes are not decoded and the selector is not
    /// parsed yet.
    pub fn prelude(&self) -> &'a str {
        self.prelude
    }

    /// Returns the declarations in source order.
    pub fn declarations(&self) -> &[Declaration<'a>] {
        &self.declarations
    }
}

/// An at-rule kept in raw form.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AtRule<'a> {
    name: &'a str,
    prelude: &'a str,
    block: Option<&'a str>,
    order: usize,
}

impl<'a> AtRule<'a> {
    pub(crate) fn new(
        name: &'a str,
        prelude: &'a str,
        block: Option<&'a str>,
        order: usize,
    ) -> Self {
        Self {
            name,
            prelude,
            block,
            order,
        }
    }

    /// Returns the position of the rule among the top-level items of its sheet.
    pub fn order(&self) -> usize {
        self.order
    }

    /// Returns the at-rule name without the `@`.
    pub fn name(&self) -> &'a str {
        self.name
    }

    /// Returns the raw prelude text, or an empty string when there is none.
    pub fn prelude(&self) -> &'a str {
        self.prelude
    }

    /// Returns the raw block text between `{` and `}`, when the rule has one.
    ///
    /// The text is not parsed: nested rules and declarations inside it stay
    /// untouched until a later milestone.
    pub fn block(&self) -> Option<&'a str> {
        self.block
    }
}
