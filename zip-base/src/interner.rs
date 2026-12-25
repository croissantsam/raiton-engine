//! String interning with stable compact identifiers.

use std::collections::HashMap;
use std::collections::hash_map::RandomState;
use std::fmt;
use std::hash::BuildHasher;
use std::num::NonZeroU32;

/// Identifies a string interned in an [`Interner`].
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct InternedStr(NonZeroU32);

impl InternedStr {
    /// Creates an identifier from a raw non-zero value.
    ///
    /// Returns `None` when `raw` is zero. Identifiers produced here are not
    /// guaranteed to exist in any interner.
    pub const fn from_raw(raw: u32) -> Option<Self> {
        match NonZeroU32::new(raw) {
            Some(value) => Some(Self(value)),
            None => None,
        }
    }

    /// Returns the raw identifier value.
    pub const fn get(self) -> u32 {
        self.0.get()
    }
}

impl fmt::Debug for InternedStr {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "InternedStr({})", self.0)
    }
}

/// Owns strings and returns stable compact identifiers.
///
/// Interning the same string twice returns the same identifier. Identifiers
/// stay valid while the interner lives. Strings are stored once; hash buckets
/// hold only identifiers. The hasher is randomly keyed so untrusted input
/// cannot easily force collision chains.
#[derive(Debug)]
pub struct Interner {
    strings: Vec<Box<str>>,
    buckets: HashMap<u64, Vec<InternedStr>>,
    hash_builder: RandomState,
}

impl Interner {
    /// Creates an empty interner.
    pub fn new() -> Self {
        Self {
            strings: Vec::new(),
            buckets: HashMap::new(),
            hash_builder: RandomState::new(),
        }
    }

    /// Interns `value` and returns its stable identifier.
    ///
    /// # Panics
    ///
    /// Panics only when the interner reaches its `u32::MAX` identifier limit.
    /// Callers must use resource limits that make this unreachable.
    pub fn intern(&mut self, value: &str) -> InternedStr {
        let hash = self.hash_builder.hash_one(value);
        if let Some(ids) = self.buckets.get(&hash) {
            for &id in ids {
                if self.resolve(id) == Some(value) {
                    return id;
                }
            }
        }

        let next = self
            .strings
            .len()
            .checked_add(1)
            .expect("interner length fits in usize");
        let raw = u32::try_from(next).expect("interner identifier space (u32) exhausted");
        let id = InternedStr(NonZeroU32::new(raw).expect("interning starts at one"));
        self.strings.push(value.into());
        self.buckets.entry(hash).or_default().push(id);
        id
    }

    /// Returns the string for `id`, or `None` when the id is unknown.
    pub fn resolve(&self, id: InternedStr) -> Option<&str> {
        let index = usize::try_from(id.get().checked_sub(1)?).ok()?;
        self.strings.get(index).map(Box::as_ref)
    }

    /// Returns the number of interned strings.
    pub fn len(&self) -> usize {
        self.strings.len()
    }

    /// Returns `true` when no strings are interned.
    pub fn is_empty(&self) -> bool {
        self.strings.is_empty()
    }
}

impl Default for Interner {
    fn default() -> Self {
        Self::new()
    }
}
