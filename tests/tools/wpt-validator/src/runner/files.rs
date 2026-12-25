//! Discovers the files of the suite and reads its expected messages.

use super::RunError;
use crate::json::{Json, parse as parse_json};
use std::collections::HashMap;
use std::path::Path;

/// Collects the checkable files under `area_root` as area-relative paths.
///
/// The reference runner checks `.html`, `.htm`, `.xhtml` and `.xht` files.
pub(super) fn discover(
    area_root: &Path,
    directory: &Path,
    out: &mut Vec<String>,
) -> Result<(), RunError> {
    let entries = std::fs::read_dir(directory).map_err(|error| RunError::Io {
        path: directory.to_path_buf(),
        message: error.to_string(),
    })?;
    for entry in entries {
        let entry = entry.map_err(|error| RunError::Io {
            path: directory.to_path_buf(),
            message: error.to_string(),
        })?;
        let path = entry.path();
        if path.is_dir() {
            discover(area_root, &path, out)?;
            continue;
        }
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        let checkable = [".html", ".htm", ".xhtml", ".xht"]
            .iter()
            .any(|extension| name.ends_with(extension));
        if !checkable {
            continue;
        }
        let relative = path.strip_prefix(area_root).map_err(|_| RunError::Io {
            path: path.clone(),
            message: "the file is outside the area".to_owned(),
        })?;
        let rel = relative
            .components()
            .map(|part| part.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/");
        out.push(rel);
    }
    Ok(())
}

/// Reads `messages.json` into a path to message map.
pub(super) fn load_messages(path: &Path) -> Result<HashMap<String, String>, RunError> {
    let text = std::fs::read_to_string(path).map_err(|error| RunError::Io {
        path: path.to_path_buf(),
        message: error.to_string(),
    })?;
    let json = parse_json(&text).map_err(|error| RunError::Format {
        path: path.to_path_buf(),
        message: error.to_string(),
    })?;
    let Json::Object(entries) = json else {
        return Err(RunError::Format {
            path: path.to_path_buf(),
            message: "expected an object".to_owned(),
        });
    };
    let mut messages = HashMap::with_capacity(entries.len());
    for (key, value) in entries {
        let Json::String(message) = value else {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: format!("the message of {key} is not a string"),
            });
        };
        messages.insert(key, message);
    }
    Ok(messages)
}
