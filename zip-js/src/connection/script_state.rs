use super::*;
use crate::bindings::{node_from_object, string};
use v8::{Array, FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::{Namespace, NodeId};
use zip_net::{DataUrl, Url};

/// Runs `__zipLoadScriptSource`: the text, MIME type and nosniff flag of an
/// external script, or undefined.
///
/// A `data:` URL is decoded here; any other URL comes from the host script
/// loader. The engine reads no file and opens no socket itself.
pub(crate) fn load_script_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let page = arguments.get(1).to_rust_string_lossy(scope);
    let policy = arguments.get(2).to_rust_string_lossy(scope);
    let charset = arguments.get(3).to_rust_string_lossy(scope);
    let (text, content_type, nosniff, final_url) = if url.starts_with("data:") {
        let data = Url::parse(&url)
            .ok()
            .and_then(|parsed| DataUrl::parse(&parsed).ok().flatten());
        match data {
            Some(data) => (
                String::from_utf8(data.bytes().to_vec()).ok(),
                Some(data.content_type().to_owned()),
                false,
                String::new(),
            ),
            None => (None, None, false, String::new()),
        }
    } else {
        let request = crate::ScriptRequest {
            url,
            client: (!page.is_empty()).then(|| page.to_owned()),
            referrer: (!page.is_empty()).then(|| page.to_owned()),
            referrer_policy: if policy.is_empty() {
                "strict-origin-when-cross-origin".to_owned()
            } else {
                policy
            },
            credentials: "same-origin".to_owned(),
            destination: "script".to_owned(),
            mode: "no-cors".to_owned(),
            charset: (!charset.is_empty()).then_some(charset),
            storage_access: crate::StorageAccess::default(),
        };
        match crate::load_script_resource(&request) {
            Some(source) => (
                Some(source.text),
                source.content_type,
                source.nosniff,
                source.url,
            ),
            None => (None, None, false, String::new()),
        }
    };
    let Some(text) = text else {
        return;
    };
    let Some(text_value) = string(scope, &text) else {
        return;
    };
    let array = Array::new(scope, 4);
    array.set_index(scope, 0, text_value.into());
    if let Some(content_type) = content_type
        && let Some(value) = string(scope, &content_type)
    {
        array.set_index(scope, 1, value.into());
    }
    array.set_index(scope, 2, v8::Boolean::new(scope, nosniff).into());
    if !final_url.is_empty()
        && let Some(value) = string(scope, &final_url)
    {
        array.set_index(scope, 3, value.into());
    }
    return_value.set(array.into());
}

/// Evaluates an inline module script in the current realm.
///
/// Arguments:
/// - 0: the script element (Node wrapper)
/// - 1: the module source text (string)
///
/// The function reads baseURI, URL, and referrer policy from the document
/// of the script element.
///
/// Returns an error message string if evaluation fails, or undefined on success.
pub(crate) fn eval_module_script(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = arguments.get(0);
    let source = arguments.get(1).to_rust_string_lossy(scope);

    // Get the document of the script element
    let global = scope.get_current_context().global(scope);
    let document_obj = if let Some(node_obj) = node.to_object(scope) {
        crate::bindings::string(scope, "ownerDocument")
            .and_then(|key| node_obj.get(scope, key.into()))
    } else {
        None
    }
    .or_else(|| {
        crate::bindings::string(scope, "document").and_then(|key| global.get(scope, key.into()))
    })
    .and_then(|v| v.to_object(scope));

    let (base, page, policy) = if let Some(document) = document_obj {
        let base = crate::bindings::string(scope, "baseURI")
            .and_then(|key| document.get(scope, key.into()))
            .map(|v| v.to_rust_string_lossy(scope))
            .filter(|s| !s.is_empty())
            .unwrap_or_default();

        let page = crate::bindings::string(scope, "URL")
            .and_then(|key| document.get(scope, key.into()))
            .map(|v| v.to_rust_string_lossy(scope))
            .filter(|s| !s.is_empty() && s != "about:blank")
            .unwrap_or_else(|| base.clone());

        let policy = crate::bindings::string(scope, "__zipReferrerPolicy")
            .and_then(|key| document.get(scope, key.into()))
            .map(|v| v.to_rust_string_lossy(scope))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "strict-origin-when-cross-origin".to_string());

        (base, page, policy)
    } else {
        (
            "".to_string(),
            "".to_string(),
            "strict-origin-when-cross-origin".to_string(),
        )
    };

    let result =
        crate::es_modules::evaluate_module(scope, &source, &base, &page, &policy, "same-origin");
    if let Err(error) = result {
        if let Some(msg) = string(scope, &error.message) {
            return_value.set(msg.into());
        }
    }
}
pub(crate) fn script_has_started(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let started = STARTED_SCRIPTS.with(|cell| cell.borrow().contains(&node.get()));
    return_value.set(v8::Boolean::new(scope, started).into());
}

