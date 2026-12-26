//! Doctype and internal subset reading, and the attribute value scanner.

use super::{Parser, Reference};
use crate::{Doctype, NodeId};

impl Parser<'_, '_, '_> {
    /// Reads a doctype with an optional public and system identifier.
    pub(super) fn doctype(&mut self) -> Option<NodeId> {
        self.expect("<!DOCTYPE")?;
        self.skip_whitespace();
        let name = self.name()?;
        self.skip_whitespace();
        let (mut public_id, mut system_id) = (None, None);
        if self.eat("PUBLIC") {
            self.skip_whitespace();
            public_id = Some(self.quoted()?);
            self.skip_whitespace();
            system_id = Some(self.quoted()?);
        } else if self.eat("SYSTEM") {
            self.skip_whitespace();
            system_id = Some(self.quoted()?);
        }
        self.skip_whitespace();
        // The internal subset is skipped whole: it may declare entities and
        // hold `]` or `>` inside a quoted literal, so a scan counts the
        // brackets and steps over each quoted value.
        if self.eat("[") {
            self.internal_subset()?;
        }
        self.skip_whitespace();
        self.expect(">")?;
        let optional = |value: Option<String>| value.map(String::into_boxed_str);
        let doctype = Doctype::with_ids(
            name.into_boxed_str(),
            optional(public_id),
            optional(system_id),
        );
        Some(self.document.create_doctype(doctype))
    }

    /// Reads an internal subset after its `[`, up to the `]` that closes it.
    ///
    /// A general entity declaration joins the entity table of this parse.
    /// Every other declaration, and a parameter or external entity, is skipped.
    pub(super) fn internal_subset(&mut self) -> Option<()> {
        loop {
            self.skip_whitespace();
            if self.eat("]") {
                return Some(());
            }
            if self.at_end() {
                return None;
            }
            if self.starts_with("<!ENTITY") {
                self.entity_declaration()?;
            } else if self.starts_with("<!--") {
                self.skip_comment()?;
            } else if self.eat("%") {
                // A parameter entity reference is not expanded here, so its
                // name and terminator are stepped over.
                self.name()?;
                self.expect(";")?;
            } else if self.starts_with("<!") || self.starts_with("<?") || self.starts_with("<") {
                self.skip_markup_declaration()?;
            } else {
                // A malformed subset still ends at its `]`, so the loop reads
                // one character and tries again.
                self.bump()?;
            }
        }
    }

    /// Skips one comment of the internal subset.
    pub(super) fn skip_comment(&mut self) -> Option<()> {
        self.expect("<!--")?;
        let end = self.source[self.position..].find("-->")? + self.position;
        self.position = end + 3;
        Some(())
    }

    /// Reads one `<!ENTITY name "value">` declaration of the internal subset.
    ///
    /// An entity with an external identifier, and a parameter entity, are
    /// skipped: this parser reads no other resource and expands no parameter.
    pub(super) fn entity_declaration(&mut self) -> Option<()> {
        self.expect("<!ENTITY")?;
        self.skip_whitespace();
        if self.peek() == Some('%') {
            return self.skip_markup_declaration();
        }
        let name = self.name()?;
        self.skip_whitespace();
        if self.starts_with("SYSTEM") || self.starts_with("PUBLIC") {
            return self.skip_markup_declaration();
        }
        let value = self.quoted()?;
        self.skip_whitespace();
        self.expect(">")?;
        if !self.entities.iter().any(|(declared, _)| *declared == name) {
            self.entities.push((name, value));
        }
        Some(())
    }

    /// Skips one markup declaration up to its closing `>`, over its literals.
    pub(super) fn skip_markup_declaration(&mut self) -> Option<()> {
        loop {
            match self.bump()? {
                '"' | '\'' => self.skip_literal_quote()?,
                '>' => return Some(()),
                _ => {}
            }
        }
    }

    /// Skips the literal that starts with the last character read.
    pub(super) fn skip_literal_quote(&mut self) -> Option<()> {
        let quote = self.source[..self.position].chars().next_back()?;
        self.skip_literal(quote)
    }

    /// Skips the rest of a quoted literal, after its opening quote.
    pub(super) fn skip_literal(&mut self, quote: char) -> Option<()> {
        while let Some(character) = self.bump() {
            if character == quote {
                return Some(());
            }
        }
        None
    }

    /// Skips the XML declaration up to its `?>`.
    pub(super) fn skip_declaration(&mut self) -> Option<()> {
        let end = self.source[self.position..].find("?>")? + self.position;
        self.position = end + 2;
        Some(())
    }

    /// Reads a quoted value.
    pub(super) fn quoted(&mut self) -> Option<String> {
        let quote = self.bump()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        let end = self.source[self.position..].find(quote)? + self.position;
        let value = &self.source[self.position..end];
        self.position = end + 1;
        Some(value.to_owned())
    }

    /// Reads an attribute value, which may hold references but not `<`.
    ///
    /// XML normalizes a literal line break and a tab of an attribute value to
    /// one space, so `a="x\ny"` reads back as `x y`.
    pub(super) fn attribute_value(&mut self) -> Option<String> {
        let quote = self.bump()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        let mut value = String::new();
        loop {
            match self.peek()? {
                '<' => return None,
                character if character == quote => {
                    self.bump();
                    return Some(value);
                }
                '&' => {
                    self.bump();
                    match self.reference()? {
                        Reference::Character(character) => value.push(character),
                        // A replacement text inside an attribute value is
                        // literal: its markup is not read as markup here.
                        Reference::Entity(entity) => value.push_str(&entity),
                        Reference::Decoded(decoded) => value.push_str(&decoded),
                    }
                }
                '\r' | '\n' | '\t' => {
                    self.line_end();
                    value.push(' ');
                }
                character => {
                    self.bump();
                    value.push(character);
                }
            }
        }
    }

    /// Reads one line end, as `\r\n`, `\r` or `\n`.
    pub(super) fn line_end(&mut self) -> Option<()> {
        let character = self.bump()?;
        if character == '\r' && self.peek() == Some('\n') {
            self.bump();
        }
        Some(())
    }
}
