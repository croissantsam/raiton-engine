//! Compound selectors, the simple selectors they hold and specificity.

mod an_plus_b;
mod attribute;

pub use an_plus_b::AnPlusB;
pub use attribute::{AttributeCase, AttributeOperator, AttributeSelector};

use crate::selector::{Selector, SelectorList};

/// A simple selector: the smallest selector that matches on its own.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SimpleSelector {
    /// A type selector: `p`, `*`, `ns|div`, `*|div` or `|div`.
    Type(TypeSelector),
    /// `#id`, compared byte for byte.
    Id(String),
    /// `.class`, compared byte for byte.
    Class(String),
    /// `[attr]` and its comparison forms.
    Attribute(AttributeSelector),
    /// `:is()`, `:not()` or `:where()`.
    Pseudo(PseudoClass),
}

impl SimpleSelector {
    /// Returns the specificity this simple selector adds.
    pub fn specificity(&self) -> Specificity {
        match self {
            Self::Type(selector) => {
                if selector.local_name().is_some() {
                    Specificity::new(0, 0, 1)
                } else {
                    Specificity::new(0, 0, 0)
                }
            }
            Self::Id(_) => Specificity::new(1, 0, 0),
            Self::Class(_) | Self::Attribute(_) => Specificity::new(0, 1, 0),
            Self::Pseudo(pseudo) => pseudo.specificity(),
        }
    }
}

/// A namespace qualifier on a type or attribute selector.
///
/// Zip declares no namespace prefix, so a parser builds only the three bare
/// forms. [`Namespace::Named`] is here for a caller that resolves a declared
/// prefix itself.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum Namespace {
    /// No prefix. A type selector then follows any namespace, because Zip
    /// declares no default namespace; an attribute selector then means an
    /// attribute with no namespace.
    #[default]
    Default,
    /// `*|`: any namespace.
    Any,
    /// `|`: no namespace.
    None,
    /// `prefix|`: the namespace a caller declares for that prefix.
    Named(String),
}

impl Namespace {
    /// Returns true when an element or attribute namespace fits this qualifier.
    ///
    /// `uri` is `None` when the item has no namespace.
    pub fn matches(&self, uri: Option<&str>) -> bool {
        match self {
            Self::Default | Self::Any => true,
            Self::None => uri.is_none_or(str::is_empty),
            Self::Named(name) => uri == Some(name.as_str()),
        }
    }

    /// Returns true when the qualifier is written without a prefix.
    pub fn is_default(&self) -> bool {
        matches!(self, Self::Default)
    }
}

/// A type selector and its namespace qualifier.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TypeSelector {
    namespace: Namespace,
    local_name: Option<String>,
}

impl TypeSelector {
    pub(crate) fn new(namespace: Namespace, local_name: Option<String>) -> Self {
        Self {
            namespace,
            local_name,
        }
    }

    /// Returns the namespace qualifier.
    pub fn namespace(&self) -> &Namespace {
        &self.namespace
    }

    /// Returns the type name, or `None` for `*`.
    pub fn local_name(&self) -> Option<&str> {
        self.local_name.as_deref()
    }

    /// Returns true when the name is `*`.
    pub fn is_universal(&self) -> bool {
        self.local_name.is_none()
    }
}

/// The argument of `:has()`: relative selectors, anchored to the subject.
///
/// Each selector starts with an implicit or explicit `:scope` compound, so the
/// matcher can run it over the subtree of the subject with the usual engine.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HasSelector {
    selectors: Vec<Selector>,
    specificity: Specificity,
}

impl HasSelector {
    pub(crate) fn new(selectors: Vec<Selector>, specificity: Specificity) -> Self {
        Self {
            selectors,
            specificity,
        }
    }

    /// Returns the anchored selectors, in source order.
    pub fn selectors(&self) -> &[Selector] {
        &self.selectors
    }
}

/// A pseudo-element named by a selector.
///
/// A pseudo-element selects a part of an element, not an element. The cascade
/// uses the name to build the style of that part. A query for elements never
/// matches one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PseudoElement {
    /// `::before`: generated content before the element.
    Before,
    /// `::after`: generated content after the element.
    After,
    /// `::first-line`: the first line of a block.
    FirstLine,
    /// `::first-letter`: the first letter and its punctuation.
    FirstLetter,
    /// `::selection`: the selected text.
    Selection,
    /// A functional pseudo-element such as `::slotted()`, which selects no
    /// element of the light tree.
    Other,
}

