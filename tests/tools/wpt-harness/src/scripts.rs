//! Extraction of the scripts of one test document, in document order.

/// One script element of a test document.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum PageScript {
    /// An inline script body.
    Inline(String),
    /// An external script, named by its suite-relative path.
    External(String),
    /// A script whose `src` the harness cannot serve.
    Unresolved(String),
}

/// The scripts of a document and its module flag.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Extraction {
    /// Scripts in document order.
    pub(crate) scripts: Vec<PageScript>,
    /// Whether a script element asks for module loading.
    pub(crate) module: bool,
    /// The `src` values of the `img` elements, in document order.
    pub(crate) images: Vec<String>,
}

/// Extracts the scripts of `html`, relative to `test_path`.
pub(crate) fn extract(html: &str, test_path: &str) -> Extraction {
    let document = zip_dom::parse_document(html);
    scripts_of(&document, test_path)
}

/// Extracts the scripts of an XML document, relative to `test_path`.
///
/// An XML test writes its scripts as elements of a namespace, so the element
/// may carry a prefix, and an inline body may sit in a CDATA section. The XML
/// parse resolves both, so the walk is the same as for HTML; an escaped `<`
/// in an inline body is already the character the script needs.
pub(crate) fn extract_xml(document: &zip_dom::Document, test_path: &str) -> Extraction {
    scripts_of(document, test_path)
}

