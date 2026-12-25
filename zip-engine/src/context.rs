//! Browser contexts and their configuration.

use crate::ids::{ContextId, PageId};

/// Configuration for a new browser context.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ContextConfig {
    /// Optional host-defined name used for diagnostics.
    pub name: Option<String>,
    /// Maximum number of pages that may exist in the context at once.
    pub max_pages: usize,
}

impl Default for ContextConfig {
    fn default() -> Self {
        Self {
            name: None,
            max_pages: 64,
        }
    }
}

/// An isolated browser context.
///
/// A context owns the set of page identifiers created in it. Pages themselves
/// are stored by the [`Engine`](crate::Engine); this type only holds context
/// metadata and its page list.
#[derive(Debug)]
pub struct BrowserContext {
    pub(crate) id: ContextId,
    pub(crate) name: Option<String>,
    pub(crate) max_pages: usize,
    pub(crate) pages: Vec<PageId>,
}

impl BrowserContext {
    /// Returns the context identifier.
    pub fn id(&self) -> ContextId {
        self.id
    }

    /// Returns the host-defined context name.
    pub fn name(&self) -> Option<&str> {
        self.name.as_deref()
    }

    /// Returns the configured page limit.
    pub fn max_pages(&self) -> usize {
        self.max_pages
    }

    /// Returns the pages currently open in this context.
    pub fn pages(&self) -> &[PageId] {
        &self.pages
    }

    /// Returns `true` when the context has no pages.
    pub fn is_empty(&self) -> bool {
        self.pages.is_empty()
    }
}
