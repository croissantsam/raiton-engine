use super::syntax::*;
use super::*;

impl Parser<'_> {
    /// Runs the parser until the end of the input or the first error.
    pub(super) fn parse(&mut self) {
        let bytes = self.source.as_bytes();
        while self.position < bytes.len() && self.error.is_none() {
            if bytes[self.position] != b'<' {
                self.parse_text();
            } else if self.source[self.position..].starts_with("<!--") {
                self.skip("-->", "Unclosed XML comment.");
            } else if self.source[self.position..].starts_with("<![CDATA[") {
                self.parse_cdata();
            } else if self.source[self.position..].starts_with("<?") {
                self.skip("?>", "Unclosed processing instruction.");
            } else if self.source[self.position..].starts_with("<!DOCTYPE") {
                match xml_entities::read_doctype(self.source, self.position + 9, &mut self.entities)
                {
                    Ok(position) => self.position = position,
                    Err(message) => self.error = Some(message),
                }
            } else if self.source[self.position..].starts_with("<!") {
                self.skip(">", "Unclosed declaration.");
            } else if self.source[self.position..].starts_with("</") {
                self.parse_end_tag();
            } else {
                self.parse_start_tag();
            }
        }
        if self.error.is_none() && !self.stack.is_empty() {
            self.error = Some("Unclosed element at the end of the document.".to_owned());
        }
        if self.error.is_none() && !self.saw_root {
            self.error = Some("The document has no root element.".to_owned());
        }
    }

    /// Advances past the next `marker`, or records the unclosed section.
    pub(super) fn skip(&mut self, marker: &str, message: &str) {
        let Some(offset) = self.source[self.position..].find(marker) else {
            self.error = Some(message.to_owned());
            return;
        };
        self.position += offset + marker.len();
    }

    /// Reads text up to the next tag.
    pub(super) fn parse_text(&mut self) {
        let start = self.position;
        let end = self.source[start..]
            .find('<')
            .map_or(self.source.len(), |offset| start + offset);
        let text = match xml_entities::decode(&self.source[start..end], &self.entities) {
            Ok(text) => text,
            Err(message) => {
                self.error = Some(in_context(message, "text"));
                return;
            }
        };
        self.position = end;
        self.append_text(&text);
    }

    /// Reads a CDATA section into a text node.
    pub(super) fn parse_cdata(&mut self) {
        let start = self.position + 9;
        let Some(offset) = self.source[start..].find("]]>") else {
            self.error = Some("Unclosed CDATA section.".to_owned());
            return;
        };
        let text = self.source[start..start + offset].to_owned();
        self.position = start + offset + 3;
        self.append_text(&text);
    }

    /// Appends text to the current element, if there is one.
    pub(super) fn append_text(&mut self, text: &str) {
        if text.is_empty() {
            return;
        }
        let Some(parent) = self.stack.last().map(|open| open.node) else {
            return;
        };
        if self.document.append_text(parent, text).is_err() {
            self.error = Some("Cannot append XML text.".to_owned());
        }
    }

    /// Reads an end tag and closes the matching element.
    pub(super) fn parse_end_tag(&mut self) {
        let start = self.position + 2;
        let end = name_end(self.source, start);
        if end == start {
            self.error = Some("Invalid end tag.".to_owned());
            return;
        }
        let name = &self.source[start..end];
        let Some(offset) = self.source[end..].find('>') else {
            self.error = Some("Unclosed end tag.".to_owned());
            return;
        };
        self.position = end + offset + 1;
        match self.stack.pop() {
            Some(open) if open.name == name => {
                self.bindings.truncate(open.bindings_start);
            }
            Some(open) => {
                self.error = Some(format!("End tag “{name}” does not match “{}”.", open.name));
            }
            None => self.error = Some(format!("Unexpected end tag “{name}”.")),
        }
    }

    /// Reads a start tag, its attributes, and opens the element.
    pub(super) fn parse_start_tag(&mut self) {
        if let Err(message) = self.read_start_tag() {
            self.error = Some(message);
        }
    }

    /// Builds one element and its attributes from a start tag.
    pub(super) fn read_start_tag(&mut self) -> Result<(), String> {
        let source = self.source;
        let start = self.position + 1;
        let end = name_end(source, start);
        if end == start {
            return Err("Invalid start tag.".to_owned());
        }
        let raw_name = &source[start..end];
        let parsed = parse_attributes(source, end, raw_name, &self.entities)?;
        if self.stack.is_empty() && self.saw_root {
            return Err("The document has multiple root elements.".to_owned());
        }
        let (prefix, local) = split_qname(raw_name)?;
        let bindings_start = self.bindings.len();
        self.push_bindings(&parsed.attributes)?;
        let namespace = self.element_namespace(prefix)?;
        self.position = parsed.position;
        self.saw_root |= self.stack.is_empty();
        let element = self.document.create_element_ns(&namespace, prefix, local);
        for (name, value) in &parsed.attributes {
            let resolved = self.attribute_name(name)?;
            if self
                .document
                .set_attribute_ns(
                    element,
                    &resolved.namespace,
                    resolved.prefix.as_deref(),
                    &resolved.local,
                    value,
                )
                .is_err()
            {
                return Err("Cannot set XML attribute.".to_owned());
            }
        }
        let parent = self
            .stack
            .last()
            .map_or_else(|| self.document.root(), |open| open.node);
        if self.document.append_child(parent, element).is_err() {
            return Err("Cannot attach XML element.".to_owned());
        }
        if parsed.self_closing {
            self.bindings.truncate(bindings_start);
        } else {
            self.stack.push(OpenElement {
                node: element,
                name: raw_name.to_owned(),
                bindings_start,
            });
        }
        Ok(())
    }

    /// Pushes the `xmlns` bindings of one start tag on the scope.
    pub(super) fn push_bindings(&mut self, attributes: &[(String, String)]) -> Result<(), String> {
        for (name, value) in attributes {
            if name == "xmlns" {
                if value == XML_NAMESPACE || value == XMLNS_NAMESPACE {
                    return Err(format!("Bad namespace URI “{value}”."));
                }
                self.bindings.push((String::new(), value.clone()));
            } else if let Some(prefix) = name.strip_prefix("xmlns:") {
                self.push_binding(name, prefix, value)?;
            }
        }
        Ok(())
    }

    /// Checks and pushes one `xmlns:prefix` binding.
    pub(super) fn push_binding(
        &mut self,
        name: &str,
        prefix: &str,
        value: &str,
    ) -> Result<(), String> {
        if prefix.is_empty() || prefix.contains(':') {
            return Err(format!("Invalid namespace declaration “{name}”."));
        }
        if prefix == "xmlns" {
            return Err("The prefix “xmlns” cannot be declared.".to_owned());
        }
        if prefix == "xml" && value != XML_NAMESPACE {
            return Err("The prefix “xml” must be bound to its own namespace.".to_owned());
        }
        if prefix != "xml" && (value == XML_NAMESPACE || value == XMLNS_NAMESPACE) {
            return Err(format!(
                "The prefix “{prefix}” cannot use the reserved namespace “{value}”."
            ));
        }
        if value.is_empty() {
            return Err(format!(
                "The namespace prefix “{prefix}” cannot be unbound."
            ));
        }
        self.bindings.push((prefix.to_owned(), value.to_owned()));
        Ok(())
    }

    /// Returns the namespace URI of an element name.
    pub(super) fn element_namespace(&self, prefix: Option<&str>) -> Result<String, String> {
        match prefix {
            Some(prefix) => self.lookup_prefix(prefix),
            None => Ok(self
                .bindings
                .iter()
                .rev()
                .find(|(name, _)| name.is_empty())
                .map_or("", |(_, uri)| uri.as_str())
                .to_owned()),
        }
    }

    /// Returns the resolved name of one attribute.
    pub(super) fn attribute_name(&self, name: &str) -> Result<AttributeName, String> {
        if name == "xmlns" {
            return Ok(AttributeName {
                namespace: XMLNS_NAMESPACE.to_owned(),
                prefix: None,
                local: "xmlns".to_owned(),
            });
        }
        if let Some(prefix) = name.strip_prefix("xmlns:") {
            if prefix.is_empty() || prefix.contains(':') {
                return Err(format!("Invalid qualified name “{name}”."));
            }
            return Ok(AttributeName {
                namespace: XMLNS_NAMESPACE.to_owned(),
                prefix: Some("xmlns".to_owned()),
                local: prefix.to_owned(),
            });
        }
        let (prefix, local) = split_qname(name)?;
        let namespace = match prefix {
            Some(prefix) => self.lookup_prefix(prefix)?,
            None => String::new(),
        };
        Ok(AttributeName {
            namespace,
            prefix: prefix.map(str::to_owned),
            local: local.to_owned(),
        })
    }

    /// Returns the namespace bound to `prefix` in the current scope.
    pub(super) fn lookup_prefix(&self, prefix: &str) -> Result<String, String> {
        if prefix == "xml" {
            return Ok(XML_NAMESPACE.to_owned());
        }
        if prefix == "xmlns" {
            return Err("The prefix “xmlns” is reserved.".to_owned());
        }
        self.bindings
            .iter()
            .rev()
            .find(|(name, _)| name == prefix)
            .filter(|(_, uri)| !uri.is_empty())
            .map(|(_, uri)| uri.clone())
            .ok_or_else(|| format!("Undeclared namespace prefix “{prefix}”."))
    }
}
