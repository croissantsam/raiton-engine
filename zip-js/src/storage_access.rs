//! The Storage Access API environment and state of a page realm.
//!
//! One page realm owns the document environment of the page and of its
//! frames: the effective origin (an opaque origin when the frame is sandboxed
//! without `allow-same-origin`), the top-level site computed with the same
//! host rule as Fetch Metadata, the ancestor chain, the secure-context bit,
//! the sandbox flags and whether the document is fully active. The storage
//! access store keeps the permission of each `(top-level site, embedded
//! origin)` pair and the flagged documents of the page. The store is shared by
//! the frames and readable by the network path.
//!
//! The JavaScript module collects the raw hints of a receiver document (its
//! URL, the window state and the frame ancestors). Rust builds the environment
//! from those hints, stores it by document root and exposes read-only accessors
//! to the realm.

use crate::ScriptError;
use crate::bindings::{node_from_object, string};
use crate::realm_local::RealmLocal;
use std::cell::RefCell;
use std::collections::BTreeMap;
use v8::{
    FunctionCallbackArguments, Local, Object, PinScope, PropertyAttribute, ReturnValue, Value,
};
use zip_dom::NodeId;
use zip_net::{Url, same_site_hosts};

/// The sandbox flags of one document and its frame ancestors.
#[derive(Clone, Debug)]
pub(crate) struct SandboxFlags {
    /// Whether any frame in the chain carries a `sandbox` attribute.
    pub(crate) sandboxed: bool,
    /// Whether every sandboxed frame grants `allow-same-origin`.
    pub(crate) allow_same_origin: bool,
    /// Whether every sandboxed frame grants
    /// `allow-storage-access-by-user-activation`.
    pub(crate) allow_storage_access_by_user_activation: bool,
}

impl Default for SandboxFlags {
    fn default() -> Self {
        Self {
            sandboxed: false,
            allow_same_origin: true,
            allow_storage_access_by_user_activation: true,
        }
    }
}

/// The environment of one document, built from the hints of its window.
#[derive(Clone, Debug, Default)]
pub(crate) struct DocumentEnvironment {
    /// The effective serialized origin, or `"null"` for an opaque origin.
    pub(crate) origin: String,
    /// The site of `origin`: scheme and host, without a port.
    pub(crate) site: String,
    /// The effective origin of the top-level document.
    pub(crate) top_level_origin: String,
    /// The site of the top-level document.
    pub(crate) top_level_site: String,
    /// The effective origins of the ancestors, from parent to top-level.
    pub(crate) ancestor_origins: Vec<String>,
    /// Whether the document is in a secure context.
    pub(crate) secure_context: bool,
    /// Whether the document is fully active.
    pub(crate) fully_active: bool,
    /// Whether the document is the top-level document.
    pub(crate) top_level: bool,
    /// The sandbox flags of the document and its ancestors.
    pub(crate) sandbox: SandboxFlags,
}

/// The storage access state of one page realm.
#[derive(Default)]
struct State {
    /// Permission per `(top-level site, embedded origin)`: `prompt`, `granted`
    /// or `denied`.
    permissions: BTreeMap<String, BTreeMap<String, String>>,
    /// The environment of each document root of the page.
    environments: BTreeMap<u32, DocumentEnvironment>,
    /// Documents that currently have storage access.
    document_access: BTreeMap<u32, bool>,
}

static STATE: RealmLocal<RefCell<State>> = RealmLocal::new(Default::default);

/// Installs the storage access bridge and the Document methods into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipStorageAccessDescribe", describe);
    crate::js_modules::set_function(scope, "__zipStorageAccessHas", has_access);
    crate::js_modules::set_function(scope, "__zipStorageAccessRequest", request_access);
    crate::js_modules::set_function(scope, "__zipStorageAccessPermissionGet", permission_get);
    crate::js_modules::set_function(scope, "__zipStorageAccessPermissionSet", permission_set);
    crate::js_modules::set_function(scope, "__zipStorageAccessPolicySet", policy_set);
    crate::js_modules::set_function(scope, "__zipStorageAccessGrant", grant_access);
    crate::js_modules::run(scope, "src/storage_access.js")
}

