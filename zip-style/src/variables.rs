//! CSS custom properties and `var()` substitution.
//!
//! Custom properties are collected from the declarations that apply to one
//! element, inherited from its parent, and their values are resolved before the
//! regular declarations of the element are expanded. A cycle makes every
//! custom property in the cycle guaranteed-invalid. A reference to a missing
//! or invalid property uses the fallback when one is written, and otherwise
//! makes the declaration invalid at computed-value time.

use crate::cascade::RawDeclaration;
use std::borrow::Cow;
use std::collections::HashSet;
use zip_css::{Token, TokenKind, decode_escapes, tokenize};

/// The resolved custom properties of one element, by name.
pub(crate) type CustomMap<'a> = Vec<(String, Cow<'a, str>)>;

/// Returns the decoded name when `raw` names a custom property.
pub(crate) fn custom_name(raw: &str) -> Option<String> {
    let decoded = decode_escapes(raw);
    (decoded.starts_with("--") && decoded.len() > 2).then_some(decoded)
}

/// Reports whether `raw` names a custom property.
pub(crate) fn is_custom(raw: &str) -> bool {
    custom_name(raw).is_some()
}

/// Returns the value of a custom property from a resolved map.
pub(crate) fn lookup<'m, 'a>(map: &'m CustomMap<'a>, name: &str) -> Option<&'m Cow<'a, str>> {
    map.iter()
        .find(|(key, _)| key == name)
        .map(|(_, value)| value)
}

/// Resolves the custom properties declared on one element.
///
/// Returns `None` when the element has no custom property declaration, so the
/// caller can keep sharing its parent's map. The declarations are already in
/// source order; they are sorted here by cascade weight.
pub(crate) fn apply<'a>(
    declarations: &mut [RawDeclaration<'a>],
    parent: &CustomMap<'a>,
) -> Option<CustomMap<'a>> {
    let mut sorted: Vec<&RawDeclaration<'a>> = declarations
        .iter()
        .filter(|declaration| is_custom(declaration.name))
        .collect();
    if sorted.is_empty() {
        return None;
    }
    sorted.sort_by_key(|declaration| {
        (
            declaration.important,
            declaration.weight.inline,
            declaration.weight.specificity,
            declaration.weight.sheet,
            declaration.weight.order,
            declaration.index,
        )
    });

    let mut entries: Vec<(String, Entry<'a>)> = Vec::new();
    for declaration in sorted {
        let Some(name) = custom_name(declaration.name) else {
            continue;
        };
        let value = declaration.value;
        let trimmed = value.trim();
        let entry = if trimmed.eq_ignore_ascii_case("initial") {
            Entry::Invalid
        } else if trimmed.eq_ignore_ascii_case("inherit")
            || trimmed.eq_ignore_ascii_case("unset")
            || trimmed.eq_ignore_ascii_case("revert")
        {
            Entry::Value(lookup(parent, &name).cloned())
        } else {
            Entry::Raw(value)
        };
        if let Some((_, slot)) = entries.iter_mut().find(|(key, _)| *key == name) {
            *slot = entry;
        } else {
            entries.push((name, entry));
        }
    }

    let mut references: Vec<Vec<String>> = Vec::with_capacity(entries.len());
    for (_, entry) in &entries {
        let refs = match entry {
            Entry::Raw(value) => referenced_names(value),
            Entry::Invalid | Entry::Value(_) => Vec::new(),
        };
        references.push(refs);
    }
    let mut cyclic = vec![false; entries.len()];
    for (index, (_, entry)) in entries.iter().enumerate() {
        if matches!(entry, Entry::Raw(_)) && reaches_self(index, &entries, &references) {
            cyclic[index] = true;
        }
    }

    let mut resolved: Vec<Option<Option<Cow<'a, str>>>> = vec![None; entries.len()];
    let mut resolver = Resolver {
        entries: &entries,
        cyclic: &cyclic,
        resolved: &mut resolved,
        parent,
        visiting: Vec::new(),
    };
    for (index, (_, entry)) in entries.iter().enumerate() {
        if matches!(entry, Entry::Raw(_)) {
            let _ = resolver.resolve_entry(index);
        }
    }

    let mut map = parent.clone();
    for (index, (name, entry)) in entries.iter().enumerate() {
        let value = match entry {
            Entry::Invalid => None,
            Entry::Value(value) => value.clone(),
            Entry::Raw(_) => {
                let value = resolved[index].clone().flatten();
                match value {
                    Some(value) if value.trim().eq_ignore_ascii_case("initial") => None,
                    Some(value)
                        if ["inherit", "unset", "revert"]
                            .iter()
                            .any(|keyword| value.trim().eq_ignore_ascii_case(keyword)) =>
                    {
                        lookup(parent, name).cloned()
                    }
                    other => other,
                }
            }
        };
        match value {
            Some(value) => set(&mut map, name, value),
            None => map.retain(|(key, _)| key != name),
        }
    }
    Some(map)
}

