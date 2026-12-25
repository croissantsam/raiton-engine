use super::*;

/// Obsolete elements and their replacement text.
pub(super) fn obsolete_element(name: &str) -> Option<&'static str> {
    match name {
        "acronym" => Some("The “acronym” element is obsolete. Use the “abbr” element instead."),
        "applet" => Some("The “applet” element is obsolete. Use the “object” element instead."),
        "basefont" | "big" | "center" | "font" | "strike" | "tt" => {
            Some("is obsolete. Use CSS instead.")
        }
        "dir" => Some("The “dir” element is obsolete. Use the “ul” element instead."),
        "frameset" | "noframes" => Some(
            "is obsolete. Use the “iframe” element and CSS instead, or use server-side includes.",
        ),
        "keygen" => Some("The “keygen” element is obsolete."),
        _ => None,
    }
}

/// Formats the obsolete message of an element.
pub(super) fn obsolete_message(name: &str) -> Option<String> {
    let text = obsolete_element(name)?;
    if text == "The “keygen” element is obsolete." || text.starts_with("The “") {
        Some(text.to_owned())
    } else {
        Some(format!("The “{name}” element {text}"))
    }
}

/// Returns true when `element` is in the HTML namespace.
pub(super) fn is_html(element: &Element) -> bool {
    element.namespace_uri() == Namespace::Html.uri()
}

/// Returns true when `element` is in the SVG namespace.
pub(super) fn is_svg(element: &Element) -> bool {
    element.namespace_uri() == Namespace::Svg.uri()
}

/// Returns the qualified name of one attribute.
pub(super) fn full_name(attribute: &Attribute) -> String {
    match attribute.prefix() {
        Some(prefix) => format!("{prefix}:{}", attribute.name()),
        None => attribute.name().to_owned(),
    }
}

/// Returns true for a global attribute name.
pub(super) fn is_global(name: &str) -> bool {
    GLOBAL_ATTRIBUTES.contains(&name)
}

/// Returns true when the `role` attribute is allowed on one HTML element.
pub(super) fn role_allowed(tag: &str) -> bool {
    !matches!(
        tag,
        "picture"
            | "source"
            | "head"
            | "html"
            | "base"
            | "meta"
            | "link"
            | "style"
            | "title"
            | "script"
            | "param"
            | "track"
    )
}

/// Returns the attribute list of one HTML element, when it is strict.
pub(super) fn element_allowed_attributes(
    tag: &str,
    parent: Option<&str>,
) -> Option<&'static [&'static str]> {
    Some(match tag {
        "picture" => &[],
        "source" => match parent {
            Some("picture") => &["srcset", "sizes", "media", "type", "width", "height"],
            _ => &["src", "type"],
        },
        "img" => &[
            "alt",
            "src",
            "srcset",
            "sizes",
            "crossorigin",
            "decoding",
            "height",
            "width",
            "ismap",
            "loading",
            "referrerpolicy",
            "usemap",
            "fetchpriority",
            "controls",
        ],
        "audio" => &[
            "src",
            "crossorigin",
            "preload",
            "autoplay",
            "loop",
            "mediagroup",
            "muted",
            "controls",
        ],
        "video" => &[
            "src",
            "crossorigin",
            "preload",
            "autoplay",
            "loop",
            "mediagroup",
            "muted",
            "controls",
            "poster",
            "width",
            "height",
            "playsinline",
            "loading",
        ],
        "track" => &["kind", "src", "srclang", "label", "default"],
        "object" => &[
            "data",
            "type",
            "name",
            "form",
            "width",
            "height",
            "usemap",
            "typemustmatch",
        ],
        "embed" => &[
            "src",
            "type",
            "width",
            "height",
            "name",
            "srcset",
            "sizes",
            "contextmenu",
        ],
        "input" => &[
            "accept",
            "alt",
            "autocomplete",
            "checked",
            "dirname",
            "disabled",
            "form",
            "formaction",
            "formenctype",
            "formmethod",
            "formnovalidate",
            "formtarget",
            "height",
            "list",
            "max",
            "maxlength",
            "min",
            "minlength",
            "multiple",
            "name",
            "pattern",
            "placeholder",
            "readonly",
            "required",
            "size",
            "src",
            "step",
            "type",
            "value",
            "width",
            "popovertarget",
            "popovertargetaction",
        ],
        "link" => &[
            "href",
            "crossorigin",
            "rel",
            "media",
            "integrity",
            "hreflang",
            "type",
            "referrerpolicy",
            "sizes",
            "imagesrcset",
            "imagesizes",
            "as",
            "color",
            "disabled",
            "fetchpriority",
            "blocking",
        ],
        "script" => &[
            "src",
            "type",
            "async",
            "defer",
            "crossorigin",
            "integrity",
            "nomodule",
            "referrerpolicy",
            "fetchpriority",
            "blocking",
        ],
        "iframe" => &[
            "src",
            "srcdoc",
            "name",
            "sandbox",
            "allow",
            "allowfullscreen",
            "width",
            "height",
            "referrerpolicy",
            "loading",
        ],
        "style" => &["media", "type", "blocking"],
        "option" => &["disabled", "label", "selected", "value"],
        "a" => &[
            "href",
            "target",
            "download",
            "ping",
            "rel",
            "hreflang",
            "type",
            "referrerpolicy",
            "name",
        ],
        "area" => &[
            "alt",
            "coords",
            "shape",
            "href",
            "target",
            "download",
            "ping",
            "rel",
            "referrerpolicy",
        ],
        "time" => &["datetime"],
        "label" => &["for", "form"],
        "meta" => &["name", "http-equiv", "content", "charset", "media"],
        "base" => &["href", "target"],
        "form" => &[
            "action",
            "method",
            "enctype",
            "name",
            "accept-charset",
            "autocomplete",
            "novalidate",
            "target",
            "rel",
        ],
        "button" => &[
            "type",
            "name",
            "value",
            "disabled",
            "form",
            "action",
            "formaction",
            "formenctype",
            "formmethod",
            "formnovalidate",
            "formtarget",
            "autofocus",
            "popovertarget",
            "popovertargetaction",
        ],
        "html" => &["manifest"],
        _ => return None,
    })
}
