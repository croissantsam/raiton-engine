//! Shared lexical rules and the error type for expectation and result files.
//!
//! Both file kinds use the same line based text format: `#` starts a comment,
//! blank lines are ignored, and the first word of a line is a directive. This
//! module holds the rules that keep the two parsers from drifting.

use std::error::Error;
use std::fmt;

/// A malformed expectation or result file.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum FormatError {
    /// The file has no `suite` directive.
    MissingSuite,
    /// The file has no `revision` directive.
    MissingRevision,
    /// A `suite` or `revision` directive appears twice.
    DuplicateDirective {
        /// One-based line number of the second directive.
        line: usize,
        /// Directive name.
        directive: &'static str,
    },
    /// The suite name is empty or uses a character outside `a-z`, `0-9`, `-`
    /// and `_`.
    InvalidSuite(String),
    /// The revision is not a lowercase forty character commit hash.
    InvalidRevision(String),
    /// The line starts with a directive the format does not define.
    UnknownDirective {
        /// One-based line number.
        line: usize,
        /// Offending directive.
        directive: String,
    },
    /// The line is missing a required field.
    MissingField {
        /// One-based line number.
        line: usize,
        /// Field that is missing.
        field: &'static str,
    },
    /// The test path is absolute or has an empty or dot segment.
    InvalidPath {
        /// One-based line number.
        line: usize,
        /// Offending path.
        path: String,
    },
    /// The owner handle does not start with `@`.
    InvalidOwner {
        /// One-based line number.
        line: usize,
        /// Offending handle.
        owner: String,
    },
    /// The same test path appears twice in one file.
    DuplicatePath {
        /// One-based line number of the second entry.
        line: usize,
        /// Repeated path.
        path: String,
    },
    /// The line has text after the last field it allows.
    TrailingText {
        /// One-based line number.
        line: usize,
    },
}

impl fmt::Display for FormatError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingSuite => formatter.write_str("missing 'suite' directive"),
            Self::MissingRevision => formatter.write_str("missing 'revision' directive"),
            Self::DuplicateDirective { line, directive } => {
                write!(formatter, "line {line}: repeated '{directive}' directive")
            }
            Self::InvalidSuite(suite) => write!(formatter, "invalid suite name: {suite}"),
            Self::InvalidRevision(revision) => write!(
                formatter,
                "invalid revision {revision}: expected a lowercase 40 character commit hash"
            ),
            Self::UnknownDirective { line, directive } => {
                write!(formatter, "line {line}: unknown directive '{directive}'")
            }
            Self::MissingField { line, field } => {
                write!(formatter, "line {line}: missing {field}")
            }
            Self::InvalidPath { line, path } => {
                write!(formatter, "line {line}: invalid test path '{path}'")
            }
            Self::InvalidOwner { line, owner } => write!(
                formatter,
                "line {line}: invalid owner '{owner}': expected a handle such as @html"
            ),
            Self::DuplicatePath { line, path } => {
                write!(formatter, "line {line}: repeated test path '{path}'")
            }
            Self::TrailingText { line } => {
                write!(
                    formatter,
                    "line {line}: unexpected text after the last field"
                )
            }
        }
    }
}

impl Error for FormatError {}

/// Splits the first whitespace separated token from `text`.
///
/// The second element is the unmodified remainder, so a caller can keep a
/// reason that contains spaces.
pub(crate) fn take_token(text: &str) -> (Option<&str>, &str) {
    let rest = text.trim_start();
    if rest.is_empty() {
        return (None, rest);
    }
    match rest.find(char::is_whitespace) {
        Some(index) => (Some(&rest[..index]), &rest[index..]),
        None => (Some(rest), ""),
    }
}

/// Reports whether `name` is a usable suite name.
pub(crate) fn is_suite_name(name: &str) -> bool {
    let mut chars = name.chars();
    match chars.next() {
        Some(first) if first.is_ascii_alphabetic() => {}
        _ => return false,
    }
    chars.all(|character| character.is_ascii_alphanumeric() || character == '-' || character == '_')
}

/// Reports whether `revision` is a pinned lowercase commit hash.
pub(crate) fn is_revision(revision: &str) -> bool {
    revision.len() == 40
        && revision
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

/// Reports whether `path` is a suite-relative test path.
pub(crate) fn is_relative_path(path: &str) -> bool {
    if path.is_empty() || path.starts_with('/') || path.contains('\\') {
        return false;
    }
    if path
        .chars()
        .any(|character| character.is_control() || character.is_whitespace())
    {
        return false;
    }
    path.split('/')
        .all(|segment| !matches!(segment, "" | "." | ".."))
}

/// Reports whether `owner` is a handle such as `@html`.
pub(crate) fn is_owner(owner: &str) -> bool {
    let Some(name) = owner.strip_prefix('@') else {
        return false;
    };
    !name.is_empty()
        && name.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.')
        })
}