/// Walks a parsed document and collects its scripts in document order.
fn scripts_of(document: &zip_dom::Document, test_path: &str) -> Extraction {
    let mut extraction = Extraction::default();
    let mut stack = vec![document.root()];
    while let Some(current) = stack.pop() {
        if document.element_name(current) == Some("script") {
            if document
                .attribute(current, "type")
                .is_some_and(|value| value.eq_ignore_ascii_case("module"))
            {
                extraction.module = true;
            }
            match document.attribute(current, "src") {
                Some(source) => match resolve(test_path, source) {
                    Some(path) => {
                        // Keep the query of a script URL: `testdriver.js` reads
                        // its `?feature=` list from `document.currentScript.src`.
                        let path = match source.split_once('?') {
                            Some((_, query)) => format!("{path}?{query}"),
                            None => path,
                        };
                        extraction.scripts.push(PageScript::External(path));
                    }
                    None => extraction
                        .scripts
                        .push(PageScript::Unresolved(source.to_owned())),
                },
                None => extraction.scripts.push(PageScript::Inline(
                    document.text_content(current).unwrap_or_default(),
                )),
            }
        } else if document.element_name(current) == Some("img")
            && let Some(source) = document.attribute(current, "src")
            && !source.trim().is_empty()
        {
            extraction.images.push(source.to_owned());
        }
        if let Some(node) = document.node(current) {
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
    }
    extraction
}

/// One script-only test (`NAME.any.js` or `NAME.window.js`) as a document.
///
/// The WPT server builds this document for such a file: it loads
/// `testharness.js`, then the scripts its `META: script=` lines name, then the
/// test itself. `skip` carries a reason when the file cannot run as a window
/// document here.
pub(crate) struct ScriptTest {
    /// The wrapper document.
    pub(crate) html: String,
    /// Why the file cannot run, when it cannot.
    pub(crate) skip: Option<&'static str>,
    /// The query variants the file declares with `META: variant=`.
    pub(crate) variants: Vec<String>,
}

/// Builds the wrapper document of one script-only test.
///
/// The document follows the WPT server: a `.any.js` gets the `self.GLOBAL`
/// object of a window run, a `.window.js` does not, both get the metadata of
/// their `META:` lines, and the test itself runs last, after `#log` exists.
pub(crate) fn wrap_script_test(path: &str, source: &str) -> ScriptTest {
    let mut globals: Vec<&str> = Vec::new();
    let mut scripts: Vec<&str> = Vec::new();
    let mut title: Option<&str> = None;
    let mut long_timeout = false;
    let mut variants: Vec<String> = Vec::new();
    for line in source.lines() {
        let Some(comment) = line.strip_prefix("//") else {
            continue;
        };
        let Some(meta) = comment.trim_start().strip_prefix("META:") else {
            continue;
        };
        let meta = meta.trim();
        if let Some(value) = meta.strip_prefix("global=") {
            globals.extend(
                value
                    .split(',')
                    .map(str::trim)
                    .filter(|global| !global.is_empty()),
            );
        } else if let Some(value) = meta.strip_prefix("script=") {
            let value = value.trim();
            if !value.is_empty() {
                scripts.push(value);
            }
        } else if let Some(value) = meta.strip_prefix("title=") {
            let value = value.trim();
            if !value.is_empty() {
                title = Some(value);
            }
        } else if let Some(value) = meta.strip_prefix("timeout=") {
            long_timeout = value.trim() == "long";
        } else if let Some(value) = meta.strip_prefix("variant=") {
            let value = value.trim();
            if value.starts_with('?') {
                variants.push(value.to_owned());
            }
        }
    }
    let any = path.ends_with(".any.js");
    let module = globals.contains(&"window-module");
    let skip = if any
        && !globals.is_empty()
        && !globals.contains(&"window")
        && !globals.contains(&"window-module")
    {
        Some("runs only in a worker")
    } else {
        None
    };
    let mut html = String::from("<!doctype html>\n<meta charset=utf-8>\n");
    if let Some(title) = title {
        html.push_str(&format!("<title>{}</title>\n", attribute(title)));
    }
    if long_timeout {
        html.push_str("<meta name=\"timeout\" content=\"long\">\n");
    }
    if any {
        // A `.any.js` file runs against one global; the window one says so, and
        // a test reads it through `self.GLOBAL.isWorker()`.
        html.push_str(
            "<script>\nself.GLOBAL = {\n  isWindow: function() { return true; },\n  isWorker: function() { return false; },\n  isShadowRealm: function() { return false; },\n};\n</script>\n",
        );
    }
    html.push_str("<script src=\"/resources/testharness.js\"></script>\n");
    html.push_str("<script src=\"/resources/testharnessreport.js\"></script>\n");
    for script in &scripts {
        html.push_str(&format!(
            "<script src=\"{}\"></script>\n",
            attribute(script)
        ));
    }
    html.push_str("<div id=log></div>\n");
    if module {
        html.push_str(&format!(
            "<script type=\"module\" src=\"/{}\"></script>\n",
            attribute(path)
        ));
    } else {
        html.push_str(&format!("<script src=\"/{}\"></script>\n", attribute(path)));
    }
    ScriptTest {
        html,
        skip,
        variants,
    }
}

/// Escapes `value` for a double-quoted HTML attribute.
fn attribute(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for character in value.chars() {
        match character {
            '&' => out.push_str("&amp;"),
            '"' => out.push_str("&quot;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            character => out.push(character),
        }
    }
    out
}

/// Resolves a script `src` to a suite-relative path.
///
/// Returns `None` for an absolute URL or a `data:` URL, which the loopback
/// server cannot answer.
pub(crate) fn resolve(test_path: &str, source: &str) -> Option<String> {
    let source = source.split(['?', '#']).next().unwrap_or(source).trim();
    let owned;
    let source = if let Some((scheme, rest)) = source.split_once("://") {
        if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
            return None;
        }
        let (authority, path) = match rest.find('/') {
            Some(index) => (&rest[..index], &rest[index..]),
            None => (rest, ""),
        };
        let host = if authority.starts_with('[') {
            authority
                .split_once(']')
                .map_or(authority, |(host, _)| host.trim_start_matches('['))
        } else {
            authority.split(':').next().unwrap_or(authority)
        };
        let host = host.to_ascii_lowercase();
        let suite_host = host == "web-platform.test"
            || host.ends_with(".web-platform.test")
            || host == "localhost"
            || host == "127.0.0.1";
        if !suite_host || path.is_empty() {
            return None;
        }
        owned = path.to_owned();
        owned.as_str()
    } else {
        if source.is_empty()
            || source.starts_with("//")
            || source.starts_with("data:")
            || source.starts_with("blob:")
            || source.contains("://")
        {
            return None;
        }
        source
    };
    let mut segments: Vec<&str> = if source.starts_with('/') {
        Vec::new()
    } else {
        let mut base: Vec<&str> = test_path.split('/').collect();
        base.pop();
        base
    };
    for segment in source.trim_start_matches('/').split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop();
            }
            other => segments.push(other),
        }
    }
    if segments.is_empty() {
        return None;
    }
    Some(segments.join("/"))
}
