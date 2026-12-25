//! Rewrites the stylesheet links and imports of one page's HTML.

use std::borrow::Cow;
use std::path::{Path, PathBuf};

use super::css::{Media, media_list, read_sheet, style_block};

/// Expands `<tag ... />` into `<tag ...></tag>` for non-void XHTML elements.
///
/// The engine parses HTML, where a self-closing flag has no effect on a
/// non-void element. An XML page means the element is empty, so explicit end
/// tags keep the following siblings outside it. Comments, CDATA, scripts,
/// styles and quoted attribute values stay untouched.
pub(crate) fn xhtml_self_closing<'a>(page_path: &str, html: &'a str) -> Cow<'a, str> {
    if !(page_path.ends_with(".xht") || page_path.ends_with(".xhtml")) {
        return Cow::Borrowed(html);
    }
    let mut out = String::with_capacity(html.len());
    let mut pos = 0;
    let mut changed = false;
    while let Some(offset) = html[pos..].find('<') {
        let at = pos + offset;
        out.push_str(&html[pos..at]);
        let rest = &html[at..];
        if rest.starts_with("<!--") {
            let end = rest.find("-->").map_or(html.len(), |close| at + close + 3);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }
        if rest.starts_with("<![CDATA[") {
            let end = rest.find("]]>").map_or(html.len(), |close| at + close + 3);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }
        if rest.starts_with("<?") {
            let end = rest.find("?>").map_or(html.len(), |close| at + close + 2);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }
        let Some((name, end)) = tag(rest) else {
            out.push('<');
            pos = at + 1;
            continue;
        };
        let element = &rest[..end];
        let self_closing = element.trim_end().ends_with("/>");
        let raw = ["script", "style", "textarea", "title"]
            .iter()
            .any(|raw| name.eq_ignore_ascii_case(raw));
        if self_closing && !is_void(name) {
            let trimmed = element.trim_end();
            let open = &trimmed[..trimmed.len() - 2];
            out.push_str(open.trim_end());
            out.push('>');
            out.push_str("</");
            out.push_str(name);
            out.push('>');
            changed = true;
            pos = at + end;
            continue;
        }
        if raw {
            let end = closing(html, at, name);
            let block = &html[at..end];
            if name.eq_ignore_ascii_case("script") || name.eq_ignore_ascii_case("style") {
                if let Some(stripped) = strip_cdata(block) {
                    out.push_str(&stripped);
                    changed = true;
                } else {
                    out.push_str(block);
                }
            } else {
                out.push_str(block);
            }
            pos = end;
            continue;
        }
        out.push_str(element);
        pos = at + end;
    }
    out.push_str(html.get(pos..).unwrap_or_default());
    if changed {
        Cow::Owned(out)
    } else {
        Cow::Borrowed(html)
    }
}

/// Returns true for an HTML void element, which never has an end tag.
fn is_void(name: &str) -> bool {
    [
        "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param",
        "source", "track", "wbr",
    ]
    .iter()
    .any(|void| name.eq_ignore_ascii_case(void))
}

/// Replaces every local stylesheet link of `html` with its content.
///
/// `page_path` is the case path relative to the suite root, so a relative href
/// resolves against the directory of the page, as it does in a browser. When
/// `xml` is true the page is an SVG document parsed with the XML parser, so the
/// content of an inserted `style` element is wrapped in a CDATA section and a
/// `<` or `&` in the CSS stays text.
pub(crate) fn inline_stylesheets(suite: &Path, page_path: &str, html: &str, xml: bool) -> String {
    let base = Path::new(page_path)
        .parent()
        .map_or_else(|| suite.to_path_buf(), |directory| suite.join(directory));
    rewrite(suite, &base, html, xml, &mut Vec::new())
}

/// Rewrites the stylesheet links of one document, outside comments, scripts
/// and style blocks, and then the imports of each style block.
fn rewrite(suite: &Path, base: &Path, html: &str, xml: bool, stack: &mut Vec<PathBuf>) -> String {
    let mut out = String::with_capacity(html.len());
    let mut pos = 0;
    while let Some(offset) = html[pos..].find('<') {
        let at = pos + offset;
        out.push_str(&html[pos..at]);
        let rest = &html[at..];

        if rest.starts_with("<!--") {
            let end = html[at..]
                .find("-->")
                .map_or(html.len(), |close| at + close + 3);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }

        let Some((name, end)) = tag(rest) else {
            out.push('<');
            pos = at + 1;
            continue;
        };

        if name.eq_ignore_ascii_case("script") || name.eq_ignore_ascii_case("textarea") {
            let end = closing(html, at, name);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }

        if name.eq_ignore_ascii_case("style") {
            let end = closing(html, at, "style");
            out.push_str(&style_block(suite, base, &html[at..end], stack));
            pos = end;
            continue;
        }

        if name.eq_ignore_ascii_case("link") {
            let element = &rest[..end];
            match stylesheet_link(element) {
                Some((_, Media::DoesNotApply)) => {
                    // A sheet for print never paints this render, so the tag is
                    // dropped rather than loaded or shown unstyled.
                }
                Some((href, Media::Applies)) => match read_sheet(suite, base, &href, stack, 0) {
                    Some(css) => {
                        out.push_str("<style>");
                        if xml {
                            out.push_str("<![CDATA[");
                        }
                        out.push_str(&css);
                        if xml {
                            out.push_str("]]>");
                        }
                        out.push_str("</style>");
                    }
                    None => out.push_str(element),
                },
                Some((_, Media::Unknown)) | None => out.push_str(element),
            }
            pos = at + end;
            continue;
        }

        out.push_str(&rest[..end]);
        pos = at + end;
    }
    out.push_str(html.get(pos..).unwrap_or_default());
    out
}