/// A pseudo-class this matcher understands.
///
/// `:is()`, `:not()` and `:where()` hold a selector list. The structural forms
/// look at the position of the element among its siblings or at its content.
/// Every other pseudo-class and every pseudo-element stays a parse error.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PseudoClass {
    /// `:is(...)`: any argument matches.
    Is(SelectorList),
    /// `:not(...)`: no argument matches.
    Not(SelectorList),
    /// `:where(...)`: any argument matches and adds no specificity.
    Where(SelectorList),
    /// `:first-child`: the first element child of its parent.
    FirstChild,
    /// `:last-child`: the last element child of its parent.
    LastChild,
    /// `:nth-child(An+B of S)`: its position among the element children that
    /// match `S`, or among all element children when `S` is absent.
    NthChild(AnPlusB, Option<SelectorList>),
    /// `:nth-of-type(An+B)`: its position among the siblings of its type.
    NthOfType(AnPlusB),
    /// `:nth-last-child(An+B of S)`: its position counted from the last sibling
    /// that matches `S`, or from the last sibling when `S` is absent.
    NthLastChild(AnPlusB, Option<SelectorList>),
    /// `:nth-last-of-type(An+B)`: its position among the siblings of its type,
    /// counted from the last one.
    NthLastOfType(AnPlusB),
    /// `:first-of-type`: the first sibling with the same type.
    FirstOfType,
    /// `:last-of-type`: the last sibling with the same type.
    LastOfType,
    /// `:only-child`: the only element child of its parent.
    OnlyChild,
    /// `:only-of-type`: the only sibling with the same type.
    OnlyOfType,
    /// `:enabled`: a form control that is not disabled.
    Enabled,
    /// `:disabled`: a form control that is disabled, directly or through a
    /// disabled `fieldset` ancestor.
    Disabled,
    /// `:checked`: a checked `input` or a selected `option`.
    Checked,
    /// `:required`: a form control that takes `required` and carries it.
    Required,
    /// `:optional`: a form control that takes `required` and omits it.
    Optional,
    /// `:root`: the document element.
    Root,
    /// `:host`: the element that hosts the shadow tree of the query scope.
    Host,
    /// `:link` or `:any-link`: an `a` or `area` with an `href` attribute.
    Link(bool),
    /// `:visited`: no page has a browsing history, so it never matches.
    Visited,
    /// `:target`: the page has no URL fragment, so it never matches.
    Target,
    /// `:dir(ltr)`: the directionality of the element, as a lowercase word.
    Dir(String),
    /// `:lang(en)`: the element language, from the nearest `lang` ancestor.
    Lang(Vec<String>),
    /// A pseudo-element such as `::before`: it selects no element.
    PseudoElement(PseudoElement),
    /// `:has(...)`: a relative selector matches inside the element.
    Has(HasSelector),
    /// `:empty`: no element child and no text with data.
    Empty,
    /// `:invalid`: a form control that fails constraint validation, or a
    /// `fieldset` with an invalid descendant.
    Invalid,
    /// The internal `:scope` anchor that `:has()` puts in front of its
    /// relative selector. It compares with the `:has()` subject, not with the
    /// scope of the surrounding query.
    HasAnchor,
    /// `:scope`: the element the selector is scoped to.
    Scope,
    /// A pseudo-class that parses and matches no element yet, such as
    /// `:hover`, `:state()`, `:heading()` or `:host()`. The name is lowercase
    /// and the arguments, when present, are canonical text.
    Named {
        /// Lowercase pseudo-class name without the colon.
        name: String,
        /// Canonical argument text between the parentheses.
        arguments: Option<String>,
    },
    /// A pseudo-element that matches no element, such as `::part(foo)` or
    /// `::placeholder`. The name is lowercase and the arguments, when present,
    /// are canonical text.
    PseudoElementNamed {
        /// Lowercase pseudo-element name without the two colons.
        name: String,
        /// Canonical argument text between the parentheses.
        arguments: Option<String>,
    },
}

impl PseudoClass {
    /// Returns the selector list of a logical pseudo-class.
    pub fn selectors(&self) -> Option<&SelectorList> {
        match self {
            Self::Is(list) | Self::Not(list) | Self::Where(list) => Some(list),
            _ => None,
        }
    }

    /// Returns the specificity this pseudo-class adds.
    ///
    /// It is the highest specificity among the arguments for `:is()` and
    /// `:not()`, and zero for `:where()`, as Selectors Level 4 requires. Every
    /// other pseudo-class counts once, like a class.
    pub fn specificity(&self) -> Specificity {
        match self {
            Self::Where(_) => Specificity::new(0, 0, 0),
            Self::Is(list) | Self::Not(list) => list
                .selectors()
                .iter()
                .map(Selector::specificity)
                .max()
                .unwrap_or_default(),
            Self::Has(has) => has.specificity,
            Self::NthChild(_, Some(list)) | Self::NthLastChild(_, Some(list)) => {
                let inner = list
                    .selectors()
                    .iter()
                    .map(Selector::specificity)
                    .max()
                    .unwrap_or_default();
                Specificity::new(0, 1, 0).add(inner)
            }
            Self::PseudoElement(_) => Specificity::new(0, 0, 1),
            _ => Specificity::new(0, 1, 0),
        }
    }
}

/// A compound selector: simple selectors that must all match the same element.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CompoundSelector {
    simples: Vec<SimpleSelector>,
    specificity: Specificity,
}

impl CompoundSelector {
    pub(crate) fn new(simples: Vec<SimpleSelector>) -> Self {
        let mut specificity = Specificity::default();
        for simple in &simples {
            specificity = specificity.add(simple.specificity());
        }
        Self {
            simples,
            specificity,
        }
    }

    /// Returns the simple selectors in source order.
    pub fn simples(&self) -> &[SimpleSelector] {
        &self.simples
    }

    /// Returns the summed specificity of the simple selectors.
    pub fn specificity(&self) -> Specificity {
        self.specificity
    }
}

/// Selector specificity as the counts of ids, classes and type names.
///
/// The ordering is lexicographic: ids first, then classes and attributes, then
/// types. A larger value wins the cascade.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct Specificity {
    ids: u32,
    classes: u32,
    types: u32,
}

impl Specificity {
    /// Creates a specificity from its three counts.
    pub const fn new(ids: u32, classes: u32, types: u32) -> Self {
        Self {
            ids,
            classes,
            types,
        }
    }

    /// Returns the number of id selectors.
    pub const fn ids(self) -> u32 {
        self.ids
    }

    /// Returns the number of class and attribute selectors.
    pub const fn classes(self) -> u32 {
        self.classes
    }

    /// Returns the number of type selectors.
    pub const fn types(self) -> u32 {
        self.types
    }

    /// Returns the sum of two specificities.
    pub const fn add(self, other: Self) -> Self {
        Self {
            ids: self.ids + other.ids,
            classes: self.classes + other.classes,
            types: self.types + other.types,
        }
    }
}
