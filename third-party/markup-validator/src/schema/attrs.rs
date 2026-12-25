use super::content::*;
use super::elements::*;
use super::roles::*;
use super::*;

impl Walker<'_> {
    /// Checks the attributes of one HTML element.
    pub(super) fn check_element_attrs(&mut self, element: &Element, parent: Option<&Element>) {
        let tag = element.name();
        let parent_tag = parent.filter(|p| is_html(p)).map(Element::name);
        for attribute in element.attributes() {
            let name = full_name(attribute);
            self.report.checked_attributes += 1;
            if let Some(message) = self.obsolete_attribute(tag, &name) {
                self.push_error(message);
                continue;
            }
            if let Some(message) = self.check_xml_attribute(element, &name, attribute.value()) {
                self.push_error(message);
                continue;
            }
            if name == "xmlns" || name.starts_with("xmlns:") {
                continue;
            }
            if name.starts_with("data-") {
                if let Some(message) = self.check_data_attribute(tag, &name) {
                    self.push_error(message);
                }
                continue;
            }
            if tag == "area"
                && name == "coords"
                && element
                    .attribute("shape")
                    .is_some_and(|shape| shape.trim().eq_ignore_ascii_case("default"))
            {
                self.push_error(
                    "Attribute “coords” not allowed on element “area” at this point.".to_owned(),
                );
                continue;
            }
            // `contextmenu` is not global; on `embed` it is allowed as an
            // unknown attribute.
            if name == "contextmenu" && tag != "embed" {
                self.push_error(format!(
                    "Attribute “contextmenu” not allowed on element “{tag}” at this point."
                ));
                continue;
            }
            if self.xhtml && tag == "menu" && name == "type" {
                self.push_error(
                    "Attribute “type” not allowed on element “menu” at this point.".to_owned(),
                );
                continue;
            }
            if name == "xml:lang" {
                if !self.xhtml && element.attribute("lang") != Some(attribute.value()) {
                    self.push_error(
                        "When the attribute “xml:lang” in no namespace is specified, the element must also have the attribute “lang” present with the same value."
                            .to_owned(),
                    );
                }
                continue;
            }
            if name == "lang" {
                let value = attribute.value().trim();
                if value == "mo" {
                    self.push_warning(
                        "Bad value “mo” for attribute “lang” on element “body”: Bad language tag: The language subtag “mo” is deprecated. Use “ro” instead."
                            .to_owned(),
                    );
                    continue;
                }
                if value == "bat-smg" {
                    self.push_error(
                        "Bad value “bat-smg” for attribute “lang” on element “body”: Bad language tag: Bad extlang subtag “smg”."
                            .to_owned(),
                    );
                    continue;
                }
                continue;
            }
            if name == "prefix" {
                if let Some(message) = check_prefix_attribute(attribute.value()) {
                    let suffix = if message.is_empty() {
                        String::new()
                    } else {
                        format!(" {message}")
                    };
                    self.push_error(format!(
                        "Bad value “{}” for attribute “prefix” on element “{tag}”.{suffix}",
                        attribute.value()
                    ));
                }
                continue;
            }
            if name == "role" {
                if !role_allowed(tag) {
                    self.push_error(format!(
                        "Attribute “role” not allowed on element “{tag}” at this point."
                    ));
                    continue;
                }
                if let Some(message) = check_role_value(tag, attribute.value()) {
                    self.push_error(message);
                }
                continue;
            }
            if let Some(message) = self.check_attr_value(tag, &name, attribute.value()) {
                self.push_error(message);
                continue;
            }
            if name.starts_with("aria-") || name.starts_with("on") || is_global(&name) {
                continue;
            }
            if name == "href" && !matches!(tag, "a" | "area" | "base" | "link") {
                self.push_error(format!(
                    "Attribute “href” not allowed on element “{tag}” at this point."
                ));
                continue;
            }
            if name == "src"
                && !matches!(
                    tag,
                    "audio"
                        | "embed"
                        | "iframe"
                        | "img"
                        | "input"
                        | "script"
                        | "source"
                        | "track"
                        | "video"
                )
            {
                self.push_error(format!(
                    "Attribute “src” not allowed on element “{tag}” at this point."
                ));
                continue;
            }
            if let Some(allowed) = element_allowed_attributes(tag, parent_tag) {
                if !allowed.contains(&name.as_str()) {
                    self.push_error(format!(
                        "Attribute “{name}” not allowed on element “{tag}” at this point."
                    ));
                }
            }
        }
    }

    /// Checks an obsolete attribute and returns its message.
    pub(super) fn obsolete_attribute(&self, tag: &str, attr: &str) -> Option<String> {
        match (tag, attr) {
            ("head", "profile") => Some("The “profile” attribute on the “head” element is obsolete. To declare which “meta” terms are used in the document, instead register the names as meta extensions. To trigger specific UA behaviors, use a “link” element instead.".to_owned()),
            ("script", "language") => Some("The “language” attribute on the “script” element is obsolete. Use the “type” attribute instead.".to_owned()),
            ("iframe", "frameborder") => Some("The “frameborder” attribute on the “iframe” element is obsolete. Use CSS instead.".to_owned()),
            ("table", "align") => Some("The “align” attribute on the “table” element is obsolete. Use CSS instead.".to_owned()),
            _ => None,
        }
    }

    /// Checks the `xmlns` and `xml` namespace attributes.
    pub(super) fn check_xml_attribute(
        &self,
        element: &Element,
        name: &str,
        value: &str,
    ) -> Option<String> {
        if name == "xml:id" || name == "xml:base" {
            return Some(format!(
                "Attribute “{name}” not allowed on element “{}” at this point.",
                element.name()
            ));
        }
        if self.xhtml && (name == "xmlns" || name.starts_with("xmlns:")) {
            return None;
        }
        if name == "xmlns" {
            if is_svg(element) {
                if value != "http://www.w3.org/2000/svg" {
                    return Some(format!(
                        "Bad value “{value}” for the attribute “xmlns” (only “http://www.w3.org/2000/svg” permitted here)."
                    ));
                }
                return None;
            }
            if value != "http://www.w3.org/1999/xhtml" {
                return Some("Attribute “xmlns” not allowed here.".to_owned());
            }
            return None;
        }
        if let Some(prefix) = name.strip_prefix("xmlns:") {
            if is_svg(element) {
                if prefix == "xlink" {
                    if value != "http://www.w3.org/1999/xlink" {
                        return Some(format!(
                            "Bad value “{value}” for the attribute “xmlns:link” (only “http://www.w3.org/1999/xlink” permitted here)."
                        ));
                    }
                    return None;
                }
                return Some(format!("Attribute “xmlns:{prefix}” not allowed here."));
            }
            return Some(format!("Attribute “xmlns:{prefix}” not allowed here."));
        }
        None
    }

    /// Checks a `data-*` attribute name.
    pub(super) fn check_data_attribute(&self, tag: &str, name: &str) -> Option<String> {
        let rest = name.strip_prefix("data-")?;
        if rest.is_empty() {
            return Some(format!(
                "Attribute “data-” not allowed on element “{tag}” at this point."
            ));
        }
        if rest.chars().any(|c| c.is_ascii_uppercase()) {
            if self.xhtml {
                return Some(
                    "“data-*” attributes must not have characters from the range “A”…“Z” in the name."
                        .to_owned(),
                );
            }
            return Some(
                "“data-*” attribute names must be XML 1.0 4th ed. plus Namespaces NCNames."
                    .to_owned(),
            );
        }
        if rest.contains(':') {
            return Some(
                "“data-*” attribute names must be XML 1.0 4th ed. plus Namespaces NCNames."
                    .to_owned(),
            );
        }
        None
    }

    /// Checks the value of an attribute with a specific datatype.
    pub(super) fn check_attr_value(&self, tag: &str, attr: &str, value: &str) -> Option<String> {
        if attr == "xml:lang" {
            return None;
        }
        if attr == "accesskey" {
            if let Some(message) = check_key_labels(value) {
                return Some(format!(
                    "Bad value “{value}” for attribute “accesskey” on element “{tag}”: Bad key label list: {message}"
                ));
            }
        }
        if tag == "embed" && attr == "type" {
            if let Some(message) = crate::mime::check_mime_type(value) {
                return Some(format!(
                    "Bad value “{value}” for attribute “type” on element “embed”: Bad MIME type: {message}"
                ));
            }
        }
        if attr == "spellcheck" {
            let lower = value.to_ascii_lowercase();
            if !matches!(lower.as_str(), "true" | "false" | "") {
                return Some(format!(
                    "Bad value “{value}” for attribute “spellcheck” on element “{tag}”."
                ));
            }
        }
        if tag == "a" && attr == "name" {
            if value.is_empty() {
                return Some(format!(
                    "Bad value “{value}” for attribute “name” on element “a”: Bad id: An ID must not be the empty string."
                ));
            }
            if value
                .chars()
                .any(|c| matches!(c, ' ' | '\t' | '\n' | '\x0C' | '\r'))
            {
                return Some(format!(
                    "Bad value “{value}” for attribute “name” on element “a”: Bad id: An ID must not contain whitespace."
                ));
            }
        }
        if tag == "img" && attr == "usemap" {
            if let Some(message) = check_hash_name(value) {
                return Some(format!(
                    "Bad value “{value}” for attribute “usemap” on element “img”: Bad hash-name reference: {message}"
                ));
            }
        }
        if matches!(
            (tag, attr),
            ("img", "width" | "height") | ("embed", "width" | "height")
        ) {
            if let Some(message) = check_non_negative_integer(value) {
                return Some(format!(
                    "Bad value “{value}” for attribute “{attr}” on element “{tag}”: Bad non-negative integer: {message}"
                ));
            }
        }
        if tag == "option" && attr == "label" && value.is_empty() {
            return Some(
                "Bad value “” for attribute “label” on element “option”: Bad non-empty string: Must not be empty."
                    .to_owned(),
            );
        }
        None
    }
}
