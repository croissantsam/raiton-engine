//! Typed errors returned by public engine operations.

use crate::ids::{ContextId, PageId};
use std::error::Error;
use std::fmt;

/// Errors returned by public engine operations.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum EngineError {
    /// The engine was shut down and cannot accept more work.
    Shutdown,
    /// The configured browser context limit was reached.
    ContextLimitReached {
        /// Configured limit.
        limit: usize,
    },
    /// The page limit of a browser context was reached.
    PageLimitReached {
        /// Context that rejected the page.
        context: ContextId,
        /// Configured page limit.
        limit: usize,
    },
    /// The context identifier is not known to the engine.
    UnknownContext(ContextId),
    /// The page identifier is not known to the engine.
    UnknownPage(PageId),
    /// The URL is not syntactically valid for navigation.
    InvalidUrl {
        /// Rejected URL as provided by the caller.
        url: String,
    },
    /// The URL has a valid scheme that this milestone does not support.
    UnsupportedScheme {
        /// Lowercase scheme name.
        scheme: String,
    },
    /// The URL is valid but this destination is not supported yet.
    UnsupportedUrl {
        /// Rejected URL.
        url: String,
    },
    /// A network navigation failed before a document was loaded.
    NetworkError {
        /// URL of the navigation.
        url: String,
        /// Readable failure reason.
        message: String,
    },
    /// A `blob:` URL names a document that the page does not hold.
    UnknownBlob {
        /// Rejected URL.
        url: String,
    },
    /// A history URL would cross an origin boundary.
    HistorySecurityError {
        /// Rejected URL.
        url: String,
    },
    /// The event queue is full. Drain events and retry before changing state.
    EventQueueFull {
        /// Configured event limit.
        limit: usize,
    },
    /// All identifiers in the engine identifier space were used.
    IdSpaceExhausted,
    /// A page script threw or failed to parse.
    ScriptError {
        /// Constructor name of the error, such as `TypeError`.
        name: String,
        /// Readable error message.
        message: String,
    },
}

impl fmt::Display for EngineError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Shutdown => write!(formatter, "engine has been shut down"),
            Self::ContextLimitReached { limit } => {
                write!(formatter, "browser context limit reached (max {limit})")
            }
            Self::PageLimitReached { context, limit } => {
                write!(
                    formatter,
                    "page limit reached for context {context} (max {limit})"
                )
            }
            Self::UnknownContext(context) => write!(formatter, "unknown browser context {context}"),
            Self::UnknownPage(page) => write!(formatter, "unknown page {page}"),
            Self::InvalidUrl { url } => write!(formatter, "invalid URL: {url}"),
            Self::UnsupportedScheme { scheme } => {
                write!(formatter, "unsupported URL scheme: {scheme}")
            }
            Self::UnsupportedUrl { url } => write!(formatter, "unsupported URL: {url}"),
            Self::NetworkError { url, message } => {
                write!(formatter, "network navigation to {url} failed: {message}")
            }
            Self::UnknownBlob { url } => {
                write!(formatter, "no document for the blob URL: {url}")
            }
            Self::HistorySecurityError { url } => {
                write!(formatter, "history URL crosses an origin boundary: {url}")
            }
            Self::EventQueueFull { limit } => {
                write!(
                    formatter,
                    "engine event queue is full (max {limit}); drain events"
                )
            }
            Self::IdSpaceExhausted => write!(formatter, "engine identifier space exhausted"),
            Self::ScriptError { name, message } => {
                if message.is_empty() {
                    write!(formatter, "{name}")
                } else {
                    write!(formatter, "{name}: {message}")
                }
            }
        }
    }
}

impl Error for EngineError {}

impl From<zip_js::ScriptError> for EngineError {
    fn from(error: zip_js::ScriptError) -> Self {
        Self::ScriptError {
            name: error.name,
            message: error.message,
        }
    }
}
