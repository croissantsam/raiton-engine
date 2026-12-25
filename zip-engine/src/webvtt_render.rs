//! WebVTT rendering preparation for one private document copy.
//!
//! The active cues arrive from the script realm as plain values. This module
//! turns them into synthetic cue boxes inside each `video` element and rewrites
//! the page and track `STYLE` rules from `::cue` selectors to rules that match
//! those boxes. Layout and paint then work on ordinary DOM boxes.

use zip_css::parse_stylesheet;
use zip_dom::{Document, Namespace, NodeId};
use zip_js::{WebVttCue, WebVttNodeKind, WebVttNumber, WebVttSnapshot};

const DEFAULT_CUE_CSS: &str = r#"video {
  display: inline-block;
  position: relative;
}
.zip-cue {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  color: rgb(255, 255, 255);
  background-color: transparent;
  font-family: sans-serif;
  font-size: 9px;
  line-height: 1;
  text-align: center;
  white-space: pre-line;
  overflow-wrap: break-word;
  text-wrap: balance;
  unicode-bidi: plaintext;
  writing-mode: horizontal-tb;
}
.zip-cue > .zip-cue-bg {
  background-color: rgba(0, 0, 0, 0.8);
}
"#;

/// Adds synthetic cue boxes and their styles to a document copy.
pub(crate) fn decorate(document: &mut Document, snapshot: &WebVttSnapshot) {
    if snapshot.cues.is_empty() {
        return;
    }
    transform_document_styles(document);
    insert_default_style(document);
    insert_track_styles(document, snapshot);
    let mut index = 0usize;
    while index < snapshot.cues.len() {
        let cue = &snapshot.cues[index];
        let mut end = index + 1;
        while end < snapshot.cues.len() && snapshot.cues[end].video == cue.video {
            end += 1;
        }
        let Some(video) = NodeId::from_raw(cue.video) else {
            index = end;
            continue;
        };
        if document
            .node(video)
            .and_then(|node| node.as_element())
            .is_none_or(|element| !element.name().eq_ignore_ascii_case("video"))
        {
            index = end;
            continue;
        }
        size_video_from_attributes(document, video);
        let mut auto_slot = 0usize;
        let mut line_slots: std::collections::HashMap<String, usize> =
            std::collections::HashMap::new();
        for cue in &snapshot.cues[index..end] {
            let slot = if cue.region.is_none() && cue.vertical.is_empty() {
                if cue.snap_to_lines && matches!(cue.line, WebVttNumber::Auto) {
                    let slot = auto_slot;
                    auto_slot += 1;
                    slot
                } else {
                    let key = format!("{}:{:?}:{}", cue.vertical, cue.line, cue.snap_to_lines);
                    let entry = line_slots.entry(key).or_insert(0);
                    let slot = *entry;
                    *entry += 1;
                    slot
                }
            } else {
                0
            };
            insert_cue(document, video, cue, slot);
        }
        index = end;
    }
}

/// Rebuilds the style text of each `<style>` element in the document.
fn transform_document_styles(document: &mut Document) {
    let mut styles = Vec::new();
    collect_styles(document, document.root(), &mut styles);
    for (node, text) in styles {
        if !text.to_ascii_lowercase().contains("::cue") {
            continue;
        }
        let rewritten = transform_css(&text, None);
        let _ = document.set_character_data(node, &rewritten);
    }
}

fn collect_styles(document: &Document, node: NodeId, out: &mut Vec<(NodeId, String)>) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(element) = current.as_element()
        && element.name().eq_ignore_ascii_case("style")
        && let Some(text) = document.text_content(node)
    {
        if let Some(text_node) = current.children().first().copied() {
            out.push((text_node, text));
        }
        return;
    }
    for child in current.children() {
        collect_styles(document, *child, out);
    }
}

fn insert_default_style(document: &mut Document) {
    let root = document.root();
    let parent = find_element(document, root, "head")
        .or_else(|| find_element(document, root, "html"))
        .unwrap_or(root);
    let style = document.create_element("style");
    let _ = document.set_attribute(style, "data-zip-webvtt", "default");
    let _ = document.append_text(style, DEFAULT_CUE_CSS);
    let first = document
        .node(parent)
        .and_then(|node| node.children().first().copied());
    if let Some(reference) = first {
        let _ = document.insert_before(parent, style, Some(reference));
    } else {
        let _ = document.append_child(parent, style);
    }
}

