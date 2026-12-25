//! Source-level HTML syntax checks that the tree builder does not expose.
//!
//! The checks report the parse errors that the WPT documents expect for stray
//! end tags of void elements, self-closing syntax on non-void HTML elements,
//! unclosed elements at the end of file and a start tag in a table context.

/// The HTML void elements.
const VOID_ELEMENTS: &[&str] = &[
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source",
    "track", "wbr",
];

/// Elements whose end tag can be omitted at the end of file.
const OPTIONAL_END: &[&str] = &[
    "html", "head", "body", "p", "li", "dt", "dd", "option", "colgroup", "thead", "tbody", "tfoot",
    "tr", "td", "th", "rt", "rp",
];

/// Checks one source text and returns the syntax error messages.
pub(crate) fn check_source(source: &str) -> Vec<String> {
    let mut errors = Vec::new();
    let bytes = source.as_bytes();
    let mut stack: Vec<String> = Vec::new();
    let mut index = 0usize;
    let mut svg_depth = 0usize;
    let mut table_depth = 0usize;
    let mut cell_depth = 0usize;
    let mut seen_body = false;
    while index < bytes.len() {
        if bytes[index] != b'<' {
            index += 1;
            continue;
        }
        if source[index..].starts_with("<!--") {
            match source[index + 4..].find("-->") {
                Some(end) => index += 4 + end + 3,
                None => break,
            }
            continue;
        }
        if source[index..].starts_with("<!") || source[index..].starts_with("<?") {
            match source[index..].find('>') {
                Some(end) => index += end + 1,
                None => break,
            }
            continue;
        }
        let closing = bytes.get(index + 1) == Some(&b'/');
        let name_start = index + if closing { 2 } else { 1 };
        let mut name_end = name_start;
        while name_end < bytes.len()
            && (bytes[name_end].is_ascii_alphanumeric() || bytes[name_end] == b'-')
        {
            name_end += 1;
        }
        if name_end == name_start || !bytes[name_start].is_ascii_alphabetic() {
            index += 1;
            continue;
        }
        let name = source[name_start..name_end].to_ascii_lowercase();
        let (end, self_closing) = scan_tag_end(bytes, name_end);
        let next = (end + 1).min(bytes.len());
        if closing {
            if svg_depth > 0 {
                if name == "svg" {
                    svg_depth -= 1;
                }
                if svg_depth == 0 {
                    pop_matching(&mut stack, "svg");
                }
                index = next;
                continue;
            }
            if VOID_ELEMENTS.contains(&name.as_str()) {
                if name == "br" {
                    errors.push("End tag “br”.".to_owned());
                } else {
                    errors.push(format!("Stray end tag “{name}”."));
                }
            } else if name == "table" {
                table_depth = table_depth.saturating_sub(1);
                cell_depth = 0;
                pop_matching(&mut stack, &name);
            } else if matches!(name.as_str(), "td" | "th" | "caption") {
                cell_depth = cell_depth.saturating_sub(1);
                pop_matching(&mut stack, &name);
            } else if name == "p" && !stack.iter().any(|element| element == "p") {
                errors.push("No “p” element in scope but a “p” end tag seen.".to_owned());
            } else {
                pop_matching(&mut stack, &name);
            }
            index = next;
            continue;
        }
        if svg_depth > 0 || name == "svg" {
            if name == "svg" && !self_closing {
                svg_depth += 1;
                stack.push(name);
            }
            index = next;
            continue;
        }
        if name == "body" {
            seen_body = true;
        }
        if stack.iter().any(|element| element == "noscript")
            && !stack.iter().any(|element| element == "body")
            && name == "picture"
            && !seen_body
        {
            errors.push("Bad start tag in “picture” in “noscript” in “head”.".to_owned());
        }
        if table_depth > 0 && cell_depth == 0 && name == "input" {
            errors.push("Start tag “input” seen in “table”.".to_owned());
        }
        if name == "table" {
            table_depth += 1;
        }
        if matches!(name.as_str(), "td" | "th" | "caption") {
            cell_depth += 1;
        }
        if self_closing
            && !VOID_ELEMENTS.contains(&name.as_str())
            && !OPTIONAL_END.contains(&name.as_str())
            && name != "script"
            && name != "template"
            && name != "head"
            && name != "body"
            && name != "html"
        {
            errors.push(
                "Self-closing syntax (“/>”) used on a non-void HTML element. Ignoring the slash and treating as a start tag."
                    .to_owned(),
            );
        }
        if matches!(
            name.as_str(),
            "address"
                | "article"
                | "aside"
                | "blockquote"
                | "details"
                | "dialog"
                | "div"
                | "dl"
                | "dt"
                | "dd"
                | "fieldset"
                | "figcaption"
                | "figure"
                | "footer"
                | "form"
                | "h1"
                | "h2"
                | "h3"
                | "h4"
                | "h5"
                | "h6"
                | "header"
                | "hgroup"
                | "hr"
                | "main"
                | "menu"
                | "nav"
                | "ol"
                | "p"
                | "pre"
                | "search"
                | "section"
                | "table"
                | "ul"
        ) {
            if let Some(pos) = stack.iter().rposition(|element| element == "p") {
                if pos + 1 != stack.len() && name != "hr" {
                    errors.push("End tag “p” implied, but there were open elements.".to_owned());
                }
                stack.truncate(pos);
            }
        }
        if !VOID_ELEMENTS.contains(&name.as_str()) {
            stack.push(name.clone());
        }
        if matches!(
            name.as_str(),
            "script" | "style" | "textarea" | "title" | "xmp" | "iframe" | "noembed" | "noframes"
        ) {
            let closing = format!("</{name}");
            let lower = source[next..].to_ascii_lowercase();
            if let Some(pos) = lower.find(&closing) {
                index = next + pos;
            } else {
                index = bytes.len();
            }
            continue;
        }
        index = next;
    }
    let open_non_optional = stack
        .iter()
        .any(|name| !OPTIONAL_END.contains(&name.as_str()));
    if open_non_optional {
        errors.push("End of file seen and there were open elements.".to_owned());
    }
    errors
}

/// Removes the matching open element and the elements above it.
fn pop_matching(stack: &mut Vec<String>, name: &str) {
    if let Some(pos) = stack.iter().rposition(|element| element == name) {
        stack.truncate(pos);
    }
}

/// Finds the `>` that ends a start tag and reports self-closing syntax.
fn scan_tag_end(bytes: &[u8], mut index: usize) -> (usize, bool) {
    let len = bytes.len();
    loop {
        while index < len && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        if index >= len {
            return (len, false);
        }
        if bytes[index] == b'>' {
            return (index, false);
        }
        if bytes[index] == b'/' {
            if bytes.get(index + 1) == Some(&b'>') {
                return (index + 1, true);
            }
            index += 1;
            continue;
        }
        while index < len
            && !bytes[index].is_ascii_whitespace()
            && !matches!(bytes[index], b'=' | b'>' | b'/')
        {
            index += 1;
        }
        while index < len && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        if bytes.get(index) == Some(&b'=') {
            index += 1;
            while index < len && bytes[index].is_ascii_whitespace() {
                index += 1;
            }
            if index < len && (bytes[index] == b'"' || bytes[index] == b'\'') {
                let quote = bytes[index];
                index += 1;
                while index < len && bytes[index] != quote {
                    index += 1;
                }
                if index < len {
                    index += 1;
                }
            } else {
                while index < len && !bytes[index].is_ascii_whitespace() && bytes[index] != b'>' {
                    index += 1;
                }
            }
        }
    }
}