/// Resolves `var()` references in one regular declaration value.
///
/// Returns `None` when a reference is invalid and has no fallback, which marks
/// the declaration invalid at computed-value time. A value without `var()`
/// comes back borrowed, unchanged.
pub(crate) fn resolve_value<'a>(value: &'a str, map: &CustomMap<'a>) -> Option<Cow<'a, str>> {
    let mut lookup = |name: &str| lookup(map, name).cloned();
    substitute(value, &mut lookup)
}

/// One custom property declared on the current element.
enum Entry<'a> {
    /// A raw declaration value, resolved below.
    Raw(&'a str),
    /// The guaranteed-invalid value.
    Invalid,
    /// A value inherited from the parent map, possibly absent.
    Value(Option<Cow<'a, str>>),
}

/// Inserts or replaces one custom property in a resolved map.
fn set<'a>(map: &mut CustomMap<'a>, name: &str, value: Cow<'a, str>) {
    if let Some((_, slot)) = map.iter_mut().find(|(key, _)| key == name) {
        *slot = value;
    } else {
        map.push((name.to_owned(), value));
    }
}

/// Resolves the raw custom properties of one element with cycle detection.
struct Resolver<'a, 'b> {
    entries: &'b [(String, Entry<'a>)],
    cyclic: &'b [bool],
    resolved: &'b mut Vec<Option<Option<Cow<'a, str>>>>,
    parent: &'b CustomMap<'a>,
    visiting: Vec<usize>,
}

impl<'a> Resolver<'a, '_> {
    /// Resolves one entry, caching the result.
    fn resolve_entry(&mut self, index: usize) -> Option<Cow<'a, str>> {
        if let Some(value) = &self.resolved[index] {
            return value.clone();
        }
        let value = match &self.entries[index].1 {
            Entry::Invalid => None,
            Entry::Value(value) => value.clone(),
            Entry::Raw(raw) => {
                if self.cyclic[index] || self.visiting.contains(&index) {
                    None
                } else {
                    let raw = *raw;
                    self.visiting.push(index);
                    let mut lookup = |name: &str| self.lookup_name(name);
                    let resolved = substitute(raw, &mut lookup);
                    self.visiting.pop();
                    resolved
                }
            }
        };
        self.resolved[index] = Some(value.clone());
        value
    }

    /// Resolves one name used by a `var()` reference.
    fn lookup_name(&mut self, name: &str) -> Option<Cow<'a, str>> {
        if let Some(index) = self.entries.iter().position(|(key, _)| key == name) {
            return self.resolve_entry(index);
        }
        lookup(self.parent, name).cloned()
    }
}

/// Returns the names of the custom properties a value references.
fn referenced_names(value: &str) -> Vec<String> {
    let tokens = tokenize(value);
    let items = tokens.as_slice();
    let mut names = Vec::new();
    let mut index = 0;
    while index < items.len() {
        if is_var_function(&items[index]) {
            let mut probe = index + 1;
            while probe < items.len() && is_trivia(items[probe].kind) {
                probe += 1;
            }
            if let Some(token) = items.get(probe)
                && token.kind == TokenKind::Ident
            {
                let name = decode_escapes(token.text);
                if name.starts_with("--") && name.len() > 2 {
                    names.push(name);
                }
            }
        }
        index += 1;
    }
    names
}

