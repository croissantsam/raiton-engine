//! Counter state and the parsing of counter property values.

/// One counter instance and the sibling scope that created it.
pub(super) struct CounterEntry {
    pub(super) name: String,
    pub(super) value: i32,
    pub(super) scope: usize,
    pub(super) reversed: bool,
}

/// One entry of a `counter-reset` declaration.
pub(super) struct ResetSpec {
    pub(super) name: String,
    pub(super) start: Option<i32>,
    pub(super) reversed: bool,
}

/// A stack of CSS counter scopes, outer scope first.
#[derive(Default)]
pub(super) struct Counters {
    entries: Vec<CounterEntry>,
    next_scope: usize,
    /// Quote nesting depth shared by the generated content of the document.
    pub(super) quote_depth: usize,
}

impl Counters {
    /// Starts a new scope for one children list and returns its id.
    pub(super) fn new_scope(&mut self) -> usize {
        self.next_scope += 1;
        self.next_scope
    }

    /// Removes the entries that belong to scopes deeper than `base`.
    pub(super) fn truncate(&mut self, base: usize) {
        self.entries.truncate(base);
    }

    /// Returns the number of active counter entries.
    pub(super) fn len(&self) -> usize {
        self.entries.len()
    }

    /// Instantiates or replaces one counter in `scope`.
    pub(super) fn reset_entry(&mut self, name: &str, value: i32, reversed: bool, scope: usize) {
        if let Some(position) = self
            .entries
            .iter()
            .rposition(|entry| entry.name == name && entry.scope == scope)
        {
            self.entries.remove(position);
        }
        self.entries.push(CounterEntry {
            name: name.to_owned(),
            value,
            scope,
            reversed,
        });
    }

    /// Applies a `counter-increment` value at the sibling scope `scope`.
    pub(super) fn increment(&mut self, value: &str, scope: usize) {
        for (name, amount) in pairs(value, 1) {
            self.increment_named(&name, amount, scope);
        }
    }

    /// Adds `amount` to the innermost counter, or creates it at `scope`.
    pub(super) fn increment_named(&mut self, name: &str, amount: i32, scope: usize) {
        if let Some(entry) = self
            .entries
            .iter_mut()
            .rev()
            .find(|entry| entry.name == name)
        {
            entry.value = entry.value.saturating_add(amount);
        } else {
            self.entries.push(CounterEntry {
                name: name.to_owned(),
                value: amount,
                scope,
                reversed: false,
            });
        }
    }

    /// Applies a `counter-set` value at the sibling scope `scope`.
    pub(super) fn set(&mut self, value: &str, scope: usize) {
        for (name, amount) in pairs(value, 0) {
            self.set_named(&name, amount, scope);
        }
    }

    /// Sets the innermost counter, or creates it at `scope` with `amount`.
    pub(super) fn set_named(&mut self, name: &str, amount: i32, scope: usize) {
        if let Some(entry) = self
            .entries
            .iter_mut()
            .rev()
            .find(|entry| entry.name == name)
        {
            entry.value = amount;
        } else {
            self.entries.push(CounterEntry {
                name: name.to_owned(),
                value: amount,
                scope,
                reversed: false,
            });
        }
    }

    /// Returns the innermost value of one counter, or zero when absent.
    pub(super) fn value(&self, name: &str) -> i32 {
        self.entries
            .iter()
            .rev()
            .find(|entry| entry.name == name)
            .map_or(0, |entry| entry.value)
    }

    /// Returns every value of one counter, from the outermost inward.
    pub(super) fn all(&self, name: &str) -> Vec<i32> {
        self.entries
            .iter()
            .filter(|entry| entry.name == name)
            .map(|entry| entry.value)
            .collect()
    }

    /// Reports whether a counter of that name exists in a wider scope.
    pub(super) fn has_outer(&self, name: &str, scope: usize) -> bool {
        self.entries
            .iter()
            .any(|entry| entry.name == name && entry.scope != scope)
    }

