//! The classic worker wrapper of one `.any.worker.js` request.

use super::super::resolve;
use super::reply::{not_found, text_reply};
use std::path::Path;

/// Builds the classic worker wrapper of one `.any.worker.js` request.
///
/// The suite generates this script for a `.any.js` test: it sets the worker
/// markers of `self.GLOBAL`, loads the test harness and the scripts of the
/// `META: script=` lines, then loads the test file itself and calls `done()`.
pub(super) fn worker_wrapper(root: &Path, path: &str) -> Vec<u8> {
    let source_path = format!("{}.any.js", path.trim_end_matches(".any.worker.js"));
    let Some(file) = resolve(root, &source_path) else {
        return not_found();
    };
    let Ok(source) = std::fs::read_to_string(&file) else {
        return not_found();
    };
    let mut imports = String::new();
    let mut title = None;
    for line in source.lines() {
        let Some(meta) = line.trim().strip_prefix("// META:") else {
            continue;
        };
        let meta = meta.trim();
        if let Some(value) = meta.strip_prefix("script=") {
            let value = value.trim();
            if !value.is_empty() {
                let escaped = value.replace('\\', "\\\\").replace('"', "\\\"");
                imports.push_str(&format!("importScripts(\"{escaped}\");\n"));
            }
        } else if let Some(value) = meta.strip_prefix("title=") {
            let value = value.trim();
            if !value.is_empty() {
                title = Some(value.replace('\\', "\\\\").replace('"', "\\\""));
            }
        }
    }
    let meta = match title {
        Some(title) => format!("self.META_TITLE = \"{title}\";\n"),
        None => String::new(),
    };
    let body = format!(
        "{meta}self.GLOBAL = {{\n  isWindow: function() {{ return false; }},\n  isWorker: function() {{ return true; }},\n  isShadowRealm: function() {{ return false; }},\n}};\nimportScripts(\"/resources/testharness.js\");\n{imports}importScripts(\"{source_path}\");\ndone();\n"
    );
    text_reply("200 OK", "text/javascript; charset=utf-8", &body)
}
