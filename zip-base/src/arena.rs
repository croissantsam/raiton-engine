//! Generational arena storage for compact engine objects.

use std::fmt;

/// Identifies a live value in an [`Arena`].
///
/// Handles are opaque and only meaningful for the arena that created them.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ArenaId {
    index: u32,
    generation: u32,
}

impl ArenaId {
    /// Returns the slot index.
    pub const fn index(self) -> u32 {
        self.index
    }

    /// Returns the slot generation.
    pub const fn generation(self) -> u32 {
        self.generation
    }
}

impl fmt::Debug for ArenaId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "ArenaId({}g{})", self.index, self.generation)
    }
}

struct Slot<T> {
    generation: u32,
    value: Option<T>,
}

/// Linear arena that reuses removed slots without reviving old handles.
///
/// The generation of a slot increases every time the slot becomes free. A
/// stale [`ArenaId`] therefore never matches a newer value in the same slot.
/// Slots whose generation would wrap are retired, so an old handle can never
/// alias a new value.
///
/// The arena supports at most `u32::MAX` slots. Engine resource limits must
/// keep live object counts far below that bound.
pub struct Arena<T> {
    slots: Vec<Slot<T>>,
    free: Vec<u32>,
    len: usize,
}

impl<T> Arena<T> {
    /// Creates an empty arena.
    pub const fn new() -> Self {
        Self {
            slots: Vec::new(),
            free: Vec::new(),
            len: 0,
        }
    }

    /// Creates an empty arena with room for at least `capacity` values.
    pub fn with_capacity(capacity: usize) -> Self {
        Self {
            slots: Vec::with_capacity(capacity),
            free: Vec::new(),
            len: 0,
        }
    }

    /// Inserts a value and returns its handle.
    ///
    /// # Panics
    ///
    /// Panics only when the arena reaches its `u32::MAX` slot limit. Callers
    /// must use resource limits that make this unreachable.
    pub fn insert(&mut self, value: T) -> ArenaId {
        if let Some(index) = self.free.pop() {
            let slot = &mut self.slots[index as usize];
            debug_assert!(slot.value.is_none());
            slot.value = Some(value);
            self.len += 1;
            return ArenaId {
                index,
                generation: slot.generation,
            };
        }

        let index =
            u32::try_from(self.slots.len()).expect("arena identifier space (u32) exhausted");
        self.slots.push(Slot {
            generation: 1,
            value: Some(value),
        });
        self.len += 1;
        ArenaId {
            index,
            generation: 1,
        }
    }

    /// Returns a shared reference when `id` is still live.
    pub fn get(&self, id: ArenaId) -> Option<&T> {
        let slot = self.slots.get(usize::try_from(id.index).ok()?)?;
        if slot.generation == id.generation {
            slot.value.as_ref()
        } else {
            None
        }
    }

    /// Returns a mutable reference when `id` is still live.
    pub fn get_mut(&mut self, id: ArenaId) -> Option<&mut T> {
        let slot = self.slots.get_mut(usize::try_from(id.index).ok()?)?;
        if slot.generation == id.generation {
            slot.value.as_mut()
        } else {
            None
        }
    }

    /// Removes a live value and invalidates its handle.
    ///
    /// Returns `None` for an unknown, stale or already removed handle.
    pub fn remove(&mut self, id: ArenaId) -> Option<T> {
        let slot = self.slots.get_mut(usize::try_from(id.index).ok()?)?;
        if slot.generation != id.generation {
            return None;
        }
        let value = slot.value.take()?;
        self.len -= 1;
        match slot.generation.checked_add(1) {
            Some(generation) => {
                slot.generation = generation;
                self.free.push(id.index);
            }
            None => {
                // Retire the slot instead of wrapping the generation.
            }
        }
        Some(value)
    }

    /// Returns the number of live values.
    pub fn len(&self) -> usize {
        self.len
    }

    /// Returns `true` when no values are live.
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    /// Iterates over live values and their handles in slot order.
    pub fn iter(&self) -> impl Iterator<Item = (ArenaId, &T)> + '_ {
        self.slots.iter().enumerate().filter_map(|(index, slot)| {
            let value = slot.value.as_ref()?;
            Some((
                ArenaId {
                    index: u32::try_from(index).ok()?,
                    generation: slot.generation,
                },
                value,
            ))
        })
    }
}

impl<T> Default for Arena<T> {
    fn default() -> Self {
        Self::new()
    }
}