/// Applies the HTML `width` and `height` attributes of `video` as CSS size.
fn size_video_from_attributes(document: &mut Document, video: NodeId) {
    let Some(element) = document.node(video).and_then(|node| node.as_element()) else {
        return;
    };
    let attribute = |name: &str| {
        element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
            .map(|attribute| attribute.value().trim().to_owned())
    };
    let width = attribute("width");
    let height = attribute("height");
    if width.is_none() && height.is_none() {
        return;
    }
    let mut style = attribute("style").unwrap_or_default();
    let lower = style.to_ascii_lowercase();
    if let Some(width) = width
        && !lower.contains("width:")
    {
        if !style.is_empty() && !style.ends_with(';') {
            style.push(';');
        }
        style.push_str(&format!("width:{width}px;"));
    }
    if let Some(height) = height
        && !lower.contains("height:")
    {
        if !style.is_empty() && !style.ends_with(';') {
            style.push(';');
        }
        style.push_str(&format!("height:{height}px;"));
    }
    let _ = document.set_attribute(video, "style", &style);
}

fn find_element(document: &Document, node: NodeId, name: &str) -> Option<NodeId> {
    let current = document.node(node)?;
    if let Some(element) = current.as_element()
        && element.name().eq_ignore_ascii_case(name)
    {
        return Some(node);
    }
    for child in current.children() {
        if let Some(found) = find_element(document, *child, name) {
            return Some(found);
        }
    }
    None
}

fn insert_track_styles(document: &mut Document, snapshot: &WebVttSnapshot) {
    if snapshot.styles.is_empty() {
        return;
    }
    let root = document.root();
    let parent = find_element(document, root, "head")
        .or_else(|| find_element(document, root, "html"))
        .unwrap_or(root);
    for style in &snapshot.styles {
        let scope = format!(".zip-vtt-{}-{}", style.video, style.track);
        let rewritten = transform_css(&style.css, Some(&scope));
        if rewritten.trim().is_empty() {
            continue;
        }
        let node = document.create_element("style");
        let _ = document.set_attribute(node, "data-zip-webvtt", "track");
        let _ = document.append_text(node, &rewritten);
        let _ = document.append_child(parent, node);
    }
}

fn insert_cue(document: &mut Document, video: NodeId, cue: &WebVttCue, auto_slot: usize) {
    let root = document.create_element("div");
    let classes = format!("zip-cue zip-vtt-{}-{}", cue.video, cue.track);
    let _ = document.set_attribute(root, "class", &classes);
    if !cue.id.is_empty() {
        let _ = document.set_attribute(root, "id", &cue.id);
    }
    let style = cue_style(cue, auto_slot);
    if style == "display:none;" {
        return;
    }
    let _ = document.set_attribute(root, "style", &style);
    let background = document.create_element("span");
    let _ = document.set_attribute(background, "class", "zip-cue-bg");
    let _ = document.append_child(root, background);
    let mut stack: Vec<NodeId> = vec![background];
    for node in &cue.nodes {
        while stack.len() > node.depth + 1 {
            stack.pop();
        }
        let Some(parent) = stack.last().copied() else {
            break;
        };
        match &node.kind {
            WebVttNodeKind::Text(text) => {
                if !text.is_empty() {
                    let text_node = document.create_text(text);
                    let _ = document.append_child(parent, text_node);
                }
            }
            WebVttNodeKind::Element {
                tag,
                classes,
                title,
                lang,
            } => {
                let tag = match tag.as_str() {
                    "b" | "i" | "u" | "ruby" | "rt" => tag.as_str(),
                    _ => "span",
                };
                let element = document.create_element_in(Namespace::Html, tag);
                if !classes.is_empty() {
                    let _ = document.set_attribute(element, "class", classes);
                }
                if !title.is_empty() {
                    let _ = document.set_attribute(element, "title", title);
                }
                if !lang.is_empty() {
                    let _ = document.set_attribute(element, "lang", lang);
                }
                let _ = document.append_child(parent, element);
                stack.push(element);
            }
        }
    }
    let _ = document.append_child(video, root);
}