/// Reports whether one raw custom property reaches itself through references.
fn reaches_self(start: usize, entries: &[(String, Entry<'_>)], references: &[Vec<String>]) -> bool {
    let mut stack: Vec<usize> = Vec::new();
    let mut seen = HashSet::new();
    for name in &references[start] {
        if *name == entries[start].0 {
            return true;
        }
        if let Some(index) = entries.iter().position(|(key, _)| key == name)
            && matches!(entries[index].1, Entry::Raw(_))
        {
            stack.push(index);
        }
    }
    while let Some(index) = stack.pop() {
        if index == start {
            return true;
        }
        if !seen.insert(index) {
            continue;
        }
        for name in &references[index] {
            if *name == entries[start].0 {
                return true;
            }
            if let Some(next) = entries.iter().position(|(key, _)| key == name)
                && matches!(entries[next].1, Entry::Raw(_))
            {
                stack.push(next);
            }
        }
    }
    false
}

/// Replaces every `var()` function in `value` with its resolved value.
///
/// Returns the text borrowed unchanged when the value holds no `var()`.
fn substitute<'a>(
    value: &'a str,
    lookup: &mut impl FnMut(&str) -> Option<Cow<'a, str>>,
) -> Option<Cow<'a, str>> {
    let tokens = tokenize(value);
    let items = tokens.as_slice();
    let mut output = String::new();
    let mut changed = false;
    let mut index = 0;
    while index < items.len() {
        if is_var_function(&items[index]) {
            let mut depth = 1usize;
            let mut close = index + 1;
            while close < items.len() {
                match items[close].kind {
                    TokenKind::Function | TokenKind::LeftParen => depth += 1,
                    TokenKind::RightParen => {
                        depth -= 1;
                        if depth == 0 {
                            break;
                        }
                    }
                    _ => {}
                }
                close += 1;
            }
            let arguments = &items[index + 1..close.min(items.len())];
            let mut probe = 0;
            while probe < arguments.len() && is_trivia(arguments[probe].kind) {
                probe += 1;
            }
            let token = arguments.get(probe)?;
            if token.kind != TokenKind::Ident {
                return None;
            }
            let name = decode_escapes(token.text);
            let valid_name = name.starts_with("--") && name.len() > 2;
            probe += 1;
            while probe < arguments.len() && is_trivia(arguments[probe].kind) {
                probe += 1;
            }
            let fallback = if arguments
                .get(probe)
                .is_some_and(|token| token.kind == TokenKind::Comma)
            {
                let rest = &arguments[probe + 1..];
                rest_span(value, rest)
            } else if probe == arguments.len() {
                None
            } else {
                return None;
            };
            let replacement = if valid_name { lookup(&name) } else { None };
            let text: Cow<'a, str> = match (replacement, fallback) {
                (Some(found), _) => found,
                (None, Some(fallback)) => substitute(fallback, lookup)?,
                (None, None) => return None,
            };
            push_chunk(&mut output, &text);
            changed = true;
            index = close.saturating_add(1);
            continue;
        }
        push_chunk(&mut output, items[index].text);
        index += 1;
    }
    if changed {
        Some(Cow::Owned(output))
    } else {
        Some(Cow::Borrowed(value))
    }
}

/// Returns the source text covered by a token slice.
fn rest_span<'a>(value: &'a str, tokens: &[Token<'a>]) -> Option<&'a str> {
    let first = tokens.first()?;
    let last = tokens.last()?;
    value.get(first.start..last.end())
}

/// Appends a chunk of CSS text, keeping a token boundary when two pieces of
/// text would otherwise merge into one token.
fn push_chunk(output: &mut String, chunk: &str) {
    if !chunk.is_empty()
        && output.chars().last().is_some_and(is_word_character)
        && chunk.chars().next().is_some_and(is_word_character)
    {
        output.push(' ');
    }
    output.push_str(chunk);
}

/// Reports whether a character belongs to a word-like CSS token.
fn is_word_character(character: char) -> bool {
    character.is_alphanumeric() || matches!(character, '_' | '-' | '\\')
}

/// Reports whether a token starts a `var(` function.
fn is_var_function(token: &Token<'_>) -> bool {
    if token.kind != TokenKind::Function {
        return false;
    }
    token
        .text
        .strip_suffix('(')
        .is_some_and(|name| name.eq_ignore_ascii_case("var"))
}

/// Reports whether a token kind carries no syntax.
fn is_trivia(kind: TokenKind) -> bool {
    matches!(kind, TokenKind::Whitespace | TokenKind::Comment)
}