    /// Removes the entry of one counter created in exactly `scope`.
    pub(super) fn remove_scoped(&mut self, name: &str, scope: usize) {
        if let Some(position) = self
            .entries
            .iter()
            .rposition(|entry| entry.name == name && entry.scope == scope)
        {
            self.entries.remove(position);
        }
    }

    /// Reports whether the innermost counter of that name is reversed.
    pub(super) fn is_reversed(&self, name: &str) -> bool {
        self.entries
            .iter()
            .rev()
            .find(|entry| entry.name == name)
            .is_some_and(|entry| entry.reversed)
    }
}

/// Splits a counter declaration into name and amount pairs.
pub(super) fn pairs(value: &str, default: i32) -> Vec<(String, i32)> {
    let mut out = Vec::new();
    let mut words = value.split_ascii_whitespace().peekable();
    while let Some(name) = words.next() {
        if name.eq_ignore_ascii_case("none") {
            continue;
        }
        let amount = words
            .peek()
            .and_then(|word| word.parse::<i32>().ok())
            .inspect(|_| {
                words.next();
            })
            .unwrap_or(default);
        out.push((name.to_owned(), amount));
    }
    out
}

/// Reports whether a declaration names one counter.
pub(super) fn mentions(value: &str, name: &str) -> bool {
    pairs(value, 0).iter().any(|(entry, _)| entry == name)
}

/// Returns the last integer that a declaration gives for one counter.
pub(super) fn last_amount(value: &str, name: &str, default: i32) -> Option<i32> {
    pairs(value, default)
        .into_iter()
        .rev()
        .find(|(entry, _)| entry == name)
        .map(|(_, amount)| amount)
}

/// Returns the sum of the amounts that a declaration gives for one counter.
pub(super) fn sum_amounts(value: &str, name: &str) -> Option<i32> {
    let mut found = None;
    for (entry, amount) in pairs(value, 1) {
        if entry == name {
            found = Some(found.unwrap_or(0_i32).saturating_add(amount));
        }
    }
    found
}

/// Reads a `counter-reset` value, including the `reversed()` form.
pub(super) fn reset_specs(value: &str) -> Vec<ResetSpec> {
    let mut out = Vec::new();
    let bytes = value.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        if index >= bytes.len() {
            break;
        }
        let rest = &value[index..];
        if rest.len() >= 9 && rest[..9].eq_ignore_ascii_case("reversed(") {
            let Some(close) = rest.find(')') else {
                break;
            };
            let name = rest[9..close].trim();
            if name.is_empty() {
                break;
            }
            index += close + 1;
            let start = take_integer(value, &mut index);
            out.push(ResetSpec {
                name: name.to_owned(),
                start,
                reversed: true,
            });
            continue;
        }
        let end = bytes[index..]
            .iter()
            .position(|byte| byte.is_ascii_whitespace())
            .map_or(bytes.len(), |offset| index + offset);
        let name = &value[index..end];
        index = end;
        if name.eq_ignore_ascii_case("none") {
            continue;
        }
        let start = take_integer(value, &mut index);
        out.push(ResetSpec {
            name: name.to_owned(),
            start,
            reversed: false,
        });
    }
    out
}

/// Reads one optional integer token and moves `index` past it.
fn take_integer(value: &str, index: &mut usize) -> Option<i32> {
    let bytes = value.as_bytes();
    let mut at = *index;
    while at < bytes.len() && bytes[at].is_ascii_whitespace() {
        at += 1;
    }
    let start = at;
    if at < bytes.len() && (bytes[at] == b'+' || bytes[at] == b'-') {
        at += 1;
    }
    let digits = at;
    while at < bytes.len() && bytes[at].is_ascii_digit() {
        at += 1;
    }
    if at == digits {
        return None;
    }
    if at < bytes.len() && !bytes[at].is_ascii_whitespace() {
        return None;
    }
    let text = &value[start..at];
    let parsed = text
        .parse::<i64>()
        .ok()
        .map(|number| number.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32);
    if parsed.is_some() {
        *index = at;
    }
    parsed
}
