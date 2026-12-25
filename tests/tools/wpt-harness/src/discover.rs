//! Discovery of the test files below one WPT directory.

use std::path::Path;

/// What the harness does with one discovered file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    /// A document the harness loads and runs.
    Document,
    /// An XML document the harness parses with the XML entry point.
    XmlDocument,
    /// A script-only test that the harness runs as the document the WPT server
    /// builds for it.
    ScriptTest,
    /// A test the harness cannot run yet, with the reason.
    Skip(&'static str),
}

/// One file below the requested directory.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Candidate {
    /// Suite-relative path, with `/` separators.
    pub(crate) path: String,
    /// How the harness handles the file.
    pub(crate) kind: Kind,
}

/// Walks `suite/directory` and returns every test candidate in path order.
pub(crate) fn discover(suite: &Path, directory: &str) -> Result<Vec<Candidate>, String> {
    let root = suite.join(directory);
    if !root.is_dir() {
        return Err(format!("{} is not a directory", root.display()));
    }
    let mut candidates = Vec::new();
    let mut stack = vec![root.clone()];
    while let Some(current) = stack.pop() {
        let entries = std::fs::read_dir(&current)
            .map_err(|error| format!("cannot read {}: {error}", current.display()))?;
        for entry in entries {
            let entry =
                entry.map_err(|error| format!("cannot read {}: {error}", current.display()))?;
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            let Some(kind) = classify(name) else {
                continue;
            };
            let relative = path
                .strip_prefix(suite)
                .map_err(|_| format!("{} is outside the suite", path.display()))?;
            let relative = relative_path(relative);
            // Skip the support directories inside an area, but not the top-level
            // `resources/` area itself, which holds the testharness self-tests.
            if relative.split('/').skip(1).any(|part| part == "resources") {
                continue;
            }
            candidates.push(Candidate {
                path: relative,
                kind,
            });
        }
    }
    candidates.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(candidates)
}

/// Builds a `/` separated suite-relative path.
fn relative_path(path: &Path) -> String {
    path.components()
        .map(|component| component.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

/// Returns how the harness handles a file name, or `None` for a support file.
fn classify(name: &str) -> Option<Kind> {
    if name == "META.yml"
        || name.ends_with("-ref.html")
        || name.ends_with("-ref.htm")
        || name.ends_with("-ref.xhtml")
    {
        return None;
    }
    if name.ends_with(".any.js") || name.ends_with(".window.js") {
        return Some(Kind::ScriptTest);
    }
    if name.ends_with(".worker.js") {
        return Some(Kind::Skip("needs a worker runtime"));
    }
    if name.ends_with(".xhtml") || name.ends_with(".svg") || name.ends_with(".xml") {
        return Some(Kind::XmlDocument);
    }
    if name.ends_with(".html") || name.ends_with(".htm") {
        return Some(Kind::Document);
    }
    None
}
