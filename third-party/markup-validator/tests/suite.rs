//! Suite test over the copied slice of the WPT `conformance-checkers` files.
//!
//! The copied files under `tests/suite` are upstream data at pin `3d7a5a5` and
//! stay read-only. The test classifies each file by its name, runs
//! [`markup_validator::check_html`] and compares the first diagnostic with the
//! expected message in `messages.json`.

use markup_validator::Severity;
use std::collections::HashMap;
use std::path::Path;

#[test]
fn href_a_slice() {
    let suite = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/suite");
    let messages = parse_messages(&suite.join("messages.json"));
    let mut files = Vec::new();
    collect(&suite.join("html/elements/a/href"), &suite, &mut files);
    files.push("html/elements/a/href-isvalid.html".to_owned());
    files.sort();
    assert_eq!(
        files.len(),
        66,
        "the slice has 65 href cases and the valid file"
    );
    let mut failures = Vec::new();
    for rel in &files {
        let source = std::fs::read_to_string(suite.join(rel)).expect("read a suite file");
        let report = markup_validator::check_html(&source);
        let expected = messages.get(rel).map(String::as_str);
        let result = judge(rel, &report, expected);
        if let Err(reason) = result {
            failures.push(format!("{rel}: {reason}"));
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// Reads every file under `directory` as a suite-relative path.
fn collect(directory: &Path, suite: &Path, out: &mut Vec<String>) {
    for entry in std::fs::read_dir(directory).expect("read the suite directory") {
        let entry = entry.expect("read a suite entry");
        let path = entry.path();
        if path.is_dir() {
            collect(&path, suite, out);
        } else if let Some(rel) = path.strip_prefix(suite).ok().and_then(Path::to_str) {
            out.push(rel.to_owned());
        }
    }
}

/// Applies the suite rule for one file.
fn judge(
    rel: &str,
    report: &markup_validator::Report,
    expected: Option<&str>,
) -> Result<(), String> {
    assert!(
        report.checked_elements > 0,
        "the checker inspected no element"
    );
    assert!(
        report.checked_attributes > 0 || !report.diagnostics.is_empty(),
        "the checker inspected no URL attribute"
    );
    if rel.contains("novalid") {
        let Some(first) = report
            .diagnostics
            .iter()
            .find(|diagnostic| diagnostic.severity == Severity::Error)
        else {
            return Err("expected an error but saw none".to_owned());
        };
        if let Some(expected) = expected {
            if normalize(&first.message) != normalize(expected) {
                return Err(format!("expected “{expected}” but saw “{}”", first.message));
            }
        }
        return Ok(());
    }
    if rel.contains("haswarn") {
        if let Some(error) = report
            .diagnostics
            .iter()
            .find(|diagnostic| diagnostic.severity == Severity::Error)
        {
            return Err(format!(
                "expected a warning but saw an error: {}",
                error.message
            ));
        }
        let Some(first) = report
            .diagnostics
            .iter()
            .find(|diagnostic| diagnostic.severity == Severity::Warning)
        else {
            return Err("expected a warning but saw none".to_owned());
        };
        if let Some(expected) = expected {
            if normalize(&first.message) != normalize(expected) {
                return Err(format!("expected “{expected}” but saw “{}”", first.message));
            }
        }
        return Ok(());
    }
    if let Some(diagnostic) = report
        .diagnostics
        .iter()
        .find(|diagnostic| diagnostic.severity != Severity::Info)
    {
        return Err(format!("unexpected diagnostic: {}", diagnostic.message));
    }
    Ok(())
}

/// Replaces the Unicode category C characters with `?`, as the suite does.
fn normalize(text: &str) -> String {
    text.chars()
        .map(|c| if is_category_c(c) { '?' } else { c })
        .collect()
}

/// Returns true for the control, private-use and noncharacter code points.
fn is_category_c(c: char) -> bool {
    let cp = u32::from(c);
    c.is_control()
        || (0xE000..=0xF8FF).contains(&cp)
        || (0xF0000..=0xFFFFD).contains(&cp)
        || (0x100000..=0x10FFFD).contains(&cp)
        || (0xFDD0..=0xFDEF).contains(&cp)
        || (cp >= 0xFFFE && (cp & 0xFFFE) == 0xFFFE)
}

/// Reads the flat `name -> message` object of `messages.json`.
fn parse_messages(path: &Path) -> HashMap<String, String> {
    let text = std::fs::read_to_string(path).expect("read messages.json");
    let mut reader = Reader {
        bytes: text.as_bytes(),
        index: 0,
    };
    let mut out = HashMap::new();
    reader.skip_space();
    assert_eq!(reader.peek(), Some(b'{'));
    reader.index += 1;
    loop {
        reader.skip_space();
        if reader.peek() == Some(b'}') {
            break;
        }
        let key = reader.string();
        reader.skip_space();
        assert_eq!(reader.peek(), Some(b':'));
        reader.index += 1;
        reader.skip_space();
        let value = reader.string();
        out.insert(key, value);
        reader.skip_space();
        match reader.peek() {
            Some(b',') => reader.index += 1,
            Some(b'}') => break,
            other => panic!("unexpected byte in messages.json: {other:?}"),
        }
    }
    out
}

struct Reader<'a> {
    bytes: &'a [u8],
    index: usize,
}

impl Reader<'_> {
    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.index).copied()
    }

    fn skip_space(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.index += 1;
        }
    }

    fn string(&mut self) -> String {
        assert_eq!(self.peek(), Some(b'"'));
        self.index += 1;
        let mut out = String::new();
        loop {
            let byte = self.peek().expect("end of JSON string");
            self.index += 1;
            match byte {
                b'"' => return out,
                b'\\' => {
                    let escape = self.peek().expect("end of JSON escape");
                    self.index += 1;
                    match escape {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{0008}'),
                        b'f' => out.push('\u{000C}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let first = self.hex4();
                            let code = match first {
                                0xD800..=0xDBFF => {
                                    if self.peek() == Some(b'\\')
                                        && self.bytes.get(self.index + 1) == Some(&b'u')
                                    {
                                        self.index += 2;
                                        let second = self.hex4();
                                        if (0xDC00..=0xDFFF).contains(&second) {
                                            0x10000
                                                + ((u32::from(first) - 0xD800) << 10)
                                                + (u32::from(second) - 0xDC00)
                                        } else {
                                            0xFFFD
                                        }
                                    } else {
                                        0xFFFD
                                    }
                                }
                                0xDC00..=0xDFFF => 0xFFFD,
                                code => u32::from(code),
                            };
                            out.push(char::from_u32(code).unwrap_or('\u{FFFD}'));
                        }
                        other => panic!("unexpected escape: {other:?}"),
                    }
                }
                _ => {
                    // A UTF-8 sequence: collect the remaining bytes of the char.
                    let start = self.index - 1;
                    let width = utf8_width(byte);
                    self.index = start + width;
                    let text = std::str::from_utf8(&self.bytes[start..self.index])
                        .expect("valid UTF-8 in messages.json");
                    out.push_str(text);
                }
            }
        }
    }

    fn hex4(&mut self) -> u16 {
        let mut value = 0u16;
        for _ in 0..4 {
            let byte = self.peek().expect("end of \\u escape");
            self.index += 1;
            let digit = match byte {
                b'0'..=b'9' => u16::from(byte - b'0'),
                b'a'..=b'f' => u16::from(byte - b'a' + 10),
                b'A'..=b'F' => u16::from(byte - b'A' + 10),
                other => panic!("bad hex digit: {other:?}"),
            };
            value = (value << 4) | digit;
        }
        value
    }
}

fn utf8_width(byte: u8) -> usize {
    match byte {
        0x00..=0x7F => 1,
        0xC0..=0xDF => 2,
        0xE0..=0xEF => 3,
        _ => 4,
    }
}