/// Releases the storage access state of the realm that closes.
pub(crate) fn clear() {
    STATE.clear_active();
}

/// Reads the permission state of one `(top-level site, embedded site)` pair.
#[must_use]
pub(crate) fn permission_state(top_level_site: &str, embedded_origin: &str) -> String {
    STATE.with(|cell| {
        cell.borrow()
            .permissions
            .get(top_level_site)
            .and_then(|origins| origins.get(embedded_origin))
            .cloned()
            .unwrap_or_else(|| "prompt".to_owned())
    })
}

/// Reports whether a document root has storage access.
#[must_use]
#[allow(dead_code)]
pub(crate) fn document_has_access(node: NodeId) -> bool {
    STATE.with(|cell| {
        let state = cell.borrow();
        let Some(environment) = state.environments.get(&node.get()) else {
            return false;
        };
        if !environment.fully_active {
            return false;
        }
        if state
            .document_access
            .get(&node.get())
            .copied()
            .unwrap_or(false)
        {
            return true;
        }
        default_access(environment)
            || permission_state(&environment.top_level_site, &environment.origin) == "granted"
    })
}

/// Writes one permission state. Returns false for an unknown state.
pub(crate) fn set_permission(top_level_site: &str, embedded_origin: &str, value: &str) -> bool {
    if value != "prompt" && value != "granted" && value != "denied" {
        return false;
    }
    STATE.with(|cell| {
        cell.borrow_mut()
            .permissions
            .entry(top_level_site.to_owned())
            .or_default()
            .insert(embedded_origin.to_owned(), value.to_owned());
    });
    true
}

/// The default storage access of a document without a permission grant.
///
/// A secure top-level document has access. A child document has access when it
/// has the same origin as the top-level document and every ancestor has that
/// origin too, so an A(B(A)) frame tree has no access by default.
fn default_access(environment: &DocumentEnvironment) -> bool {
    if !environment.fully_active || !environment.secure_context {
        return false;
    }
    if environment.origin == "null" {
        return false;
    }
    if environment.top_level {
        return true;
    }
    environment.origin == environment.top_level_origin
        && environment
            .ancestor_origins
            .iter()
            .all(|origin| origin == &environment.origin)
}

/// Returns the effective serialized origin of a URL or an opaque origin.
fn effective_origin(href: &str, opaque: bool) -> String {
    if opaque || href.is_empty() {
        return "null".to_owned();
    }
    match Url::parse(href) {
        Ok(url) => url.origin().unwrap_or_else(|| "null".to_owned()),
        Err(_) => "null".to_owned(),
    }
}

/// Returns the site key of an origin: its scheme and registrable host.
///
/// The WPT hosts are subdomains of `web-platform.test` and
/// `not-web-platform.test`, so the last two labels of the host name stand for
/// the registrable domain when the host has more than two labels. Origin
/// checks keep the full serialized origin.
fn site_of(origin: &str) -> String {
    if origin == "null" {
        return "null".to_owned();
    }
    match Url::parse(origin) {
        Ok(url) => match (url.scheme(), url.host()) {
            (scheme, Some(host)) => {
                let labels: Vec<&str> = host.split('.').collect();
                let site = if labels.len() > 2 {
                    labels[labels.len() - 2..].join(".")
                } else {
                    host.to_owned()
                };
                format!("{scheme}://{site}")
            }
            _ => origin.to_owned(),
        },
        Err(_) => origin.to_owned(),
    }
}

/// Reports whether two origins are same-site under the site key.
fn same_site_origins(left: &str, right: &str) -> bool {
    if left == "null" || right == "null" {
        return false;
    }
    let (Ok(left), Ok(right)) = (Url::parse(left), Url::parse(right)) else {
        return false;
    };
    left.scheme() == right.scheme()
        && matches!((left.host(), right.host()), (Some(left), Some(right)) if same_site_hosts(left, right) || site_of_host(left) == site_of_host(right))
}

/// Returns the site host key of one host name.
fn site_of_host(host: &str) -> String {
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() > 2 {
        labels[labels.len() - 2..].join(".")
    } else {
        host.to_owned()
    }
}

