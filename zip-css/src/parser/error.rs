//! Fatal stylesheet parse errors.

use std::error::Error;
use std::fmt;

/// A condition that stops stylesheet parsing.
///
/// The parser recovers from ordinary CSS errors, so most bad input still
/// produces a stylesheet. This type reports only the few conditions where
/// continuing would mean unbounded work.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum ParseError {
    /// Block or bracket nesting passed the parser limit.
    MaxNestingDepth {
        /// Largest nesting the parser accepts.
        limit: usize,
    },
}

impl fmt::Display for ParseError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MaxNestingDepth { limit } => {
                write!(formatter, "CSS nesting depth exceeds {limit}")
            }
        }
    }
}

impl Error for ParseError {}
