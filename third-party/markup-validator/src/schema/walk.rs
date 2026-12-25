use super::content::*;
use super::elements::*;
use super::tables::*;
use super::*;

impl Walker<'_> {
    /// Walks one node.
    pub(super) fn visit(&mut self, id: NodeId, parent: Option<(&Element, NodeId)>, mode: Mode) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let Some(element) = node.as_element() else {
            for &child in node.children() {
                self.visit(child, parent, mode);
            }
            return;
        };
        let tag = element.name();
        let parent_element = parent.map(|(element, _)| element);
        let parent_id = parent.map(|(_, id)| id);
        if is_html(element) {
            self.check_element(element, parent_element, id);
        } else {
            self.check_foreign(element, id);
        }
        self.visit_children(element, parent_id, id, mode);
        if is_html(element) {
            self.finish_element(element, id);
        } else if tag == "font" && !has_child(self.document, id, "missing-glyph") {
            self.push_error(
                "Element “font” is missing required child element “missing-glyph”.".to_owned(),
            );
        }
    }

    /// Checks one HTML element: obsolete, attributes, required and ARIA rules.
    pub(super) fn check_element(
        &mut self,
        element: &Element,
        parent: Option<&Element>,
        id: NodeId,
    ) {
        let tag = element.name();
        if tag == "applet" && element.attribute("code").is_none() {
            self.push_error("Element “applet” is missing required attribute “code”.".to_owned());
        } else if let Some(message) = obsolete_message(tag) {
            self.push_error(message);
        }
        if self.in_dt {
            if let Some(descendant) = forbidden_dt_descendant(tag) {
                self.push_error(format!(
                    "The element “{descendant}” must not appear as a descendant of the “dt” element."
                ));
            }
        }
        let invalid_usemap = element
            .attribute("usemap")
            .is_some_and(|value| !value.trim().starts_with('#'));
        if tag == "img"
            && !invalid_usemap
            && element.attribute("ismap").is_some()
            && !self.in_a_href
        {
            self.push_error(
                "The “img” element with the “ismap” attribute set must have an “a” ancestor with the “href” attribute."
                    .to_owned(),
            );
        }
        if tag == "img"
            && element
                .attribute("usemap")
                .is_some_and(|value| value.trim().starts_with('#'))
            && self.in_a
        {
            self.push_error(
                "The element “img” with the attribute “usemap” must not appear as a descendant of the “a” element."
                    .to_owned(),
            );
        }
        if self.in_address && tag == "address" {
            self.push_error(
                "The element “address” must not appear as a descendant of the “address” element."
                    .to_owned(),
            );
        }
        if self.in_footer && matches!(tag, "footer" | "header") {
            self.push_error(format!(
                "The element “{tag}” must not appear as a descendant of the “footer” element."
            ));
        }
        if self.in_header && matches!(tag, "footer" | "header") {
            self.push_error(format!(
                "The element “{tag}” must not appear as a descendant of the “header” element."
            ));
        }
        if tag == "object"
            && element.attribute("data").is_none()
            && element.attribute("type").is_none()
        {
            self.push_error(
                "Element “object” is missing one or more of the following attributes: [data, type]."
                    .to_owned(),
            );
        }
        self.check_element_attrs(element, parent);
        self.check_required_attributes(element, parent);
        self.check_aria(element);
        if let Some(value) = element.attribute("id") {
            if !self.seen_ids.insert(value.to_owned()) {
                self.push_error(format!("Duplicate ID “{value}”."));
            }
        }
        let _ = id;
    }

    /// Checks one foreign (SVG or MathML) element.
    pub(super) fn check_foreign(&mut self, element: &Element, _id: NodeId) {
        let tag = element.name();
        for attribute in element.attributes() {
            let name = full_name(attribute);
            self.report.checked_attributes += 1;
            if let Some(message) = self.check_xml_attribute(element, &name, attribute.value()) {
                self.push_error(message);
                continue;
            }
            let forbidden = match tag {
                "clipPath" => name == "x",
                "filter" => name == "filterprimitiveunits",
                "g" => name == "marker",
                "rect" => name == "stop-color",
                "image" => name == "srcset" || name == "xml:base" || name == "fill",
                "tspan" => name == "line-height",
                "circle" => name == "foo",
                "svg" => matches!(
                    name.as_str(),
                    "contentscripttype" | "contentstyletype" | "externalresourcesrequired"
                ),
                _ => false,
            };
            if forbidden {
                self.push_error(format!(
                    "Attribute “{name}” not allowed on element “{tag}” at this point."
                ));
            }
        }
        if let Some(value) = element.attribute("id") {
            if !self.seen_ids.insert(value.to_owned()) {
                self.push_error(format!("Duplicate ID “{value}”."));
            }
        }
        if tag == "rect" && element.attribute("height").is_none() {
            self.push_error("Element “rect” is missing required attribute “height”.".to_owned());
        }
        if tag == "feConvolveMatrix" && element.attribute("order").is_none() {
            self.push_error(
                "Element “feConvolveMatrix” is missing required attribute “order”.".to_owned(),
            );
        }
        if tag == "font" && element.attribute("horiz-adv-x").is_none() {
            self.push_error(
                "Element “font” is missing required attribute “horiz-adv-x”.".to_owned(),
            );
        }
    }

    /// Visits the children of one element with its content model.
    pub(super) fn visit_children(
        &mut self,
        element: &Element,
        parent_id: Option<NodeId>,
        id: NodeId,
        mode: Mode,
    ) {
        let tag = element.name();
        if is_html(element) {
            if tag == "dl" {
                self.visit_dl(element, id);
                return;
            }
            if mode == Mode::DlGroup {
                self.visit_dl_group(element, id);
                return;
            }
            if tag == "picture" {
                self.visit_picture(element, id);
                return;
            }
            if tag == "menu" {
                self.visit_menu(element, id);
                return;
            }
        }
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        if self.xhtml && tag == "figure" {
            if let Some(message) = figure_trailing_content(self.document, &children) {
                self.push_error(message);
                return;
            }
        }
        if self.xhtml && tag == "iframe" && has_non_whitespace_text(self.document, &children) {
            self.push_error("Text not allowed in element “iframe” in this context.".to_owned());
            return;
        }
        let transparent = matches!(tag, "a" | "del" | "ins" | "audio" | "video" | "canvas");
        let inherited_phrasing = transparent
            && parent_id.is_some_and(|pid| {
                self.document
                    .node(pid)
                    .and_then(|node| node.as_element())
                    .is_some_and(|parent| {
                        PHRASING_PARENTS.contains(&parent.name())
                            || matches!(
                                parent.name(),
                                "a" | "del" | "ins" | "audio" | "video" | "canvas"
                            )
                    })
            });
        for child in children {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(child_el) = child_node.as_element() {
                if !is_html(element) && !is_html(child_el) {
                    let parent_name = element.name();
                    let child_name = child_el.name();
                    let disallowed = matches!(
                        (parent_name, child_name),
                        ("a", "tspan") | ("use", "use") | ("defs", "stop")
                    ) || parent_name == "feComponentTransfer"
                        && matches!(child_name, "feFuncR" | "feFuncG" | "feFuncB" | "feFuncA")
                        && {
                            let count = self.document.node(id).map_or(0, |node| {
                                node.children()
                                    .iter()
                                    .filter(|&&sibling| {
                                        self.document
                                            .node(sibling)
                                            .and_then(|node| node.as_element())
                                            .is_some_and(|e| e.name() == child_name)
                                    })
                                    .count()
                            });
                            count > 1
                        };
                    if disallowed {
                        self.push_error(format!(
                            "Element “{child_name}” not allowed as child of element “{parent_name}” in this context. (Suppressing further errors from this subtree.)"
                        ));
                        continue;
                    }
                }
                if is_html(element)
                    && is_html(child_el)
                    && child_el.name() == "style"
                    && child_el.attribute("scoped").is_some()
                    && tag != "head"
                {
                    self.report.checked_elements += 1;
                    self.push_error(format!(
                        "Element “style” not allowed as child of element “{tag}” in this context. (Suppressing further errors from this subtree.)"
                    ));
                    continue;
                }
                let transparent_violation = inherited_phrasing
                    && !is_phrasing(child_el.name())
                    && !matches!(child_el.name(), "script" | "template");
                if is_html(element)
                    && is_html(child_el)
                    && (transparent_violation || !child_allowed(tag, child_el.name()))
                {
                    self.report.checked_elements += 1;
                    self.push_error(format!(
                        "Element “{}” not allowed as child of element “{tag}” in this context. (Suppressing further errors from this subtree.)",
                        child_el.name()
                    ));
                    continue;
                }
                let previous_in_dt = self.in_dt;
                if tag == "dt" {
                    self.in_dt = true;
                }
                let previous_address = self.in_address;
                if tag == "address" {
                    self.in_address = true;
                }
                let previous_footer = self.in_footer;
                if tag == "footer" {
                    self.in_footer = true;
                }
                let previous_header = self.in_header;
                if tag == "header" {
                    self.in_header = true;
                }
                let previous_in_a = self.in_a;
                if tag == "a" {
                    self.in_a = true;
                }
                let previous_a_href = self.in_a_href;
                if tag == "a" && element.attribute("href").is_some() {
                    self.in_a_href = true;
                }
                let previous_presentation = self.in_presentation_table;
                if tag == "table"
                    && element
                        .attribute("role")
                        .is_some_and(|role| role.trim().eq_ignore_ascii_case("presentation"))
                {
                    self.in_presentation_table = true;
                }
                self.visit(child, Some((element, id)), Mode::Normal);
                self.in_presentation_table = previous_presentation;
                self.in_a = previous_in_a;
                self.in_a_href = previous_a_href;
                self.in_dt = previous_in_dt;
                self.in_address = previous_address;
                self.in_footer = previous_footer;
                self.in_header = previous_header;
            }
        }
    }
}
