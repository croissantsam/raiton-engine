//! Selector parse errors.

use std::error::Error;
use std::fmt;

/// A condition that makes a selector list invalid.
///
/// A rule whose selector list is invalid is dropped as a whole, as CSS Selectors
/// Level 4 requires.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum SelectorError {
    /// The list or the input is empty, or a comma has no selector after it.
    EmptySelector,
    /// The input ended in the middle of a selector.
    UnexpectedEnd,
    /// A token appeared where the selector grammar does not allow it.
    UnexpectedToken,
    /// A pseudo-class or pseudo-element is not supported yet.
    UnsupportedPseudo,
    /// A namespace prefix is used that no `@namespace` rule declares.
    UnsupportedNamespace,
    /// A `:has()` appears inside another `:has()`.
    NestedHas,
    /// One complex selector has more compound selectors than the limit.
    MaxCompounds {
        /// Largest number of compound selectors in one complex selector.
        limit: usize,
    },
}

impl fmt::Display for SelectorError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptySelector => write!(formatter, "empty selector"),
            Self::UnexpectedEnd => write!(formatter, "selector ends in the middle of a term"),
            Self::UnexpectedToken => write!(formatter, "unexpected token in selector"),
            Self::UnsupportedPseudo => {
                write!(
                    formatter,
                    "pseudo-classes and pseudo-elements are not supported"
                )
            }
            Self::UnsupportedNamespace => {
                write!(formatter, "a namespace prefix must be declared")
            }
            Self::NestedHas => write!(formatter, "a :has() selector cannot nest inside :has()"),
            Self::MaxCompounds { limit } => {
                write!(
                    formatter,
                    "selector has more than {limit} compound selectors"
                )
            }
        }
    }
}

impl Error for SelectorError {}
