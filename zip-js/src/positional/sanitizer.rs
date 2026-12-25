//! The sanitizer filter of one partial-update call.

use crate::bindings::string;
use crate::dom;
use v8::{Array, Local, Object, PinScope, Value};

/// Builds the fragment filter of one partial-update call.
pub(super) fn fragment_sanitizer(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
    safe: bool,
    removed: &[String],
) -> dom::FragmentSanitizer {
    let mut filter = dom::FragmentSanitizer {
        safe,
        allowed: None,
        removed: removed.to_vec(),
        replaced: Vec::new(),
        allowed_attributes: None,
        removed_attributes: Vec::new(),
        allowed_processing_instructions: None,
        removed_processing_instructions: Vec::new(),
        allow_comments: true,
        allow_declarative_shadow: !safe,
    };
    let Ok(options) = Local::<Object>::try_from(options) else {
        return filter;
    };
    let Some(key) = string(scope, "sanitizer") else {
        return filter;
    };
    let Some(sanitizer) = options.get(scope, key.into()) else {
        return filter;
    };
    let Ok(sanitizer) = Local::<Object>::try_from(sanitizer) else {
        return filter;
    };
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "elements") {
        filter.allowed = Some(names);
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "replaceWithChildrenElements") {
        filter.replaced = names;
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "attributes") {
        filter.allowed_attributes = Some(names);
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "removeAttributes") {
        filter.removed_attributes = names;
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "processingInstructions") {
        filter.allowed_processing_instructions = Some(names);
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "removeProcessingInstructions") {
        filter.removed_processing_instructions = names;
    }
    if let Some(key) = string(scope, "comments")
        && let Some(value) = sanitizer.get(scope, key.into())
        && !value.is_null_or_undefined()
    {
        filter.allow_comments = value.boolean_value(scope);
    }
    filter
}

/// Reads one list of element names from a sanitizer object.
fn sanitizer_name_list(
    scope: &mut PinScope<'_, '_>,
    sanitizer: Local<'_, Object>,
    property: &str,
) -> Option<Vec<String>> {
    let key = string(scope, property)?;
    let value = sanitizer.get(scope, key.into())?;
    if value.is_null_or_undefined() {
        return None;
    }
    let Ok(list) = Local::<Array>::try_from(value) else {
        return None;
    };
    let mut names = Vec::new();
    for index in 0..list.length() {
        let Some(item) = list.get_index(scope, index) else {
            continue;
        };
        let name = if item.is_string() {
            item.to_rust_string_lossy(scope)
        } else if let Ok(entry) = Local::<Object>::try_from(item)
            && let Some(key) = string(scope, "name")
            && let Some(value) = entry.get(scope, key.into())
        {
            value.to_rust_string_lossy(scope)
        } else {
            String::new()
        };
        if !name.is_empty() {
            names.push(name.to_ascii_lowercase());
        }
    }
    Some(names)
}

/// Reads `options.sanitizer.removeElements` as a list of element names.
pub(super) fn removed_elements(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
) -> Vec<String> {
    let mut removed = Vec::new();
    let Ok(options) = Local::<Object>::try_from(options) else {
        return removed;
    };
    let Some(key) = string(scope, "sanitizer") else {
        return removed;
    };
    let Some(sanitizer) = options.get(scope, key.into()) else {
        return removed;
    };
    let Ok(sanitizer) = Local::<Object>::try_from(sanitizer) else {
        return removed;
    };
    let Some(key) = string(scope, "removeElements") else {
        return removed;
    };
    let Some(list) = sanitizer.get(scope, key.into()) else {
        return removed;
    };
    let Ok(list) = Local::<Array>::try_from(list) else {
        return removed;
    };
    for index in 0..list.length() {
        if let Some(item) = list.get_index(scope, index) {
            let name = item.to_rust_string_lossy(scope);
            if !name.is_empty() {
                removed.push(name.to_ascii_lowercase());
            }
        }
    }
    removed
}