fn cue_style(cue: &WebVttCue, auto_slot: usize) -> String {
    let align = match cue.align.as_str() {
        "start" => "start",
        "end" => "end",
        "left" => "left",
        "right" => "right",
        _ => "center",
    };
    if let Some(region) = &cue.region {
        let width = region.width.clamp(0.0, 100.0);
        let left = region.viewport_anchor_x - width * region.region_anchor_x / 100.0;
        let right = 100.0 - left - width;
        let height = region.lines.max(0.0) * 5.0;
        let top = region.viewport_anchor_y - height * region.region_anchor_y / 100.0;
        let bottom_edge = top + height;
        if top < 0.0 || bottom_edge > 100.0 {
            return String::from("display:none;");
        }
        let bottom = 100.0 - bottom_edge;
        return format!(
            "position:absolute;left:{left:.4}%;right:{right:.4}%;width:auto;top:auto;bottom:{bottom:.4}%;text-align:{align};text-wrap:wrap;white-space:normal;overflow-wrap:normal;"
        );
    }
    let mut style = String::from("position:absolute;");
    let (left, width) = cue_box_horizontal(cue);
    style.push_str(&format!("left:{left:.4}%;width:{width:.4}%;right:auto;"));
    if cue.vertical.is_empty() {
        style.push_str(&format!("text-align:{align};"));
        match cue.line {
            WebVttNumber::Auto => {
                style.push_str(&format!("top:auto;bottom:{auto_slot}em;"));
            }
            WebVttNumber::Number(value) if cue.snap_to_lines => {
                if value < 0.0 {
                    let bottom = -value - 1.0 + auto_slot as f64;
                    style.push_str(&format!("top:auto;bottom:{bottom}em;"));
                } else {
                    let top = (value + auto_slot as f64) * 5.0;
                    style.push_str(&format!("top:{top:.4}%;bottom:auto;"));
                }
            }
            WebVttNumber::Number(value) => {
                let top = value + auto_slot as f64 * 5.0;
                style.push_str(&format!("top:{top:.4}%;bottom:auto;"));
            }
        }
    } else {
        style.push_str("writing-mode:vertical-rl;");
    }
    style
}

fn cue_box_horizontal(cue: &WebVttCue) -> (f64, f64) {
    let position = match cue.position {
        WebVttNumber::Number(value) => value,
        WebVttNumber::Auto => 50.0,
    }
    .clamp(0.0, 100.0);
    let mut size = cue.size.clamp(0.0, 100.0);
    let anchor = match cue.position_align.as_str() {
        "line-left" => 0,
        "line-right" => 2,
        "center" => 1,
        _ => match cue.align.as_str() {
            "start" => 0,
            "end" => 2,
            _ => 1,
        },
    };
    let available = match anchor {
        0 => (100.0 - position).max(0.0),
        2 => position.max(0.0),
        _ => 2.0 * position.min(100.0 - position),
    };
    size = size.min(available);
    let left = match anchor {
        0 => position,
        2 => position - size,
        _ => position - size / 2.0,
    };
    (left.clamp(0.0, 100.0), size)
}

