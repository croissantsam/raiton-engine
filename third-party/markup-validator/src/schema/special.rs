use super::*;

impl Walker<'_> {
    /// Visits the children of a `dl` element.
    pub(super) fn visit_dl(&mut self, element: &Element, id: NodeId) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        let mut has_div = false;
        let mut has_direct = false;
        let mut any_dt = false;
        let mut pending_dt = false;
        let mut dd_before_dt = false;
        let mut has_template = false;
        for child in children {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(text) = child_node.data().as_text() {
                if !text.trim().is_empty() {
                    self.push_error("Text not allowed in element “dl” in this context.".to_owned());
                }
                continue;
            }
            let Some(child_el) = child_node.as_element() else {
                continue;
            };
            let name = child_el.name();
            if matches!(name, "script" | "template") {
                if name == "template" {
                    has_template = true;
                }
                self.visit(child, Some((element, id)), Mode::Normal);
                continue;
            }
            if name == "div" {
                if has_direct {
                    self.push_error(
                        "Element “div” not allowed as child of element “dl” in this context. (Suppressing further errors from this subtree.)"
                            .to_owned(),
                    );
                    continue;
                }
                has_div = true;
                self.visit(child, Some((element, id)), Mode::DlGroup);
                continue;
            }
            if !matches!(name, "dt" | "dd") {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “dl” in this context. (Suppressing further errors from this subtree.)"
                ));
                continue;
            }
            if has_div {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “dl” in this context. (Suppressing further errors from this subtree.)"
                ));
                continue;
            }
            has_direct = true;
            if name == "dt" {
                any_dt = true;
                pending_dt = true;
            } else if pending_dt {
                pending_dt = false;
            } else if !any_dt {
                dd_before_dt = true;
            }
            self.visit(child, Some((element, id)), Mode::Normal);
        }
        if has_div || !has_direct {
            return;
        }
        if !any_dt || dd_before_dt {
            self.push_error("Element “dl” is missing a required child element.".to_owned());
        } else if pending_dt {
            if has_template {
                self.push_error(
                    "Element “dl” is missing one or more of the following child elements: [dd]."
                        .to_owned(),
                );
            } else {
                self.push_error("Element “dl” is missing required child element “dd”.".to_owned());
            }
        }
    }

    /// Visits the children of a `div` group inside a `dl` element.
    pub(super) fn visit_dl_group(&mut self, element: &Element, id: NodeId) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        let mut has_dt = false;
        let mut has_dd = false;
        let mut saw_dd = false;
        for child in children {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(text) = child_node.data().as_text() {
                if !text.trim().is_empty() {
                    self.push_error(
                        "Text not allowed in element “div” in this context.".to_owned(),
                    );
                }
                continue;
            }
            let Some(child_el) = child_node.as_element() else {
                continue;
            };
            let name = child_el.name();
            if matches!(name, "script" | "template") {
                self.visit(child, Some((element, id)), Mode::Normal);
                continue;
            }
            if !matches!(name, "dt" | "dd") {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “div” in this context. (Suppressing further errors from this subtree.)"
                ));
                continue;
            }
            if name == "dt" {
                if saw_dd {
                    self.push_error(
                        "Element “dt” not allowed as child of element “div” in this context. (Suppressing further errors from this subtree.)"
                            .to_owned(),
                    );
                    continue;
                }
                has_dt = true;
            } else {
                saw_dd = true;
                has_dd = true;
            }
            self.visit(child, Some((element, id)), Mode::Normal);
        }
        if !has_dt && !has_dd {
            self.push_error("Element “div” is missing required child element “dd”.".to_owned());
        } else if !has_dt {
            self.push_error("Element “div” is missing required child element “dt”.".to_owned());
        } else if !has_dd {
            self.push_error("Element “div” is missing required child element “dd”.".to_owned());
        }
    }

    /// Visits the children of a `picture` element.
    pub(super) fn visit_picture(&mut self, element: &Element, id: NodeId) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        let mut pre_img = false;
        for &child in &children {
            let Some(child_el) = self.document.node(child).and_then(|node| node.as_element())
            else {
                continue;
            };
            if child_el.name() == "img" {
                pre_img = true;
            } else if child_el.name() == "source" && pre_img {
                self.push_error(
                    "Element “source” not allowed as child of element “picture” in this context. (Suppressing further errors from this subtree.)"
                        .to_owned(),
                );
                return;
            }
        }
        let mut img_count = 0usize;
        let mut seen_img = false;
        for (position, child) in children.iter().enumerate() {
            let child = *child;
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(text) = child_node.data().as_text() {
                if !text.trim().is_empty() {
                    self.push_error(
                        "Text not allowed in element “picture” in this context.".to_owned(),
                    );
                }
                continue;
            }
            let Some(child_el) = child_node.as_element() else {
                continue;
            };
            let name = child_el.name();
            if !matches!(name, "source" | "img" | "script" | "template") {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “picture” in this context. (Suppressing further errors from this subtree.)"
                ));
                continue;
            }
            if name == "source" && seen_img {
                self.push_error(
                    "Element “source” not allowed as child of element “picture” in this context. (Suppressing further errors from this subtree.)"
                        .to_owned(),
                );
                continue;
            }
            if name == "source" && self.source_has_following_candidate(&children[position + 1..]) {
                let media = child_el.attribute("media");
                let has_type = child_el.attribute("type").is_some();
                if media.is_none() && !has_type {
                    self.push_error(
                        "A “source” element that has a following sibling “source” element or “img” element with a “srcset” attribute must have a “media” attribute and/or “type” attribute."
                            .to_owned(),
                    );
                    continue;
                }
                if let Some(media) = media {
                    let trimmed = media.trim();
                    if trimmed.is_empty() {
                        self.push_error(
                            "Value of “media” attribute here must not be empty.".to_owned(),
                        );
                        continue;
                    }
                    if trimmed.eq_ignore_ascii_case("all") {
                        self.push_error(
                            "Value of “media” attribute here must not be “all”.".to_owned(),
                        );
                        continue;
                    }
                }
            }
            if name == "img" {
                seen_img = true;
                img_count += 1;
                if img_count > 1 {
                    self.push_error(
                        "Element “img” not allowed as child of element “picture” in this context. (Suppressing further errors from this subtree.)"
                            .to_owned(),
                    );
                    continue;
                }
            }
            self.visit(child, Some((element, id)), Mode::Normal);
        }
    }

    /// Returns true when a later sibling is a `source` or an `img` with `srcset`.
    pub(super) fn source_has_following_candidate(&self, siblings: &[NodeId]) -> bool {
        for &sibling in siblings {
            let Some(node) = self.document.node(sibling) else {
                continue;
            };
            let Some(element) = node.as_element() else {
                continue;
            };
            if element.name() == "source" {
                return true;
            }
            if element.name() == "img" && element.attribute("srcset").is_some() {
                return true;
            }
        }
        false
    }

    /// Visits the children of a `menu` element.
    pub(super) fn visit_menu(&mut self, element: &Element, id: NodeId) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        for child in children {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(text) = child_node.data().as_text() {
                if !text.trim().is_empty() {
                    self.push_error(
                        "Text not allowed in element “menu” in this context.".to_owned(),
                    );
                }
                continue;
            }
            let Some(child_el) = child_node.as_element() else {
                continue;
            };
            let name = child_el.name();
            if matches!(name, "li" | "script" | "template") {
                self.visit(child, Some((element, id)), Mode::Normal);
            } else {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “menu” in this context. (Suppressing further errors from this subtree.)"
                ));
            }
        }
    }
}
