//! Script errors and the outcome of one script execution.

use std::error::Error;
use std::fmt;

/// A page script that threw or failed to parse.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptError {
    /// Constructor name of the error, such as `TypeError`.
    pub name: String,
    /// Readable error message.
    pub message: String,
}

impl fmt::Display for ScriptError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.message.is_empty() {
            write!(formatter, "{}", self.name)
        } else {
            write!(formatter, "{}: {}", self.name, self.message)
        }
    }
}

impl Error for ScriptError {}

/// The result of one script execution.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptOutcome {
    /// The completion value converted to text, or `None` when it is undefined.
    pub completion: Option<String>,
    /// Number of `document.write` calls the script made.
    pub document_writes: usize,
    /// Number of bytes the script passed to `document.write`.
    pub bytes_written: usize,
    /// Number of DOM nodes the script created or imported.
    pub nodes_added: usize,
}
