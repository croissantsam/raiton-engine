//! The versioned WPT benchmark manifest and its parser.

use std::fmt;
use std::path::{Path, PathBuf};

/// One benchmark entry: a WPT test file and where it belongs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    /// Workload class, such as `dom` or `css-reftest`.
    pub class: String,
    /// Suite area, such as `dom/nodes`.
    pub area: String,
    /// Path of the file relative to the WPT checkout root.
    pub path: String,
}

/// A parsed benchmark manifest.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Manifest {
    /// WPT revision named by a `# wpt-revision PIN` header, when present.
    pub wpt_revision: Option<String>,
    /// Entries in manifest order.
    pub entries: Vec<Entry>,
}

/// A manifest that cannot be read or parsed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ManifestError {
    /// The manifest file could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
    /// One line of the manifest is not valid.
    Syntax {
        /// Line number, starting at one; zero when the file is empty.
        line: usize,
        /// What is wrong with the line.
        message: String,
    },
}

impl fmt::Display for ManifestError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
            Self::Syntax { line, message } => {
                write!(formatter, "manifest line {line}: {message}")
            }
        }
    }
}

impl std::error::Error for ManifestError {}

/// Reads and parses a manifest file.
///
/// # Errors
///
/// Returns [`ManifestError::Io`] when the file cannot be read and
/// [`ManifestError::Syntax`] when its text is not a valid manifest.
pub fn read_manifest(path: &Path) -> Result<Manifest, ManifestError> {
    let text = std::fs::read_to_string(path).map_err(|error| ManifestError::Io {
        path: path.to_path_buf(),
        message: error.to_string(),
    })?;
    parse_manifest(&text)
}

/// Parses manifest text.
///
/// A `#` line is a comment. A `# wpt-revision PIN` comment records the pinned
/// WPT revision. The lines `class NAME` and `area NAME` set the class and the
/// area of the entries that follow. Every other line names one test file
/// relative to the suite root.
///
/// # Errors
///
/// Returns [`ManifestError::Syntax`] when a path holds white space or when the
/// manifest lists no file.
pub fn parse_manifest(text: &str) -> Result<Manifest, ManifestError> {
    let mut manifest = Manifest::default();
    let mut class = String::from("unclassified");
    let mut area = String::from("unclassified");
    for (index, raw) in text.lines().enumerate() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(comment) = line.strip_prefix('#') {
            if let Some(revision) = comment.trim().strip_prefix("wpt-revision ") {
                manifest.wpt_revision = Some(revision.trim().to_owned());
            }
            continue;
        }
        if let Some(value) = line.strip_prefix("class ") {
            class = value.trim().to_owned();
            continue;
        }
        if let Some(value) = line.strip_prefix("area ") {
            area = value.trim().to_owned();
            continue;
        }
        if line.contains(char::is_whitespace) {
            return Err(ManifestError::Syntax {
                line: index + 1,
                message: format!("unexpected white space in path: {line}"),
            });
        }
        manifest.entries.push(Entry {
            class: class.clone(),
            area: area.clone(),
            path: line.to_owned(),
        });
    }
    if manifest.entries.is_empty() {
        return Err(ManifestError::Syntax {
            line: 0,
            message: "the manifest lists no file".to_owned(),
        });
    }
    Ok(manifest)
}

impl Manifest {
    /// Returns the entries whose file is absent from `suite`.
    #[must_use]
    pub fn missing(&self, suite: &Path) -> Vec<&str> {
        self.entries
            .iter()
            .map(|entry| entry.path.as_str())
            .filter(|path| !suite.join(path).is_file())
            .collect()
    }
}
