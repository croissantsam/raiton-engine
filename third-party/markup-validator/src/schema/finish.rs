use super::content::*;
use super::tables::*;
use super::*;

impl Walker<'_> {
    /// Checks the children that one element requires.
    pub(super) fn finish_element(&mut self, element: &Element, id: NodeId) {
        let tag = element.name();
        if tag == "picture" && !has_child(self.document, id, "img") {
            self.push_error(
                "Element “picture” is missing required child element “img”.".to_owned(),
            );
        }
        if tag == "option"
            && element.attribute("label").is_none()
            && self
                .document
                .text_content(id)
                .is_none_or(|text| text.trim().is_empty())
        {
            self.push_error(
                "Element “option” without attribute “label” must not be empty.".to_owned(),
            );
        }
        if tag == "table" && table_cells_overlap(self.document, id) {
            self.push_error("Table cell is overlapped by later table cell.".to_owned());
        }
        if self.xhtml && tag == "table" {
            for message in xhtml_table_messages(self.document, id) {
                self.push_error(message);
            }
        }
        if tag == "head" && !has_child(self.document, id, "title") {
            self.push_error("Element “head” is missing required child element “title”.".to_owned());
        }
        if tag == "title"
            && self
                .document
                .text_content(id)
                .is_none_or(|text| text.trim().is_empty())
        {
            self.push_error("Element “title” must not be empty.".to_owned());
        }
        if tag == "label" {
            let descendants = self.descendant_elements(id);
            let labelable = descendants
                .iter()
                .filter(|(name, _)| {
                    matches!(
                        name.as_str(),
                        "button"
                            | "input"
                            | "meter"
                            | "output"
                            | "progress"
                            | "select"
                            | "textarea"
                    )
                })
                .count();
            if labelable > 1 {
                self.push_error(
                    "The “label” element may contain at most one “button”, “input”, “meter”, “output”, “progress”, “select”, or “textarea” descendant."
                        .to_owned(),
                );
            }
            if let Some(target) = element.attribute("for") {
                for (name, id) in &descendants {
                    if name == "input" && id.as_deref() != Some(target) {
                        self.push_error(
                            "Any “input” descendant of a “label” element with a “for” attribute must have an ID value that matches that “for” attribute."
                                .to_owned(),
                        );
                        break;
                    }
                }
            }
        }
        if tag == "ruby" {
            let has_rt = has_child(self.document, id, "rt");
            let has_rtc = has_child(self.document, id, "rtc");
            let has_rp = has_child(self.document, id, "rp");
            let empty_rt = self.document.node(id).is_some_and(|node| {
                node.children().iter().any(|&child| {
                    self.document
                        .node(child)
                        .and_then(|node| node.as_element())
                        .is_some_and(|e| e.name() == "rt")
                        && self
                            .document
                            .node(child)
                            .is_some_and(|rt| rt.children().is_empty())
                })
            });
            if !(has_rt || has_rtc) || (has_rp && empty_rt) {
                if has_rp {
                    self.push_error(
                        "Element “ruby” is missing one or more of the following child elements: [rt, rtc]."
                            .to_owned(),
                    );
                } else {
                    self.push_error(
                        "Element “ruby” is missing one or more of the following child elements: [rp, rt, rtc]."
                            .to_owned(),
                    );
                }
            }
        }
    }

    /// Collects the names and IDs of the descendant elements of one node.
    pub(super) fn descendant_elements(&self, id: NodeId) -> Vec<(String, Option<String>)> {
        let mut result = Vec::new();
        let Some(node) = self.document.node(id) else {
            return result;
        };
        let mut stack: Vec<NodeId> = node.children().to_vec();
        while let Some(child) = stack.pop() {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(element) = child_node.as_element() {
                result.push((
                    element.name().to_owned(),
                    element.attribute("id").map(str::to_owned),
                ));
            }
            stack.extend(child_node.children().iter().copied());
        }
        result
    }

    /// Pushes one error diagnostic.
    pub(super) fn push_error(&mut self, message: String) {
        self.report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_SCHEMA,
            message,
        });
    }

    /// Pushes one warning diagnostic.
    pub(super) fn push_warning(&mut self, message: String) {
        self.report.diagnostics.push(Diagnostic {
            severity: Severity::Warning,
            rule: RULE_SCHEMA,
            message,
        });
    }
}
