use super::tables::*;
use super::*;

impl Walker<'_> {
    /// Checks the required attributes of one HTML element.
    pub(super) fn check_required_attributes(
        &mut self,
        element: &Element,
        parent: Option<&Element>,
    ) {
        let tag = element.name();
        if tag == "img" && element.attribute("src").is_none() {
            self.push_error("Element “img” is missing required attribute “src”.".to_owned());
        }
        if tag == "img" && element.attribute("alt").is_none() {
            self.push_error(
                "An “img” element must have an “alt” attribute, except under certain conditions. For details, consult guidance on providing text alternatives for images."
                    .to_owned(),
            );
        }
        if tag == "source"
            && parent.is_some_and(|p| p.name() == "picture")
            && element.attribute("srcset").is_none()
        {
            self.push_error("Element “source” is missing required attribute “srcset”.".to_owned());
        }
        if tag == "a"
            && element.attribute("download").is_some()
            && element.attribute("href").is_none()
        {
            self.push_error("Element “a” is missing required attribute “href”.".to_owned());
        }
        if tag == "bdo" && element.attribute("dir").is_none() {
            self.push_error("Element “bdo” must have attribute “dir”.".to_owned());
        }
        if tag == "link" {
            if element.attribute("imagesizes").is_some()
                && element.attribute("imagesrcset").is_none()
            {
                self.push_error(
                    "The “imagesizes” attribute may be specified only if the “imagesrcset” attribute is also present."
                        .to_owned(),
                );
            }
            if element.attribute("imagesrcset").is_some() {
                let rel = element.attribute("rel").unwrap_or("");
                if !rel
                    .split_whitespace()
                    .any(|t| t.eq_ignore_ascii_case("preload"))
                {
                    self.push_error(
                        "A “link” element with an “imagesrcset” attribute must have a “rel” attribute that contains the value “preload”."
                            .to_owned(),
                    );
                } else if element.attribute("as") != Some("image") {
                    self.push_error(
                        "A “link” element with an “imagesrcset” attribute must have an “as” attribute with value “image”."
                            .to_owned(),
                    );
                }
            }
        }
        if tag == "map" {
            if let (Some(id), Some(name)) = (element.attribute("id"), element.attribute("name")) {
                if id != name {
                    self.push_error(
                        "The “id” attribute on a “map” element must have an the same value as the “name” attribute."
                            .to_owned(),
                    );
                }
            }
        }
        if tag == "meter" && element.attribute("value").is_none() {
            self.push_error("Element “meter” is missing required attribute “value”.".to_owned());
        }
        if tag == "meter" {
            if let (Some(min), Some(value)) = (
                attribute_number(element, "min"),
                attribute_number(element, "value"),
            ) {
                if min > value {
                    self.push_error(
                        "The value of the “min” attribute must be less than or equal to the value of the “value” attribute."
                            .to_owned(),
                    );
                }
            }
            if let (Some(value), Some(max)) = (
                attribute_number(element, "value"),
                attribute_number(element, "max"),
            ) {
                if value > max {
                    self.push_error(
                        "The value of the “value” attribute must be less than or equal to the value of the “max” attribute."
                            .to_owned(),
                    );
                }
            }
        }
        if tag == "progress" {
            if let Some(value) = attribute_number(element, "value") {
                match attribute_number(element, "max") {
                    None if value > 1.0 => self.push_error(
                        "The value of the  “value” attribute must be less than or equal to one when the “max” attribute is absent."
                            .to_owned(),
                    ),
                    Some(max) if value > max => self.push_error(
                        "The value of the  “value” attribute must be less than or equal to the value of the “max” attribute."
                            .to_owned(),
                    ),
                    _ => {}
                }
            }
        }
        if tag == "style" {
            if let Some(value) = element.attribute("type") {
                if value != "text/css" {
                    self.push_error("The only allowed value for the “type” attribute for the “style” element is “text/css” (with no parameters). (But the attribute is not needed and should be omitted altogether.)".to_owned());
                }
            }
        }
        if tag == "input" {
            if let Some(list) = element.attribute("list") {
                if !self.facts.datalist_ids.contains(list) {
                    self.push_error(
                        "The “list” attribute of the “input” element must refer to a “datalist” element."
                            .to_owned(),
                    );
                }
            }
        }
    }

    /// Checks the ARIA rules of one HTML element.
    pub(super) fn check_aria(&mut self, element: &Element) {
        if element.name() == "img"
            && element.attribute("alt") == Some("")
            && element.attribute("role").is_some()
        {
            self.push_error(
                "An “img” element which has an “alt” attribute whose value is the empty string must not have a “role” attribute."
                    .to_owned(),
            );
            return;
        }
        let role = element
            .attribute("role")
            .map(|r| r.trim().to_ascii_lowercase());
        if element.name() == "input" {
            let kind = element
                .attribute("type")
                .unwrap_or("text")
                .trim()
                .to_ascii_lowercase();
            if role.as_deref() == Some("textbox")
                && kind == "text"
                && element.attribute("list").is_none()
            {
                self.push_warning(
                    "The “textbox” role is unnecessary for an “input” element that has no “list” attribute and whose type is “text”."
                        .to_owned(),
                );
            }
            if kind == "checkbox" && element.attribute("aria-checked").is_some() {
                self.push_warning(
                    "The “aria-checked” attribute should not be used on an “input” element which has a “type” attribute whose value is “checkbox”."
                        .to_owned(),
                );
            }
        }
        if let Some(label) = element.attribute("aria-label") {
            if !label.trim().is_empty()
                && (element.name() == "div" && role.is_none()
                    || self.in_presentation_table
                        && matches!(element.name(), "td" | "th")
                        && role.is_none())
            {
                self.push_warning(
                    "Possible misuse of “aria-label”. (If you disagree with this warning, file an issue report or send e-mail to www-validator@w3.org.)"
                        .to_owned(),
                );
            }
        }
    }
}