/// Rewrites the `::cue` rules of one stylesheet text.
fn transform_css(input: &str, scope: Option<&str>) -> String {
    let Ok(sheet) = parse_stylesheet(input) else {
        return String::new();
    };
    let mut out = String::new();
    let mut rules: Vec<(usize, RuleRef<'_>)> = Vec::new();
    for rule in sheet.rules() {
        rules.push((rule.order(), RuleRef::Rule(rule)));
    }
    for rule in sheet.at_rules() {
        rules.push((rule.order(), RuleRef::AtRule(rule)));
    }
    rules.sort_by_key(|(order, _)| *order);
    for (_, rule) in rules {
        match rule {
            RuleRef::Rule(rule) => {
                let prelude = rule.prelude();
                if !prelude.to_ascii_lowercase().contains("::cue") {
                    out.push_str(prelude);
                    out.push('{');
                    write_declarations(&mut out, rule.declarations().iter());
                    out.push_str("}\n");
                    continue;
                }
                for selector in split_top_level(prelude) {
                    if let Some(rewritten) = rewrite_selector(selector.trim(), scope) {
                        for (target, part) in rewritten {
                            out.push_str(&target);
                            out.push('{');
                            let mut outline_width: Option<String> = None;
                            let mut outline_style: Option<String> = None;
                            let mut outline_color: Option<String> = None;
                            for declaration in rule.declarations() {
                                let name = declaration.name().to_ascii_lowercase();
                                if !is_allowed_cue_property(&name) {
                                    continue;
                                }
                                if part == TargetPart::Nested && name.starts_with("outline") {
                                    let value = declaration.value().trim().to_owned();
                                    match name.as_str() {
                                        "outline" => {
                                            for token in value.split_whitespace() {
                                                let lower = token.to_ascii_lowercase();
                                                if is_outline_style(&lower) {
                                                    outline_style = Some(token.to_owned());
                                                } else if matches!(
                                                    lower.as_str(),
                                                    "thin" | "medium" | "thick"
                                                ) || (lower
                                                    .starts_with(|ch: char| ch.is_ascii_digit())
                                                    && lower.chars().any(|ch| ch.is_ascii_digit()))
                                                {
                                                    outline_width = Some(token.to_owned());
                                                } else {
                                                    outline_color = Some(token.to_owned());
                                                }
                                            }
                                        }
                                        "outline-width" => outline_width = Some(value),
                                        "outline-style" => outline_style = Some(value),
                                        "outline-color" => outline_color = Some(value),
                                        _ => {}
                                    }
                                    continue;
                                }
                                let is_background = name.starts_with("background");
                                let include = match part {
                                    TargetPart::Root => !is_background,
                                    TargetPart::Background => is_background,
                                    TargetPart::Nested => true,
                                };
                                if include {
                                    out.push_str(declaration.name());
                                    out.push(':');
                                    out.push_str(declaration.value());
                                    if declaration.is_important() {
                                        out.push_str(" !important");
                                    }
                                    out.push(';');
                                }
                            }
                            if part == TargetPart::Nested
                                && let (Some(width), Some(style), Some(color)) =
                                    (&outline_width, &outline_style, &outline_color)
                                && !style.eq_ignore_ascii_case("none")
                            {
                                out.push_str(&format!(
                                    "margin-left:-{width};margin-right:-{width};border:{width} {style} {color};border-bottom:none;"
                                ));
                            }
                            out.push_str("}\n");
                        }
                    }
                }
            }
            RuleRef::AtRule(rule) => {
                let name = rule.name();
                out.push('@');
                out.push_str(name);
                if !rule.prelude().is_empty() {
                    out.push(' ');
                    out.push_str(rule.prelude());
                }
                if let Some(block) = rule.block() {
                    out.push('{');
                    if matches!(
                        name.to_ascii_lowercase().as_str(),
                        "media" | "supports" | "layer" | "container"
                    ) && block.to_ascii_lowercase().contains("::cue")
                    {
                        out.push_str(&transform_css(block, scope));
                    } else {
                        out.push_str(block);
                    }
                    out.push('}');
                } else {
                    out.push(';');
                }
                out.push('\n');
            }
        }
    }
    out
}

/// Which synthetic box receives one rewritten declaration group.
#[derive(Clone, Copy, PartialEq, Eq)]
enum TargetPart {
    /// The cue root box, without background declarations.
    Root,
    /// The cue background box, with background declarations only.
    Background,
    /// A nested cue object, with every declaration.
    Nested,
}

fn is_outline_style(value: &str) -> bool {
    matches!(
        value,
        "none"
            | "hidden"
            | "dotted"
            | "dashed"
            | "solid"
            | "double"
            | "groove"
            | "ridge"
            | "inset"
            | "outset"
            | "auto"
    )
}

/// Reports whether `::cue` accepts this CSS property.
fn is_allowed_cue_property(name: &str) -> bool {
    name.starts_with("background")
        || name.starts_with("font")
        || name.starts_with("outline")
        || name.starts_with("text-decoration")
        || matches!(
            name,
            "color"
                | "opacity"
                | "visibility"
                | "text-shadow"
                | "white-space"
                | "text-combine-upright"
                | "ruby-position"
                | "text-wrap"
                | "line-height"
        )
}

enum RuleRef<'a> {
    Rule(&'a zip_css::QualifiedRule<'a>),
    AtRule(&'a zip_css::AtRule<'a>),
}

fn write_declarations<'a>(
    out: &mut String,
    declarations: impl Iterator<Item = &'a zip_css::Declaration<'a>>,
) {
    for declaration in declarations {
        out.push_str(declaration.name());
        out.push(':');
        out.push_str(declaration.value());
        if declaration.is_important() {
            out.push_str(" !important");
        }
        out.push(';');
    }
}

/// Splits a selector list on top-level commas.
fn split_top_level(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0i32;
    let mut start = 0usize;
    let mut quote: Option<char> = None;
    for (index, ch) in text.char_indices() {
        if let Some(current) = quote {
            if ch == current {
                quote = None;
            }
            continue;
        }
        match ch {
            '\'' | '"' => quote = Some(ch),
            '(' | '[' => depth += 1,
            ')' | ']' => depth -= 1,
            ',' if depth == 0 => {
                parts.push(&text[start..index]);
                start = index + 1;
            }
            _ => {}
        }
    }
    parts.push(&text[start..]);
    parts
}

