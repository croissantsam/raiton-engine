//! Text runs, references, comments and processing instructions.

use super::{EXPANSION_LIMIT, Parser, Reference};
use crate::NodeId;

/// Decodes one HTML named reference, with its trailing semicolon implied.
///
/// Returns `None` when the name is not an HTML reference.
fn decode_html_entity(name: &str) -> Option<String> {
    if name.is_empty() {
        return None;
    }
    let literal = format!("&{name};");
    let options = html5lib_parser::TokenizerOptions::default();
    let tokens = html5lib_parser::tokenize(&literal, &options);
    if tokens.len() != 1 {
        return None;
    }
    match &tokens[0] {
        html5lib_parser::Token::Character(decoded) if decoded != &literal => Some(decoded.clone()),
        _ => None,
    }
}

impl Parser<'_, '_, '_> {
    /// Reads a text run and decodes its references.
    ///
    /// XML replaces `\r\n` and `\r` with one `\n`, and the sequence `]]>` may
    /// not appear in character data.
    pub(super) fn text(&mut self) -> Option<String> {
        let mut text = String::new();
        loop {
            if self.starts_with("]]>") {
                return None;
            }
            match self.peek()? {
                '<' => return Some(text),
                '&' => {
                    self.bump();
                    match self.reference()? {
                        Reference::Character(character) => text.push(character),
                        // The replacement text goes back into the input, so the
                        // markup it may hold is read as markup.
                        Reference::Entity(value) => self.expand(&value)?,
                        Reference::Decoded(value) => text.push_str(&value),
                    }
                }
                '\r' => {
                    self.line_end()?;
                    text.push('\n');
                }
                character => {
                    self.bump();
                    text.push(character);
                }
            }
        }
    }

    /// Reads one entity or character reference after its `&`.
    ///
    /// The five predefined entities, a numeric reference and a general entity
    /// of the internal subset are read. A name that none of them declares is a
    /// parse error.
    pub(super) fn reference(&mut self) -> Option<Reference> {
        let end = self.source[self.position..].find(';')? + self.position;
        let name = self.source[self.position..end].to_owned();
        self.position = end + 1;
        let character = match name.as_str() {
            "lt" => Some('<'),
            "gt" => Some('>'),
            "amp" => Some('&'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => None,
        };
        if let Some(character) = character {
            return Some(Reference::Character(character));
        }
        if let Some(digits) = name.strip_prefix('#') {
            let code = match digits.strip_prefix('x') {
                Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                None => digits.parse().ok()?,
            };
            let character = char::from_u32(code).filter(|character| *character != '\0')?;
            return Some(Reference::Character(character));
        }
        if let Some((_, value)) = self.entities.iter().find(|(declared, _)| *declared == name) {
            return Some(Reference::Entity(value.clone()));
        }
        if self.html_entities {
            return decode_html_entity(&name).map(Reference::Decoded);
        }
        None
    }

    /// Puts `value` back into the input at the read position.
    ///
    /// The parse reads the replacement text next, so markup it holds becomes
    /// part of the tree and a nested reference is resolved in turn.
    pub(super) fn expand(&mut self, value: &str) -> Option<()> {
        self.expanded += 1;
        if self.expanded > EXPANSION_LIMIT {
            return None;
        }
        self.source
            .to_mut()
            .replace_range(self.position..self.position, value);
        Some(())
    }

    /// Reads a comment.
    pub(super) fn comment(&mut self) -> Option<NodeId> {
        self.expect("<!--")?;
        let end = self.source[self.position..].find("-->")? + self.position;
        let text = &self.source[self.position..end];
        if text.contains("--") || text.ends_with('-') {
            return None;
        }
        self.position = end + 3;
        Some(self.document.create_comment(text))
    }

    /// Reads a CDATA section as its own node.
    ///
    /// The section keeps the node type the DOM gives it, so a script reads
    /// `nodeType` 4 and the name `#cdata-section`, and its characters need no
    /// escape.
    pub(super) fn cdata(&mut self) -> Option<NodeId> {
        self.expect("<![CDATA[")?;
        let end = self.source[self.position..].find("]]>")? + self.position;
        let text = &self.source[self.position..end];
        self.position = end + 3;
        // A CDATA section keeps its markup characters but still follows the
        // line-end rule of XML: `\r\n` and `\r` become one `\n`.
        let text = if text.contains('\r') {
            text.replace("\r\n", "\n").replace('\r', "\n")
        } else {
            text.to_owned()
        };
        Some(self.document.create_cdata(&text))
    }

    /// Reads a processing instruction.
    pub(super) fn processing_instruction(&mut self) -> Option<NodeId> {
        self.expect("<?")?;
        let target = self.name()?;
        self.skip_whitespace();
        let end = self.source[self.position..].find("?>")? + self.position;
        // The data runs up to `?>`, and a lone `>` is part of it: only the pair
        // ends the instruction.
        let data = &self.source[self.position..end];
        self.position = end + 2;
        Some(self.document.create_processing_instruction(&target, data))
    }
}
