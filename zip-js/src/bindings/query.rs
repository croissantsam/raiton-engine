//! The selector queries over a node wrapper.
//!
//! See `super` for the feature-module contract.

use super::super::dom;
use super::super::with_session;
use super::support::*;
use super::wrapper::*;
use v8::{FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Runs a selector query for one node.
pub(crate) fn node_query_selector(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let target = target_fragment(scope, node);
    let shadow = shadow_host(scope, node).map(|host| (node, host));
    let owner = crate::realm::node_document_of(node);
    let found = with_session(|session| {
        zip_style::query_selector_with_shadow_and_owner(
            &session.document,
            node,
            &selector,
            target.as_deref(),
            shadow,
            owner,
        )
    });
    match found {
        Some(Ok(Some(found))) => return_value.set(node_object(scope, found).into()),
        Some(Ok(None)) => return_value.set(v8::null(scope).into()),
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}
/// Runs a selector query for one node and returns every match.
pub(crate) fn node_query_all(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let target = target_fragment(scope, node);
    let owner = crate::realm::node_document_of(node);
    let found = with_session(|session| {
        zip_style::query_selector_all_with_target_and_owner(
            &session.document,
            node,
            &selector,
            target.as_deref(),
            owner,
        )
    });
    match found {
        Some(Ok(nodes)) => {
            let array = v8::Array::new(scope, nodes.len() as i32);
            for (index, child) in nodes.iter().enumerate() {
                let object = node_object(scope, *child);
                array.set_index(scope, index as u32, object.into());
            }
            return_value.set(array.into());
        }
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}
/// Runs `matches` for one node.
pub(crate) fn node_matches(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let target = target_fragment(scope, node);
    let owner = crate::realm::node_document_of(node);
    match with_session(|session| {
        zip_style::matches_with_target_and_owner(
            &session.document,
            node,
            &selector,
            target.as_deref(),
            owner,
        )
    }) {
        Some(Ok(found)) => return_value.set(v8::Boolean::new(scope, found).into()),
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}
/// Runs `closest` for one node.
pub(crate) fn node_closest(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let target = target_fragment(scope, node);
    let owner = crate::realm::node_document_of(node);
    let found = with_session(|session| {
        zip_style::closest_with_target_and_owner(
            &session.document,
            node,
            &selector,
            target.as_deref(),
            owner,
        )
    });
    match found {
        Some(Ok(Some(found))) => return_value.set(node_object(scope, found).into()),
        Some(Ok(None)) => return_value.set(v8::null(scope).into()),
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}

/// Parses one selector list and returns its canonical CSSOM text, or null
/// when the selector is invalid.
pub(crate) fn parse_selector(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let selector = arguments.get(0).to_rust_string_lossy(scope);
    match zip_css::parse_selector_list(&selector) {
        Ok(list) => {
            let text = list.to_css();
            if let Some(value) = v8::String::new(scope, &text) {
                return_value.set(value.into());
            }
        }
        Err(_) => return_value.set(v8::null(scope).into()),
    }
}

/// Reports whether a selector parses as one selector list.
pub(crate) fn supports_selector(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let selector = arguments.get(0).to_rust_string_lossy(scope);
    let valid = zip_css::parse_selector_list_strict(&selector).is_ok_and(|list| list.len() == 1);
    return_value.set(v8::Boolean::new(scope, valid).into());
}

/// Returns the host element when `node` is a shadow root.
fn shadow_host(scope: &mut PinScope<'_, '_>, node: NodeId) -> Option<NodeId> {
    let global = scope.get_current_context().global(scope);
    let hook = crate::js_modules::lookup(scope, "__zipShadowHost")?;
    let hook = Local::<v8::Function>::try_from(hook).ok()?;
    let object = node_object(scope, node);
    let result = hook.call(scope, global.into(), &[object.into()])?;
    if !result.is_object() {
        return None;
    }
    node_from_object(scope, result.to_object(scope)?)
}

/// Turns a selector failure into a JavaScript `SyntaxError`.
pub(crate) fn throw_syntax_error(scope: &PinScope<'_, '_>, error: &zip_style::SelectorError) {
    throw_dom_exception(scope, "SyntaxError", &error.to_string());
}

/// Returns the decoded URL fragment of the document that holds `node`.
///
/// A node that hangs in no document tree reads the URL of the page document,
/// because its owner document is that page.
fn target_fragment(scope: &mut PinScope<'_, '_>, node: NodeId) -> Option<String> {
    let root = with_session(|session| {
        let document = &session.document;
        let mut current = node;
        loop {
            match document.node(current).and_then(|node| node.parent()) {
                Some(parent) => current = parent,
                None => {
                    let is_document = dom::kind(document, current) == Some(dom::NodeKind::Document);
                    return Some(if is_document { current } else { session.page });
                }
            }
        }
    })
    .flatten()?;
    // A frame document notes the address of its own frame on its window, and
    // the URL property of that document may still answer about:blank.
    if let Some(host) = crate::js_modules::host(scope)
        && let Some(key) = string(scope, "__zipTargetFragment")
        && let Some(value) = host.get(scope, key.into())
        && value.is_string()
    {
        let fragment = value.to_rust_string_lossy(scope);
        if !fragment.is_empty() {
            return Some(fragment);
        }
    }
    let is_page = with_session(|session| session.page == root).unwrap_or(false);
    if is_page {
        let url = crate::document_url();
        if !url.is_empty() {
            return fragment_of(&url);
        }
    }
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "__zipRealmDocumentUrl")
        && let Some(value) = global.get(scope, key.into())
        && value.is_string()
    {
        let url = value.to_rust_string_lossy(scope);
        if url != "about:blank" {
            return fragment_of(&url);
        }
    }
    let document = node_object(scope, root);
    let key = string(scope, "URL")?;
    let url = document.get(scope, key.into())?;
    if !url.is_string() {
        return None;
    }
    let url = url.to_rust_string_lossy(scope);
    fragment_of(&url)
}

/// Returns the decoded fragment of a URL, or `None` when it has none.
fn fragment_of(url: &str) -> Option<String> {
    let (_, fragment) = url.split_once('#')?;
    Some(percent_decode(fragment))
}

/// Decodes the percent-encoded bytes of a URL fragment as UTF-8.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut output = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && let (Some(high), Some(low)) = (hex(bytes[index + 1]), hex(bytes[index + 2]))
        {
            output.push(high * 16 + low);
            index += 3;
            continue;
        }
        output.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&output).into_owned()
}

/// Returns the value of one hexadecimal digit.
fn hex(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}
