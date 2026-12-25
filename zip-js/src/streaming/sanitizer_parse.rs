//! Parsing of the sanitizer configuration and the element entries of the stream sink.

use super::*;
use crate::bindings::string;
use std::collections::HashSet;
use v8::{Array, Local, Object, PinScope, Value};

pub(super) fn read_string(
    scope: &mut PinScope<'_, '_>,
    value: Local<'_, Value>,
) -> Result<String, StreamError> {
    if value.is_symbol() {
        return Err(StreamError::type_error(
            "Cannot convert a Symbol value to a string",
        ));
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(text) = value.to_string(&try_catch) else {
        let message = try_catch
            .exception()
            .map(|exception| exception.to_rust_string_lossy(&try_catch))
            .unwrap_or_else(|| "Cannot convert value to a string".to_owned());
        return Err(StreamError::type_error(&message));
    };
    if try_catch.has_caught() {
        return Err(StreamError::type_error("Cannot convert value to a string"));
    }
    Ok(text.to_rust_string_lossy(&try_catch))
}

pub(super) fn read_array<'s>(
    scope: &mut PinScope<'s, '_>,
    value: Local<'s, Value>,
    name: &str,
) -> Result<Vec<Local<'s, Value>>, StreamError> {
    let Ok(array) = Local::<Array>::try_from(value) else {
        return Err(StreamError::type_error(&format!(
            "Sanitizer {name} must be a sequence"
        )));
    };
    let mut out = Vec::new();
    for index in 0..array.length() {
        if let Some(item) = array.get_index(scope, index) {
            out.push(item);
        }
    }
    Ok(out)
}

pub(super) fn parse_element_entry<'s>(
    scope: &mut PinScope<'s, '_>,
    value: Local<'s, Value>,
    name: &str,
) -> Result<((String, String), Option<ElementRules>), StreamError> {
    if value.is_string() {
        let name = read_string(scope, value)?;
        return Ok(((HTML_NS.to_owned(), name.to_ascii_lowercase()), None));
    }
    let Some(object) = value.to_object(scope) else {
        return Err(StreamError::type_error(
            "Sanitizer element must be a string or object",
        ));
    };
    let Some(name_key) = string(scope, "name") else {
        return Err(StreamError::type_error("Sanitizer element name is missing"));
    };
    let Some(name_value) = object.get(scope, name_key.into()) else {
        return Err(StreamError::type_error("Sanitizer element name is missing"));
    };
    let local = read_string(scope, name_value)?;
    let mut ns = HTML_NS.to_owned();
    if let Some(ns_key) = string(scope, "namespace") {
        if let Some(ns_value) = object.get(scope, ns_key.into())
            && !ns_value.is_null_or_undefined()
        {
            let uri = read_string(scope, ns_value)?;
            if !uri.is_empty() {
                ns = uri;
            }
        }
    }
    let mut rules = ElementRules::default();
    let mut has_rules = false;
    if let Some(attr_key) = string(scope, "attributes") {
        if let Some(value) = object.get(scope, attr_key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "attributes")?;
            let mut set = HashSet::new();
            for item in items {
                let text = read_string(scope, item)?;
                set.insert(text.to_ascii_lowercase());
            }
            rules.attributes = Some(set);
            has_rules = true;
        }
    }
    if let Some(attr_key) = string(scope, "removeAttributes") {
        if let Some(value) = object.get(scope, attr_key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "removeAttributes")?;
            for item in items {
                let text = read_string(scope, item)?;
                rules.remove_attributes.insert(text.to_ascii_lowercase());
            }
            has_rules = true;
        }
    }
    let _ = name;
    Ok((
        (namespace_key(&ns), local.to_ascii_lowercase()),
        has_rules.then_some(rules),
    ))
}

pub(super) fn parse_string_set(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    key_name: &str,
) -> Result<Option<HashSet<String>>, StreamError> {
    let Some(key) = string(scope, key_name) else {
        return Ok(None);
    };
    let Some(value) = object.get(scope, key.into()) else {
        return Ok(None);
    };
    if value.is_null_or_undefined() {
        return Ok(None);
    }
    let items = read_array(scope, value, key_name)?;
    let mut set = HashSet::new();
    for item in items {
        let text = read_string(scope, item)?;
        set.insert(text.to_ascii_lowercase());
    }
    Ok(Some(set))
}

