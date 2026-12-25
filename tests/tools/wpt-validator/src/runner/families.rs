//! Rule families that the validator covers.

use std::path::Path;

/// Rule families that the `markup-validator` brick implements today.
///
/// A file outside these families is a skip, so a checker that runs no rule
/// cannot pass the valid files of the suite.
pub const ENABLED_FAMILIES: &[&str] = &[
    "html-aria",
    "html-aria/_",
    "html-aria/_functional/tree",
    "html-aria/accessible-name-input",
    "html-aria/accessible-name-updates",
    "html-aria/aria-describedby",
    "html-aria/author-requirements",
    "html-aria/button-pressed",
    "html-aria/combobox-autocomplete-list",
    "html-aria/host-language",
    "html-aria/live-events",
    "html-aria/mixed-value",
    "html-aria/name-computation-general",
    "html-aria/name-computation-img",
    "html-aria/name-computation-input",
    "html-aria/namefromauthor-requ",
    "html-aria/presentation-role",
    "html-aria/presentational-children",
    "html-aria/properties-global-norole",
    "html-aria/relevant-state",
    "html-aria/roles-plain-concrete",
    "html-aria/roles-properties-global",
    "html-aria/roles-properties-required",
    "html-aria/roles-properties-required-inherited",
    "html-aria/roles-properties-supported",
    "html-aria/roles-properties-supported-inherited",
    "html-aria/selected-state",
    "html-aria/setsize-posinset-level",
    "html-aria/stability-of-dom",
    "html-aria/testcases-multiselectable",
    "html-rdfa",
    "html-rdfalite",
    "html-svg",
    "html/attributes/accesskey",
    "html/attributes/data",
    "html/attributes/lang",
    "html/attributes/role",
    "html/attributes/spellcheck",
    "html/elements/a",
    "html/elements/a/href",
    "html/elements/abbr",
    "html/elements/address",
    "html/elements/area",
    "html/elements/area/href",
    "html/elements/audio",
    "html/elements/audio/src",
    "html/elements/base",
    "html/elements/base/href",
    "html/elements/bdo",
    "html/elements/blockquote",
    "html/elements/blockquote/cite",
    "html/elements/br",
    "html/elements/button",
    "html/elements/button/formaction",
    "html/elements/canvas",
    "html/elements/cite",
    "html/elements/code",
    "html/elements/dd",
    "html/elements/del",
    "html/elements/del/cite",
    "html/elements/dfn",
    "html/elements/dialog",
    "html/elements/div",
    "html/elements/dl",
    "html/elements/em",
    "html/elements/embed",
    "html/elements/embed/src",
    "html/elements/footer",
    "html/elements/form",
    "html/elements/form/action",
    "html/elements/h1",
    "html/elements/h2",
    "html/elements/h3",
    "html/elements/h4",
    "html/elements/h5",
    "html/elements/h6",
    "html/elements/header",
    "html/elements/hr",
    "html/elements/i",
    "html/elements/iframe",
    "html/elements/iframe/src",
    "html/elements/img",
    "html/elements/img/src",
    "html/elements/input",
    "html/elements/input/type-image-formaction",
    "html/elements/input/type-image-src",
    "html/elements/input/type-submit-formaction",
    "html/elements/input/type-url-value",
    "html/elements/ins",
    "html/elements/ins/cite",
    "html/elements/kbd",
    "html/elements/keygen",
    "html/elements/label",
    "html/elements/link",
    "html/elements/link/href",
    "html/elements/map",
    "html/elements/mark",
    "html/elements/meta",
    "html/elements/noscript",
    "html/elements/object",
    "html/elements/object/data",
    "html/elements/ol",
    "html/elements/option",
    "html/elements/p",
    "html/elements/param",
    "html/elements/picture",
    "html/elements/pre",
    "html/elements/q",
    "html/elements/q/cite",
    "html/elements/ruby",
    "html/elements/s",
    "html/elements/samp",
    "html/elements/script",
    "html/elements/script/src",
    "html/elements/small",
    "html/elements/source",
    "html/elements/source/src",
    "html/elements/span",
    "html/elements/strong",
    "html/elements/style",
    "html/elements/sub",
    "html/elements/sup",
    "html/elements/table",
    "html/elements/table/integrity",
    "html/elements/time",
    "html/elements/title",
    "html/elements/track",
    "html/elements/track/src",
    "html/elements/u",
    "html/elements/ul",
    "html/elements/var",
    "html/elements/video",
    "html/elements/video/poster",
    "html/elements/video/src",
    "html/media-queries",
    "html/microdata",
    "html/microdata/itemid",
    "html/microdata/itemtype",
    "html/mime-types",
    "html/obsolete",
    "html/other",
    "html/parser",
    "select",
    "textarea",
    "xhtml/attributes/accesskey",
    "xhtml/attributes/data",
    "xhtml/attributes/spellcheck",
    "xhtml/elements/a",
    "xhtml/elements/address",
    "xhtml/elements/base",
    "xhtml/elements/blockquote",
    "xhtml/elements/code",
    "xhtml/elements/del",
    "xhtml/elements/dialog",
    "xhtml/elements/dl",
    "xhtml/elements/em",
    "xhtml/elements/embed",
    "xhtml/elements/figure",
    "xhtml/elements/footer",
    "xhtml/elements/header",
    "xhtml/elements/iframe",
    "xhtml/elements/img",
    "xhtml/elements/input",
    "xhtml/elements/ins",
    "xhtml/elements/keygen",
    "xhtml/elements/link",
    "xhtml/elements/map",
    "xhtml/elements/mark",
    "xhtml/elements/menu",
    "xhtml/elements/meter",
    "xhtml/elements/object",
    "xhtml/elements/ol",
    "xhtml/elements/p",
    "xhtml/elements/pre",
    "xhtml/elements/progress",
    "xhtml/elements/q",
    "xhtml/elements/ruby",
    "xhtml/elements/samp",
    "xhtml/elements/script",
    "xhtml/elements/span",
    "xhtml/elements/strong",
    "xhtml/elements/table",
    "xhtml/elements/time",
    "xhtml/elements/ul",
    "xhtml/other",
];

/// The rule family of one file path.
///
/// A file in a subdirectory belongs to that directory. A file named after a
/// sibling directory, such as `html/elements/a/href-isvalid.html`, belongs to
/// that sibling directory.
pub(super) fn family_of(area_root: &Path, rel: &str) -> String {
    let (dir, name) = rel.rsplit_once('/').unwrap_or(("", rel));
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    let base = ["-isvalid", "-novalid", "-haswarn", "-hasinfo"]
        .iter()
        .find_map(|suffix| stem.strip_suffix(suffix))
        .unwrap_or(stem);
    let candidate = if dir.is_empty() {
        base.to_owned()
    } else {
        format!("{dir}/{base}")
    };
    if !base.is_empty() && area_root.join(&candidate).is_dir() {
        return candidate;
    }
    if !base.is_empty() {
        let directory = area_root.join(dir);
        let mut best: Option<String> = None;
        if let Ok(entries) = std::fs::read_dir(&directory) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                    continue;
                };
                let matches = base
                    .strip_prefix(name)
                    .is_some_and(|rest| rest.starts_with('-'));
                if matches
                    && best
                        .as_deref()
                        .is_none_or(|current| name.len() > current.len())
                {
                    best = Some(name.to_owned());
                }
            }
        }
        if let Some(name) = best {
            return format!("{dir}/{name}");
        }
    }
    dir.to_owned()
}
