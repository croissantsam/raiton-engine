//! `document.cookie`, `document.URL` and the page location.
//!
//! The feature-module contract is in [`super`]. The cookie jar belongs to the
//! host, because the transport owns it: this module declares [`CookieBridge`],
//! a host installs one with [`set_bridge`], and the accessor asks it for the
//! cookies of the page URL. With no bridge a read gives `""` and a write does
//! nothing, which is a page with no cookie store.
//!
//! The page URL comes from [`set_document_url`], which the engine sets when it
//! opens the realm from the committed URL of the page. A host that sets none
//! falls back to `location.href`, so the WPT harness, which gives a page a
//! plain `location`, still resolves a cookie domain and path.
//!
//! The write passes the string to the jar unchanged: the attribute rules of
//! RFC 6265 belong to the jar, not to this binding. The read hides `HttpOnly`
//! cookies, because a script must not see them.

use crate::ScriptError;
use crate::bindings::{error, string};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The cookie store that a host lends to a page realm.
///
/// The two calls carry the URL of the document, so one bridge serves every page
/// of a host and the jar decides what belongs to that URL.
pub trait CookieBridge: Send + Sync {
    /// Returns the cookies to send to `url`, as `name=value` joined by `; `.
    ///
    /// It returns the form that `document.cookie` shows, so no `HttpOnly`
    /// cookie appears in it.
    fn cookies_for(&self, url: &str) -> String;

    /// Stores one `Set-Cookie` style field for the document at `url`.
    fn store_cookie(&self, url: &str, field: &str);

    /// Returns the cookies to send to `url` from the document context given.
    ///
    /// The default keeps the unpartitioned behavior for a host with no
    /// storage access policy.
    fn cookies_for_document(
        &self,
        url: &str,
        _top_level_origin: &str,
        _document_origin: &str,
        _has_access: bool,
    ) -> String {
        self.cookies_for(url)
    }

    /// Stores one `Set-Cookie` style field for the document context given.
    fn store_cookie_document(
        &self,
        url: &str,
        field: &str,
        _top_level_origin: &str,
        _document_origin: &str,
        _has_access: bool,
    ) {
        self.store_cookie(url, field);
    }

    /// Records one storage access rule of the test driver.
    fn set_storage_access(&self, _origin: &str, _embedding_origin: &str, _blocked: bool) {}
}

/// The accessor of one realm, compiled after the bindings built `document`.
const ACCESSOR: &str = r#"
(function (zipHost) {
  'use strict';

  if (zipHost.__zipCookieAccessor === true) {
    return;
  }
  zipHost.__zipCookieAccessor = true;

  function url() {
    // A frame document has a URL of its own, and the jar must see that path:
    // a cookie set at `/cookies/resources/` belongs to the frame, not to the
    // page that holds it.
    var window_state = globalThis[Symbol.for('zip.window.state')];
    var realm = window_state !== undefined && window_state !== null ? window_state.realmDocumentUrl : undefined;
    if (typeof realm === 'string' && realm.length > 0) {
      return realm;
    }
    var page = zipHost.__zipDocumentUrl();
    if (typeof page === 'string' && page.length > 0) {
      return page;
    }
    var location = globalThis.location;
    if (location && typeof location.href === 'string') {
      return location.href;
    }
    return '';
  }

  // The storage access context of the document, when the module installed
  // one: its top-level origin, its own origin and whether it has access.
  function context() {
    var state = globalThis[Symbol.for('zip.window.state')];
    if (state && typeof state.storageAccessContext === 'function') {
      try {
        var value = state.storageAccessContext();
        if (value && typeof value === 'object') return value;
      } catch (error) {}
    }
    return null;
  }

  var doc = globalThis.document;
  if (doc) {
    try {
      Object.defineProperty(doc, 'cookie', {
        get: function () {
          var c = context();
          return zipHost.__zipCookieRead(
            url(),
            c ? String(c.topLevelOrigin || '') : '',
            c ? String(c.origin || '') : '',
            c ? c.hasAccess === true : false
          );
        },
        set: function (value) {
          var c = context();
          zipHost.__zipCookieWrite(
            url(),
            String(value),
            c ? String(c.topLevelOrigin || '') : '',
            c ? String(c.origin || '') : '',
            c ? c.hasAccess === true : false
          );
        },
        configurable: true,
        enumerable: true
      });
    } catch (error) {}
    try {
      Object.defineProperty(doc, 'URL', {
        get: function () { return url(); },
        configurable: true,
        enumerable: true
      });
    } catch (error) {}
    try {
      Object.defineProperty(doc, 'documentURI', {
        get: function () { return url(); },
        configurable: true,
        enumerable: true
      });
    } catch (error) {}
    // `document.location` is the location of the page, the same object as the
    // `location` global.
    try {
      Object.defineProperty(doc, 'location', {
        get: function () {
          return globalThis.location === undefined ? null : globalThis.location;
        },
        configurable: true,
        enumerable: true
      });
    } catch (error) {}
  }

  // A host that gives no `location` still gets one, built from the page URL.
  // The WPT harness assigns its own object after this, and its `href` is the
  // same string.
  if (!globalThis.location && typeof globalThis.URL === 'function') {
    var here = url();
    try {
      var parsed = new URL(here);
      globalThis.location = {
        href: parsed.href,
        origin: parsed.origin,
        protocol: parsed.protocol,
        host: parsed.host,
        hostname: parsed.hostname,
        port: parsed.port,
        pathname: parsed.pathname,
        search: parsed.search,
        hash: parsed.hash
      };
    } catch (error) {}
  }
})
"#;

/// Installs the cookie accessor and the page location into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipCookieRead", cookie_read);
    crate::js_modules::set_function(scope, "__zipCookieWrite", cookie_write);
    crate::js_modules::set_function(scope, "__zipDocumentUrl", document_url);
    crate::js_modules::run_with_host(scope, ACCESSOR)
        .ok_or_else(|| error("cannot install the cookies"))
}

/// Runs `__zipCookieRead`: the cookies of one URL, as the page sees them.
fn cookie_read(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let top_level = arguments.get(1).to_rust_string_lossy(scope);
    let document_origin = arguments.get(2).to_rust_string_lossy(scope);
    let has_access = arguments.get(3).is_true();
    let cookies = crate::cookie_bridge()
        .map(|bridge| {
            if top_level.is_empty() {
                bridge.cookies_for(&url)
            } else {
                bridge.cookies_for_document(&url, &top_level, &document_origin, has_access)
            }
        })
        .unwrap_or_default();
    if let Some(text) = string(scope, &cookies) {
        return_value.set(text.into());
    }
}

/// Runs `__zipCookieWrite`: hands one field to the jar.
fn cookie_write(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let field = arguments.get(1).to_rust_string_lossy(scope);
    let top_level = arguments.get(2).to_rust_string_lossy(scope);
    let document_origin = arguments.get(3).to_rust_string_lossy(scope);
    let has_access = arguments.get(4).is_true();
    if let Some(bridge) = crate::cookie_bridge() {
        if top_level.is_empty() {
            bridge.store_cookie(&url, &field);
        } else {
            bridge.store_cookie_document(&url, &field, &top_level, &document_origin, has_access);
        }
    }
}

/// Runs `__zipDocumentUrl`: the URL of the page, or an empty string.
fn document_url(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = crate::document_url();
    if let Some(text) = string(scope, &url) {
        return_value.set(text.into());
    }
}