/// Returns the target selectors and whether they carry background declarations.
fn rewrite_selector(selector: &str, scope: Option<&str>) -> Option<Vec<(String, TargetPart)>> {
    let lower = selector.to_ascii_lowercase();
    let position = lower.find("::cue")?;
    let (name_end, is_region) = if lower[position..].starts_with("::cue-region") {
        (position + "::cue-region".len(), true)
    } else {
        (position + "::cue".len(), false)
    };
    let base = selector[..position].trim();
    let mut rest = selector[name_end..].trim();
    let mut argument = "";
    let functional = rest.starts_with('(');
    if functional {
        let mut depth = 0i32;
        let mut close = None;
        for (offset, ch) in rest.char_indices() {
            match ch {
                '(' => depth += 1,
                ')' => {
                    depth -= 1;
                    if depth == 0 {
                        close = Some(offset);
                        break;
                    }
                }
                _ => {}
            }
        }
        let end = close?;
        argument = rest[1..end].trim();
        rest = rest[end + 1..].trim();
    }
    if !rest.is_empty() {
        return None;
    }
    let root_class = match (scope, is_region) {
        (Some(scope), false) => format!("zip-cue{scope}"),
        (Some(scope), true) => format!("zip-cue{scope}"),
        (None, _) => "zip-cue".to_owned(),
    };
    let root_selector = if base.is_empty() {
        format!(".{root_class}")
    } else {
        format!("{base} .{root_class}")
    };
    let normalized = strip_namespaces(argument);
    let root_arg = normalized == "*" || normalized == ":root";
    if is_region {
        return Some(vec![(
            format!("{root_selector} .zip-region"),
            TargetPart::Nested,
        )]);
    }
    if functional && argument.is_empty() {
        return Some(vec![(".zip-cue-never".to_owned(), TargetPart::Root)]);
    }
    let id_root = functional
        && normalized.starts_with('#')
        && !normalized.contains([' ', '>', '+', '~', ':']);
    if !functional || root_arg || id_root {
        let target = if id_root {
            format!("{root_selector}{normalized}")
        } else {
            root_selector
        };
        let background_selector = format!("{target} > .zip-cue-bg");
        return Some(vec![
            (target, TargetPart::Root),
            (background_selector, TargetPart::Background),
        ]);
    }
    let nested = map_argument(&normalized);
    let selector = format!(".{root_class} > .zip-cue-bg {nested}");
    Some(vec![(selector, TargetPart::Nested)])
}

/// Removes namespace prefixes such as `*|` and `|` from type selectors.
fn strip_namespaces(argument: &str) -> String {
    let mut out = String::new();
    let chars: Vec<char> = argument.chars().collect();
    let mut index = 0usize;
    while index < chars.len() {
        if chars[index] == '|' {
            if out.ends_with('*') {
                let previous = out.chars().rev().nth(1);
                if previous.is_none_or(|ch| !ch.is_ascii_alphanumeric() && ch != '_' && ch != '-') {
                    out.pop();
                }
            }
            index += 1;
            continue;
        }
        out.push(chars[index]);
        index += 1;
    }
    out
}

/// Maps a `::cue(...)` selector argument onto the synthetic cue tree.
fn map_argument(argument: &str) -> String {
    let mut out = String::new();
    let chars: Vec<char> = argument.chars().collect();
    let mut index = 0usize;
    let mut bracket = 0i32;
    while index < chars.len() {
        let ch = chars[index];
        if ch == '[' {
            bracket += 1;
            if argument[index..].starts_with("[voice") {
                out.push_str("[title");
                index += "[voice".len();
                continue;
            }
            out.push(ch);
            index += 1;
            continue;
        }
        if ch == ']' {
            bracket -= 1;
            out.push(ch);
            index += 1;
            continue;
        }
        if bracket == 0 && (ch.is_ascii_alphabetic() || ch == '-') {
            let start = index;
            while index < chars.len()
                && (chars[index].is_ascii_alphanumeric() || chars[index] == '-')
            {
                index += 1;
            }
            let word: String = chars[start..index].iter().collect();
            let previous = if start == 0 {
                None
            } else {
                Some(chars[start - 1])
            };
            if matches!(previous, Some('.') | Some('#') | Some(':')) {
                out.push_str(&word);
            } else {
                let mapped = match word.to_ascii_lowercase().as_str() {
                    "c" | "v" | "lang" => "span",
                    _ => word.as_str(),
                };
                out.push_str(mapped);
            }
            continue;
        }
        out.push(ch);
        index += 1;
    }
    out
}
