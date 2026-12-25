//! Compact identifiers for engine-owned objects.

use std::fmt;
use std::num::NonZeroU64;

/// Allocates the next identifier. Never returns zero and never reuses a value.
pub(crate) fn allocate(counter: &mut u64) -> Option<NonZeroU64> {
    let next = counter.checked_add(1)?;
    *counter = next;
    NonZeroU64::new(next)
}

/// Identifies a browser context owned by an [`Engine`](crate::Engine).
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ContextId(NonZeroU64);

impl ContextId {
    /// Creates an identifier from a raw non-zero value.
    ///
    /// Returns `None` when `raw` is zero. This function exists for boundaries
    /// such as FFI; the engine creates all identifiers.
    pub const fn from_raw(raw: u64) -> Option<Self> {
        match NonZeroU64::new(raw) {
            Some(value) => Some(Self(value)),
            None => None,
        }
    }

    pub(crate) const fn from_non_zero(value: NonZeroU64) -> Self {
        Self(value)
    }

    /// Returns the raw identifier value.
    pub const fn get(self) -> u64 {
        self.0.get()
    }
}

impl fmt::Debug for ContextId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "ContextId({})", self.0)
    }
}

impl fmt::Display for ContextId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

/// Identifies a page owned by an [`Engine`](crate::Engine).
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct PageId(NonZeroU64);

impl PageId {
    /// Creates an identifier from a raw non-zero value.
    ///
    /// Returns `None` when `raw` is zero. This function exists for boundaries
    /// such as FFI; the engine creates all identifiers.
    pub const fn from_raw(raw: u64) -> Option<Self> {
        match NonZeroU64::new(raw) {
            Some(value) => Some(Self(value)),
            None => None,
        }
    }

    pub(crate) const fn from_non_zero(value: NonZeroU64) -> Self {
        Self(value)
    }

    /// Returns the raw identifier value.
    pub const fn get(self) -> u64 {
        self.0.get()
    }
}

impl fmt::Debug for PageId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "PageId({})", self.0)
    }
}

impl fmt::Display for PageId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

/// Identifies one navigation attempt on a page.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct NavigationId(NonZeroU64);

impl NavigationId {
    pub(crate) const fn from_non_zero(value: NonZeroU64) -> Self {
        Self(value)
    }

    /// Returns the raw identifier value.
    pub const fn get(self) -> u64 {
        self.0.get()
    }
}

impl fmt::Debug for NavigationId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "NavigationId({})", self.0)
    }
}

impl fmt::Display for NavigationId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}