/// Marks a script element as started.
pub(crate) fn script_mark_started(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    STARTED_SCRIPTS.with(|cell| {
        cell.borrow_mut().insert(node.get());
    });
}

/// Returns whether a script element has the force async flag set.
pub(crate) fn script_force_async(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let forced = FORCE_ASYNC_SCRIPTS.with(|cell| cell.borrow().contains(&node.get()));
    return_value.set(v8::Boolean::new(scope, forced).into());
}

/// Sets or clears the force async flag of a script element.
pub(crate) fn script_set_force_async(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let value = arguments.get(1).boolean_value(scope);
    FORCE_ASYNC_SCRIPTS.with(|cell| {
        let mut forced = cell.borrow_mut();
        if value {
            forced.insert(node.get());
        } else {
            forced.remove(&node.get());
        }
    });
}

/// Marks a script element as having the force async flag set.
pub(crate) fn mark_script_force_async(node: NodeId) {
    FORCE_ASYNC_SCRIPTS.with(|cell| {
        cell.borrow_mut().insert(node.get());
    });
}

/// Returns whether a script element has the force async flag set.
pub(crate) fn script_has_force_async(node: NodeId) -> bool {
    FORCE_ASYNC_SCRIPTS.with(|cell| cell.borrow().contains(&node.get()))
}

/// Marks every script element under `root` as already started.
///
/// A host runs the scripts of a parsed document itself, so a later tree write
/// that connects such a script must not run it a second time.
pub(crate) fn mark_subtree(root: NodeId) {
    let scripts = crate::with_session(|session| {
        let document = &session.document;
        let mut scripts = Vec::new();
        let mut stack = vec![root];
        while let Some(current) = stack.pop() {
            let Some(node) = document.node(current) else {
                continue;
            };
            if let Some(element) = node.data().as_element()
                && element.name() == "script"
                && matches!(element.namespace(), Namespace::Html | Namespace::Svg)
            {
                // An empty script without a source did not start: a later
                // write of text into it still runs it.
                let has_source = element.attributes().iter().any(|attribute| {
                    attribute.name() == "src"
                        || (element.namespace() == Namespace::Svg && attribute.name() == "href")
                });
                let has_text = !document
                    .text_content(current)
                    .unwrap_or_default()
                    .is_empty();
                if has_source || has_text {
                    scripts.push(current.get());
                }
            }
            if matches!(node.data(), zip_dom::NodeData::TemplateContents) {
                continue;
            }
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
        scripts
    })
    .unwrap_or_default();
    STARTED_SCRIPTS.with(|cell| {
        let mut started = cell.borrow_mut();
        for id in scripts {
            started.insert(id);
        }
    });
}

/// Returns whether a script element already started.
pub(crate) fn script_started(node: NodeId) -> bool {
    STARTED_SCRIPTS.with(|cell| cell.borrow().contains(&node.get()))
}

/// Marks a cloned script element as already started.
pub(crate) fn mark_script_started(node: NodeId) {
    STARTED_SCRIPTS.with(|cell| {
        cell.borrow_mut().insert(node.get());
    });
}

/// Drops the started and force async sets with the realms of the page.
pub(crate) fn clear() {
    STARTED_SCRIPTS.clear_active();
    FORCE_ASYNC_SCRIPTS.clear_active();
}