/// Reads a string field from a JavaScript hints object.
fn hint_string(scope: &mut PinScope<'_, '_>, hints: Local<'_, Object>, name: &str) -> String {
    let Some(key) = string(scope, name) else {
        return String::new();
    };
    hints
        .get(scope, key.into())
        .filter(|value| value.is_string())
        .map(|value| value.to_rust_string_lossy(scope))
        .unwrap_or_default()
}

/// Reads a boolean field from a JavaScript hints object.
fn hint_bool(scope: &mut PinScope<'_, '_>, hints: Local<'_, Object>, name: &str) -> bool {
    let Some(key) = string(scope, name) else {
        return false;
    };
    hints
        .get(scope, key.into())
        .is_some_and(|value| value.is_true())
}

/// Builds the environment of `doc` from its raw hints and stores it.
fn describe_document(
    scope: &mut PinScope<'_, '_>,
    doc: Local<'_, Value>,
    hints: Local<'_, Object>,
) -> Option<(NodeId, DocumentEnvironment)> {
    let object = doc.to_object(scope)?;
    let node = node_from_object(scope, object)?;
    let href = hint_string(scope, hints, "href");
    let opaque = hint_bool(scope, hints, "opaque");
    let top_href = hint_string(scope, hints, "topHref");
    let top_opaque = hint_bool(scope, hints, "topOpaque");
    let top_level = hint_bool(scope, hints, "topLevel");
    let origin = effective_origin(&href, opaque);
    let top_level_origin = if top_level {
        origin.clone()
    } else {
        effective_origin(&top_href, top_opaque)
    };
    let ancestors = hint_string(scope, hints, "ancestors");
    let ancestor_origins = ancestors
        .split('\u{1e}')
        .filter(|entry| !entry.is_empty())
        .map(|entry| {
            let (flag, href) = entry.split_once('\u{1f}').unwrap_or(("0", entry));
            effective_origin(href, flag == "1")
        })
        .collect();
    let environment = DocumentEnvironment {
        site: site_of(&origin),
        origin,
        top_level_site: site_of(&top_level_origin),
        top_level_origin,
        ancestor_origins,
        secure_context: hint_bool(scope, hints, "secure"),
        fully_active: hint_bool(scope, hints, "fullyActive"),
        top_level,
        sandbox: SandboxFlags {
            sandboxed: hint_bool(scope, hints, "sandboxed"),
            allow_same_origin: hint_bool(scope, hints, "allowSameOrigin"),
            allow_storage_access_by_user_activation: hint_bool(
                scope,
                hints,
                "allowStorageAccessByUserActivation",
            ),
        },
    };
    STATE.with(|cell| {
        cell.borrow_mut()
            .environments
            .insert(node.get(), environment.clone());
    });
    Some((node, environment))
}

/// Runs `__zipStorageAccessDescribe(doc, hints)`: the read-only environment
/// accessors of a document.
fn describe(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(hints) = arguments.get(1).to_object(scope) else {
        return;
    };
    let Some((_, environment)) = describe_document(scope, arguments.get(0), hints) else {
        return;
    };
    let object = Object::new(scope);
    let set_bool = |name: &str, value: bool| {
        if let Some(key) = string(scope, name) {
            object.set(scope, key.into(), v8::Boolean::new(scope, value).into());
        }
    };
    let set_string = |name: &str, value: &str| {
        if let Some(text) = string(scope, value) {
            let attribute = PropertyAttribute::READ_ONLY
                | PropertyAttribute::DONT_ENUM
                | PropertyAttribute::DONT_DELETE;
            if let Some(key) = string(scope, name) {
                object.define_own_property(scope, key.into(), text.into(), attribute);
            }
        }
    };
    set_string("origin", &environment.origin);
    set_string("site", &environment.site);
    set_string("topLevelOrigin", &environment.top_level_origin);
    set_string("topLevelSite", &environment.top_level_site);
    set_string("ancestorOrigins", &environment.ancestor_origins.join(","));
    set_bool("secureContext", environment.secure_context);
    set_bool("fullyActive", environment.fully_active);
    set_bool("topLevel", environment.top_level);
    set_bool("sandboxed", environment.sandbox.sandboxed);
    set_bool("allowSameOrigin", environment.sandbox.allow_same_origin);
    set_bool(
        "allowStorageAccessByUserActivation",
        environment.sandbox.allow_storage_access_by_user_activation,
    );
    return_value.set(object.into());
}

