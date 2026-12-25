//! Path helpers and the discovery of case files under the suite root.

use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::RunError;

/// Reports whether a path names an SVG document.
pub(super) fn is_svg_path(path: &str) -> bool {
    path.rsplit_once('.')
        .is_some_and(|(_, extension)| extension.eq_ignore_ascii_case("svg"))
}

/// Returns the local part of a qualified element name.
pub(super) fn local_name(name: &str) -> &str {
    name.rsplit_once(':').map_or(name, |(_, local)| local)
}

/// Resolves a reference href against a case path, without touching the disk.
pub(super) fn resolve(case_path: &str, href: &str) -> Option<String> {
    let href = href.split(['#', '?']).next()?;
    if href.is_empty() || href.contains("://") {
        return None;
    }
    let joined = match href.strip_prefix('/') {
        Some(absolute) => PathBuf::from(absolute),
        None => Path::new(case_path).parent()?.join(href),
    };
    normalize(&joined)
}

/// Joins path components and removes `.` and `..` segments.
fn normalize(path: &Path) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),
            Component::CurDir => {}
            Component::ParentDir => {
                parts.pop()?;
            }
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if parts.is_empty() {
        return None;
    }
    Some(parts.join("/"))
}

/// Returns a path relative to the suite root, with `/` separators.
pub(super) fn relative_path(root: &Path, path: &Path) -> Option<String> {
    let stripped = path.strip_prefix(root).ok()?;
    normalize(stripped)
}

/// Collects HTML files, and SVG files when asked, under a directory.
pub(super) fn collect(
    dir: &Path,
    files: &mut Vec<PathBuf>,
    include_svg: bool,
) -> Result<(), RunError> {
    let entries = fs::read_dir(dir).map_err(|source| RunError::ReadDirectory {
        path: dir.to_path_buf(),
        source,
    })?;
    for entry in entries {
        let entry = entry.map_err(|source| RunError::ReadDirectory {
            path: dir.to_path_buf(),
            source,
        })?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let kind = entry
            .file_type()
            .map_err(|source| RunError::ReadDirectory {
                path: dir.to_path_buf(),
                source,
            })?;
        if kind.is_dir() {
            collect(&path, files, include_svg)?;
        } else if kind.is_file() && (is_html(&name) || (include_svg && is_svg_path(&name))) {
            files.push(path);
        }
    }
    Ok(())
}

/// Reports whether a file name has an HTML extension.
fn is_html(name: &str) -> bool {
    let Some(extension) = name.rsplit_once('.') else {
        return false;
    };
    extension.1.eq_ignore_ascii_case("html")
        || extension.1.eq_ignore_ascii_case("htm")
        || extension.1.eq_ignore_ascii_case("xhtml")
        || extension.1.eq_ignore_ascii_case("xht")
}
