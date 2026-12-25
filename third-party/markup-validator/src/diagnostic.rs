//! Diagnostics and the report of one check.

/// Severity of one diagnostic.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Severity {
    /// An error: the document or the value is not conforming.
    Error,
    /// A warning: the document is conforming but the checker advises a change.
    Warning,
    /// An informational message.
    Info,
}

/// One diagnostic reported by the checker.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Diagnostic {
    /// Severity of the finding.
    pub severity: Severity,
    /// Identifier of the rule that reported it.
    pub rule: &'static str,
    /// Message text, without a source location.
    pub message: String,
}

/// What one check of a document did and found.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Report {
    /// Diagnostics in the order the checker found them.
    pub diagnostics: Vec<Diagnostic>,
    /// Number of element nodes the checker inspected.
    pub checked_elements: usize,
    /// Number of URL attribute values the checker inspected.
    pub checked_attributes: usize,
    /// Identifiers of the rules that ran over the document.
    pub rules: Vec<&'static str>,
}