pub(super) fn parse_sanitizer_config(
    scope: &mut PinScope<'_, '_>,
    config: Local<'_, Value>,
) -> Result<Sanitizer, StreamError> {
    let Some(object) = config.to_object(scope) else {
        return Err(StreamError::type_error(
            "Sanitizer configuration must be an object",
        ));
    };
    let mut sanitizer = Sanitizer {
        enabled: true,
        default_safe: false,
        allow_elements: None,
        remove_elements: HashSet::new(),
        replace_elements: HashSet::new(),
        allow_attributes: None,
        remove_attributes: HashSet::new(),
        element_rules: HashMap::new(),
        allow_comments: true,
    };
    let mut named_elements: HashSet<(String, String)> = HashSet::new();
    if let Some(key) = string(scope, "elements") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "elements")?;
            let mut allow = HashSet::new();
            for item in items {
                let (name, rules) = parse_element_entry(scope, item, "elements")?;
                if let Some(rules) = rules {
                    sanitizer.element_rules.insert(name.clone(), rules);
                }
                named_elements.insert(name.clone());
                allow.insert(name);
            }
            sanitizer.allow_elements = Some(allow);
        }
    }
    if let Some(key) = string(scope, "removeElements") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "removeElements")?;
            for item in items {
                let (name, _) = parse_element_entry(scope, item, "removeElements")?;
                sanitizer.remove_elements.insert(name);
            }
        }
    }
    if let Some(key) = string(scope, "replaceWithChildrenElements") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "replaceWithChildrenElements")?;
            for item in items {
                let (name, _) = parse_element_entry(scope, item, "replaceWithChildrenElements")?;
                sanitizer.replace_elements.insert(name);
            }
        }
    }
    if let Some(key) = string(scope, "attributes") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "attributes")?;
            let mut allow = HashSet::new();
            for item in items {
                let text = read_string(scope, item)?;
                allow.insert(text.to_ascii_lowercase());
            }
            sanitizer.allow_attributes = Some(allow);
        }
    }
    if let Some(key) = string(scope, "removeAttributes") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            let items = read_array(scope, value, "removeAttributes")?;
            for item in items {
                let text = read_string(scope, item)?;
                sanitizer
                    .remove_attributes
                    .insert(text.to_ascii_lowercase());
            }
        }
    }
    if let Some(key) = string(scope, "comments") {
        if let Some(value) = object.get(scope, key.into())
            && !value.is_null_or_undefined()
        {
            sanitizer.allow_comments = value.boolean_value(scope);
        }
    }
    // An element cannot be both allowed and removed.
    for element in &named_elements {
        if sanitizer.remove_elements.contains(element) {
            return Err(StreamError::type_error(
                "Sanitizer configuration has conflicting element rules",
            ));
        }
    }
    let _ = parse_string_set;
    Ok(sanitizer)
}

pub(super) fn parse_sanitizer_option(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
    safe: bool,
) -> Result<Sanitizer, StreamError> {
    let mut sanitizer = parse_sanitizer_option_inner(scope, options, safe)?;
    if safe {
        sanitizer.enabled = true;
        for ns in [HTML_NS, SVG_NS, MATHML_NS] {
            sanitizer
                .remove_elements
                .insert((ns.to_owned(), "script".to_owned()));
        }
    }
    Ok(sanitizer)
}

pub(super) fn parse_sanitizer_option_inner(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
    safe: bool,
) -> Result<Sanitizer, StreamError> {
    let Ok(options_object) = Local::<Object>::try_from(options) else {
        return Ok(if safe {
            Sanitizer::default_safe()
        } else {
            Sanitizer::none()
        });
    };
    let Some(key) = string(scope, "sanitizer") else {
        return Ok(if safe {
            Sanitizer::default_safe()
        } else {
            Sanitizer::none()
        });
    };
    let Some(value) = options_object.get(scope, key.into()) else {
        return Ok(if safe {
            Sanitizer::default_safe()
        } else {
            Sanitizer::none()
        });
    };
    if value.is_undefined() || value.is_null() {
        return Ok(if safe {
            Sanitizer::default_safe()
        } else {
            Sanitizer::none()
        });
    }
    if value.is_string() {
        let text = read_string(scope, value)?;
        if text == "default" {
            return Ok(Sanitizer::default_safe());
        }
        return Err(StreamError::type_error(
            "Sanitizer string must be 'default'",
        ));
    }
    if let Some(object) = value.to_object(scope) {
        if let Some(config_key) = string(scope, "__zipSanitizerConfig")
            && let Some(config) = object.get(scope, config_key.into())
            && !config.is_undefined()
        {
            return parse_sanitizer_config(scope, config);
        }
    }
    parse_sanitizer_config(scope, value)
}