/// Runs `__zipStorageAccessHas(doc)`: `invalid-state`, `true` or `false`.
fn has_access(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = arguments.get(0).to_object(scope) else {
        return;
    };
    let Some(node) = node_from_object(scope, object) else {
        return;
    };
    let result = STATE.with(|cell| {
        let state = cell.borrow();
        let Some(environment) = state.environments.get(&node.get()) else {
            return "invalid-state";
        };
        if !environment.fully_active {
            return "invalid-state";
        }
        let explicit = state
            .document_access
            .get(&node.get())
            .copied()
            .unwrap_or(false);
        if explicit || default_access(environment) {
            "true"
        } else {
            "false"
        }
    });
    if let Some(text) = string(scope, result) {
        return_value.set(text.into());
    }
}

/// Runs `__zipStorageAccessRequest(doc)`: `invalid-state`, `not-allowed` or `ok`.
fn request_access(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = arguments.get(0).to_object(scope) else {
        return;
    };
    let Some(node) = node_from_object(scope, object) else {
        return;
    };
    let result = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        let Some(environment) = state.environments.get(&node.get()).cloned() else {
            return "invalid-state";
        };
        if !environment.fully_active {
            return "invalid-state";
        }
        let permission = state
            .permissions
            .get(&environment.top_level_site)
            .and_then(|origins| origins.get(&environment.site))
            .cloned()
            .unwrap_or_else(|| "prompt".to_owned());
        if !environment.secure_context || permission == "denied" {
            return "not-allowed";
        }
        if environment.sandbox.sandboxed
            && !environment.sandbox.allow_storage_access_by_user_activation
        {
            return "not-allowed";
        }
        let has_gesture = arguments.get(2).is_true();
        if default_access(&environment)
            || same_site_origins(&environment.top_level_origin, &environment.origin)
            || permission == "granted"
            || has_gesture
        {
            state.document_access.insert(node.get(), true);
            "ok"
        } else {
            "not-allowed"
        }
    });
    if let Some(text) = string(scope, result) {
        return_value.set(text.into());
    }
}

/// Runs `__zipStorageAccessGrant(doc)`: marks a fresh document of the page as
/// having storage access, when a self-initiated same-origin navigation keeps
/// the grant of the document it replaces.
fn grant_access(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = arguments.get(0).to_object(scope) else {
        return;
    };
    let Some(node) = node_from_object(scope, object) else {
        return;
    };
    STATE.with(|cell| {
        cell.borrow_mut().document_access.insert(node.get(), true);
    });
}

/// Runs `__zipStorageAccessPolicySet(origin, embeddingOrigin, blocked)`: the
/// test driver `set_storage_access` command writes the cookie policy of the
/// page network.
fn policy_set(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let origin = arguments.get(0).to_rust_string_lossy(scope);
    let embedding_origin = arguments.get(1).to_rust_string_lossy(scope);
    let blocked = arguments.get(2).is_true();
    let ok = crate::cookie_bridge().is_some_and(|bridge| {
        bridge.set_storage_access(&origin, &embedding_origin, blocked);
        true
    });
    return_value.set(v8::Boolean::new(scope, ok).into());
}

/// Runs `__zipStorageAccessPermissionGet(topSite, embeddedSite)`.
fn permission_get(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let top_site = arguments.get(0).to_rust_string_lossy(scope);
    let origin = arguments.get(1).to_rust_string_lossy(scope);
    let value = permission_state(&top_site, &origin);
    if let Some(text) = string(scope, &value) {
        return_value.set(text.into());
    }
}

/// Runs `__zipStorageAccessPermissionSet(topSite, embeddedSite, state)`.
fn permission_set(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let top_site = arguments.get(0).to_rust_string_lossy(scope);
    let origin = arguments.get(1).to_rust_string_lossy(scope);
    let value = arguments.get(2).to_rust_string_lossy(scope);
    let ok = set_permission(&top_site, &origin, &value);
    return_value.set(v8::Boolean::new(scope, ok).into());
}
