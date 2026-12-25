use super::*;

/// Returns the forbidden descendant element of `dt`.
pub(super) fn forbidden_dt_descendant(tag: &str) -> Option<&'static str> {
    match tag {
        "h1" => Some("h1"),
        "h2" => Some("h2"),
        "h3" => Some("h3"),
        "h4" => Some("h4"),
        "h5" => Some("h5"),
        "h6" => Some("h6"),
        "header" => Some("header"),
        "footer" => Some("footer"),
        "hgroup" => Some("hgroup"),
        "article" => Some("article"),
        "nav" => Some("nav"),
        "section" => Some("section"),
        "address" => Some("address"),
        _ => None,
    }
}

/// Returns true when a child element is allowed in a phrasing parent.
pub(super) fn child_allowed(parent: &str, child: &str) -> bool {
    if matches!(child, "script" | "template") {
        return true;
    }
    if matches!(parent, "audio" | "video") && matches!(child, "source" | "track") {
        return true;
    }
    if PHRASING_PARENTS.contains(&parent) {
        return is_phrasing(child);
    }
    if matches!(child, "dt" | "dd") && !matches!(parent, "dl" | "div") {
        return false;
    }
    if child == "param" && parent != "object" {
        return false;
    }
    if matches!(parent, "ul" | "ol") {
        return child == "li";
    }
    if parent == "hgroup" {
        return matches!(child, "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p");
    }
    if parent == "rp" {
        return false;
    }
    if parent == "table" {
        return matches!(
            child,
            "caption" | "colgroup" | "thead" | "tbody" | "tfoot" | "tr"
        );
    }
    true
}

/// Parents whose children must be phrasing content.
pub(super) const PHRASING_PARENTS: &[&str] = &[
    "p", "span", "strong", "em", "b", "i", "u", "s", "small", "code", "kbd", "samp", "var", "sub",
    "sup", "mark", "q", "cite", "dfn", "abbr", "label", "button", "legend", "summary", "output",
    "time", "data", "bdi", "bdo", "h1", "h2", "h3", "h4", "h5", "h6",
];

/// Elements that count as phrasing content.
pub(super) fn is_phrasing(tag: &str) -> bool {
    matches!(
        tag,
        "a" | "abbr"
            | "acronym"
            | "applet"
            | "area"
            | "audio"
            | "b"
            | "bdi"
            | "bdo"
            | "br"
            | "button"
            | "canvas"
            | "cite"
            | "code"
            | "data"
            | "datalist"
            | "del"
            | "dfn"
            | "em"
            | "embed"
            | "font"
            | "i"
            | "iframe"
            | "img"
            | "input"
            | "ins"
            | "kbd"
            | "keygen"
            | "label"
            | "link"
            | "map"
            | "mark"
            | "meta"
            | "meter"
            | "noscript"
            | "object"
            | "output"
            | "picture"
            | "progress"
            | "q"
            | "ruby"
            | "s"
            | "samp"
            | "strike"
            | "tt"
            | "script"
            | "select"
            | "small"
            | "span"
            | "strong"
            | "sub"
            | "sup"
            | "svg"
            | "template"
            | "textarea"
            | "time"
            | "u"
            | "var"
            | "video"
            | "wbr"
    )
}

/// Returns true when an element has a child with the given name.
pub(super) fn has_child(document: &Document, id: NodeId, name: &str) -> bool {
    let Some(node) = document.node(id) else {
        return false;
    };
    node.children().iter().any(|&child| {
        document
            .node(child)
            .and_then(|node| node.as_element())
            .is_some_and(|e| e.name() == name)
    })
}

/// Checks an RDFa prefix attribute value. Returns a detail suffix when bad.
pub(super) fn check_prefix_attribute(value: &str) -> Option<String> {
    let mut tokens = value.split_whitespace();
    while let Some(token) = tokens.next() {
        let Some(prefix) = token.strip_suffix(':') else {
            return Some(String::new());
        };
        let mut chars = prefix.chars();
        let valid = chars
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
        if !valid {
            return Some(String::new());
        }
        let Some(iri) = tokens.next() else {
            return Some(String::new());
        };
        if iri.ends_with(':') && !iri.contains('/') {
            // A bare prefix-like token instead of an IRI.
            return Some(String::new());
        }
    }
    None
}
