use html5lib_parser::Namespace as ParserNamespace;
use std::collections::{HashMap, HashSet};
use zip_dom::Namespace;

// ----------------------------------------------------------------- sanitizer --

#[derive(Clone, Default)]
pub(super) struct ElementRules {
    pub(super) attributes: Option<HashSet<String>>,
    pub(super) remove_attributes: HashSet<String>,
}

#[derive(Clone)]
pub(super) struct Sanitizer {
    pub(super) enabled: bool,
    pub(super) default_safe: bool,
    pub(super) allow_elements: Option<HashSet<(String, String)>>,
    pub(super) remove_elements: HashSet<(String, String)>,
    pub(super) replace_elements: HashSet<(String, String)>,
    pub(super) allow_attributes: Option<HashSet<String>>,
    pub(super) remove_attributes: HashSet<String>,
    pub(super) element_rules: HashMap<(String, String), ElementRules>,
    pub(super) allow_comments: bool,
}

pub(super) const HTML_NS: &str = "http://www.w3.org/1999/xhtml";
pub(super) const SVG_NS: &str = "http://www.w3.org/2000/svg";
pub(super) const MATHML_NS: &str = "http://www.w3.org/1998/Math/MathML";

pub(super) const SAFE_ELEMENTS: &[&str] = &[
    "a",
    "abbr",
    "address",
    "article",
    "aside",
    "b",
    "bdi",
    "bdo",
    "blockquote",
    "br",
    "button",
    "caption",
    "cite",
    "code",
    "col",
    "colgroup",
    "dd",
    "del",
    "details",
    "dfn",
    "dialog",
    "div",
    "dl",
    "dt",
    "em",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hgroup",
    "head",
    "body",
    "hr",
    "i",
    "img",
    "input",
    "ins",
    "kbd",
    "label",
    "legend",
    "li",
    "main",
    "mark",
    "menu",
    "meter",
    "nav",
    "ol",
    "optgroup",
    "option",
    "output",
    "p",
    "picture",
    "pre",
    "progress",
    "q",
    "rp",
    "rt",
    "ruby",
    "s",
    "samp",
    "search",
    "section",
    "select",
    "small",
    "span",
    "strong",
    "sub",
    "summary",
    "sup",
    "table",
    "tbody",
    "td",
    "template",
    "textarea",
    "tfoot",
    "th",
    "thead",
    "time",
    "tr",
    "track",
    "u",
    "ul",
    "var",
    "video",
    "wbr",
];

impl Sanitizer {
    pub(super) fn none() -> Self {
        Self {
            enabled: false,
            default_safe: false,
            allow_elements: None,
            remove_elements: HashSet::new(),
            replace_elements: HashSet::new(),
            allow_attributes: None,
            remove_attributes: HashSet::new(),
            element_rules: HashMap::new(),
            allow_comments: true,
        }
    }

    pub(super) fn default_safe() -> Self {
        let mut allow = HashSet::new();
        for name in SAFE_ELEMENTS {
            allow.insert((HTML_NS.to_owned(), (*name).to_owned()));
        }
        for name in [
            "svg",
            "g",
            "defs",
            "desc",
            "title",
            "symbol",
            "use",
            "path",
            "rect",
            "circle",
            "ellipse",
            "line",
            "polyline",
            "polygon",
            "text",
            "tspan",
            "foreignObject",
            "marker",
            "linearGradient",
            "radialGradient",
            "stop",
            "clipPath",
            "mask",
            "pattern",
        ] {
            allow.insert((SVG_NS.to_owned(), name.to_ascii_lowercase()));
        }
        for name in [
            "math",
            "mi",
            "mo",
            "mn",
            "ms",
            "mtext",
            "mspace",
            "mrow",
            "msup",
            "msub",
            "msubsup",
            "mfrac",
            "msqrt",
            "mroot",
            "mtable",
            "mtr",
            "mtd",
            "semantics",
            "annotation",
        ] {
            allow.insert((MATHML_NS.to_owned(), name.to_ascii_lowercase()));
        }
        Self {
            enabled: true,
            default_safe: true,
            allow_elements: Some(allow),
            remove_elements: HashSet::new(),
            replace_elements: HashSet::new(),
            allow_attributes: None,
            remove_attributes: HashSet::new(),
            element_rules: HashMap::new(),
            allow_comments: true,
        }
    }

    pub(super) fn element_action(&self, ns: &str, name: &str) -> ElementAction {
        if !self.enabled {
            return ElementAction::Allow;
        }
        let key = (namespace_key(ns), name.to_ascii_lowercase());
        if self.remove_elements.contains(&key) {
            return ElementAction::Remove;
        }
        if self.replace_elements.contains(&key) {
            return ElementAction::Replace;
        }
        if let Some(allow) = &self.allow_elements
            && !allow.contains(&key)
        {
            return ElementAction::Remove;
        }
        ElementAction::Allow
    }

    pub(super) fn attribute_allowed(&self, ns: &str, element: &str, attribute: &str) -> bool {
        if !self.enabled {
            return true;
        }
        let name = attribute.to_ascii_lowercase();
        let key = (namespace_key(ns), element.to_ascii_lowercase());
        if self.remove_attributes.contains(&name) {
            return false;
        }
        if self.default_safe {
            if name.starts_with("on") {
                return false;
            }
            if name == "shadowrootmode"
                || name == "shadowrootdelegatesfocus"
                || name == "shadowrootclonable"
                || name == "shadowrootserializable"
            {
                return false;
            }
        }
        if let Some(rules) = self.element_rules.get(&key) {
            if rules.remove_attributes.contains(&name) {
                return false;
            }
            if let Some(allow) = &rules.attributes
                && !allow.contains(&name)
            {
                return false;
            }
            return true;
        }
        if let Some(allow) = &self.allow_attributes {
            return allow.contains(&name);
        }
        true
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum ElementAction {
    Allow,
    Remove,
    Replace,
}

pub(super) fn namespace_key(ns: &str) -> String {
    if ns == SVG_NS || ns == MATHML_NS || ns == HTML_NS {
        ns.to_owned()
    } else if ns.is_empty() {
        HTML_NS.to_owned()
    } else {
        ns.to_owned()
    }
}

pub(super) fn element_ns_uri(ns: ParserNamespace) -> &'static str {
    match ns {
        ParserNamespace::Html => HTML_NS,
        ParserNamespace::Svg => SVG_NS,
        ParserNamespace::MathMl => MATHML_NS,
    }
}

pub(super) fn parser_namespace(ns: Namespace) -> ParserNamespace {
    match ns {
        Namespace::Html => ParserNamespace::Html,
        Namespace::Svg => ParserNamespace::Svg,
        Namespace::MathMl => ParserNamespace::MathMl,
    }
}

pub(super) fn dom_namespace(ns: ParserNamespace) -> Namespace {
    match ns {
        ParserNamespace::Html => Namespace::Html,
        ParserNamespace::Svg => Namespace::Svg,
        ParserNamespace::MathMl => Namespace::MathMl,
    }
}
