//! Fragment content, names and the input cursors.

use super::Parser;
use super::names::{is_name_char, is_name_start};

impl Parser<'_, '_, '_> {
    /// Reads a run of content, as the children of a fragment root.
    ///
    /// A fragment has no prolog and no end tag of its own, so the loop stops at
    /// the end of the input and a stray end tag is not well formed.
    pub(super) fn fragment(&mut self) -> Option<()> {
        loop {
            if self.at_end() {
                return Some(());
            }
            if self.starts_with("<!--") {
                let node = self.comment()?;
                self.append(self.root, node)?;
            } else if self.starts_with("<![CDATA[") {
                let node = self.cdata()?;
                self.append(self.root, node)?;
            } else if self.starts_with("<?") {
                let node = self.processing_instruction()?;
                self.append(self.root, node)?;
            } else if self.starts_with("</") {
                return None;
            } else if self.starts_with("<") {
                self.element_into(self.root, 0)?;
            } else {
                let text = self.text()?;
                let node = self.document.create_text(&text);
                self.append(self.root, node)?;
            }
        }
    }

    /// Reads an XML `QName`: a `Name` with at most one colon and no empty part.
    ///
    /// Namespaces in XML gives an element or attribute name the `QName`
    /// production, so `:test`, `a:` and `a:b:c` are not well formed.
    pub(super) fn qname(&mut self) -> Option<String> {
        let name = self.name()?;
        let mut parts = name.split(':');
        let prefix = parts.next()?;
        match parts.next() {
            None => Some(name),
            Some(local) => {
                if prefix.is_empty() || local.is_empty() || parts.next().is_some() {
                    return None;
                }
                Some(name)
            }
        }
    }

    /// Reads an XML `Name`: a name start character, then name characters.
    pub(super) fn name(&mut self) -> Option<String> {
        let start = self.position;
        if !self.peek().is_some_and(is_name_start) {
            return None;
        }
        self.bump();
        while self.peek().is_some_and(is_name_char) {
            self.bump();
        }
        Some(self.source[start..self.position].to_owned())
    }

    /// Skips whitespace.
    pub(super) fn skip_whitespace(&mut self) {
        while let Some(character) = self.peek() {
            if !character.is_whitespace() {
                break;
            }
            self.bump();
        }
    }

    /// Returns the next character without reading it.
    pub(super) fn peek(&self) -> Option<char> {
        self.source[self.position..].chars().next()
    }

    /// Reads one character and returns it.
    pub(super) fn bump(&mut self) -> Option<char> {
        let character = self.peek()?;
        self.position += character.len_utf8();
        Some(character)
    }

    /// Returns whether the next characters are `text`.
    pub(super) fn starts_with(&self, text: &str) -> bool {
        self.source[self.position..].starts_with(text)
    }

    /// Reads `text` when it is next.
    pub(super) fn eat(&mut self, text: &str) -> bool {
        if self.starts_with(text) {
            self.position += text.len();
            return true;
        }
        false
    }

    /// Reads `text` and fails when it is not next.
    pub(super) fn expect(&mut self, text: &str) -> Option<()> {
        self.eat(text).then_some(())
    }

    /// Returns whether the input is fully read.
    pub(super) fn at_end(&self) -> bool {
        self.position >= self.source.len()
    }
}