/// Reads the tag that starts at `rest`, and returns its name and the index
/// after its closing `>`.
fn tag(rest: &str) -> Option<(&str, usize)> {
    let after = rest.strip_prefix('<')?;
    let name_end = after
        .find(|character: char| {
            !(character.is_ascii_alphanumeric() || character == '-' || character == ':')
        })
        .unwrap_or(after.len());
    if name_end == 0 {
        return None;
    }
    let end = tag_end(rest, name_end + 1)?;
    // An XML document such as SVG may write a known element with a namespace
    // prefix (`h:link`, `html:style`), so the name the caller reads is the
    // local part after the colon.
    let name = after[..name_end]
        .rsplit_once(':')
        .map_or(&after[..name_end], |(_, local)| local);
    Some((name, end))
}

/// Returns the index after the `>` that closes a tag, ignoring a `>` inside a
/// quoted attribute value.
fn tag_end(rest: &str, from: usize) -> Option<usize> {
    let mut quote = None;
    for (offset, character) in rest.get(from..)?.char_indices() {
        match character {
            '"' | '\'' => match quote {
                None => quote = Some(character),
                Some(open) if open == character => quote = None,
                Some(_) => {}
            },
            '>' if quote.is_none() => return Some(from + offset + 1),
            _ => {}
        }
    }
    None
}

/// Removes a leading `<![CDATA[` and a closing `]]>` from the content of a
/// raw-text `script` or `style` block of an XHTML document.
///
/// XML allows a script or style body to be wrapped in a CDATA section so that
/// `<` and `&` need no escaping. An HTML parser keeps the markers as text, so
/// the script fails to parse and the stylesheet fails to tokenize. The runner
/// parses the page with the HTML parser, so the wrapper is removed here.
fn strip_cdata(block: &str) -> Option<String> {
    let open = block.find('>')? + 1;
    let close = block.rfind("</")?;
    if close < open {
        return None;
    }
    let content = &block[open..close];
    let trimmed = content.trim();
    let body = trimmed.strip_prefix("<![CDATA[")?.strip_suffix("]]>")?;
    let leading = &content[..content.len() - content.trim_start().len()];
    let trailing = &content[content.trim_end().len()..];
    Some(format!("{}{}{}{}", &block[..open], leading, body, trailing) + &block[close..])
}

/// Returns the index after the end tag of `name`, or the end of the document
/// when the element is never closed.
fn closing(html: &str, from: usize, name: &str) -> usize {
    let mut pos = from;
    while let Some(offset) = html[pos..].find("</") {
        let at = pos + offset;
        let after = &html[at + 2..];
        let tag_end_at = after
            .find(|character: char| character == '>' || character.is_whitespace())
            .unwrap_or(after.len());
        let local = after[..tag_end_at]
            .rsplit_once(':')
            .map_or(&after[..tag_end_at], |(_, local)| local);
        let matches = local.eq_ignore_ascii_case(name);
        if matches && let Some(end) = tag_end(&html[at..], 2 + tag_end_at) {
            return at + end;
        }
        pos = at + 2;
    }
    html.len()
}

/// Returns the href of a `link` element that names a stylesheet, and how its
/// `media` attribute applies.
fn stylesheet_link(element: &str) -> Option<(String, Media)> {
    let mut rel = None;
    let mut href = None;
    let mut media = None;
    for (name, value) in attributes(element) {
        if name.eq_ignore_ascii_case("rel") {
            rel = Some(value);
        } else if name.eq_ignore_ascii_case("href") {
            href = Some(value);
        } else if name.eq_ignore_ascii_case("media") {
            media = Some(value);
        }
    }
    let rel = rel?;
    if !rel
        .split_ascii_whitespace()
        .any(|token| token.eq_ignore_ascii_case("stylesheet"))
    {
        return None;
    }
    Some((href?.to_owned(), media_list(media.unwrap_or_default())))
}

/// Returns the name and the value of every attribute of one tag.
fn attributes(element: &str) -> Vec<(&str, &str)> {
    let mut pairs = Vec::new();
    let Some(inner) = element.strip_prefix('<') else {
        return pairs;
    };
    let start = inner
        .find(|character: char| character.is_whitespace() || character == '>')
        .unwrap_or(inner.len());
    let mut rest = inner.get(start..).unwrap_or_default();
    loop {
        rest = rest
            .trim_start_matches(|character: char| character.is_whitespace() || character == '/');
        if rest.is_empty() || rest.starts_with('>') {
            break;
        }
        let name_end = rest
            .find(|character: char| {
                character.is_whitespace()
                    || character == '='
                    || character == '>'
                    || character == '/'
            })
            .unwrap_or(rest.len());
        if name_end == 0 {
            break;
        }
        let name = &rest[..name_end];
        let after = rest[name_end..].trim_start();
        let Some(remainder) = after.strip_prefix('=') else {
            rest = after;
            continue;
        };
        let remainder = remainder.trim_start();
        match remainder.chars().next() {
            Some(quote @ ('"' | '\'')) => {
                let value = &remainder[1..];
                let Some(close) = value.find(quote) else {
                    break;
                };
                pairs.push((name, &value[..close]));
                rest = &value[close + quote.len_utf8()..];
            }
            Some(_) => {
                let value_end = remainder
                    .find(|character: char| character.is_whitespace() || character == '>')
                    .unwrap_or(remainder.len());
                pairs.push((name, &remainder[..value_end]));
                rest = &remainder[value_end..];
            }
            None => break,
        }
    }
    pairs
}
