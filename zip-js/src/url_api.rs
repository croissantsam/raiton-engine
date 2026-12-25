//! `URL`: the page view of the URL parser.
//!
//! The feature-module contract is in [`super`]. The parsing belongs to the
//! `whatwg-url-parser` brick, which `zip-net` re-exports, so this module adds
//! no URL rule of its own: it bridges one parse and one setter to JavaScript and
//! the class keeps the fields.
//!
//! The bridge returns the eleven fields of a parsed URL in one string, with a
//! NUL between them. A URL cannot hold a NUL in any component, so the form is
//! unambiguous. A failure is `null`, and the constructor throws `TypeError`, as
//! the standard says.
//!
//! A base that is not a string is read through its `href` when it has one. The
//! harness gives a page a plain `location` object, and a browser turns one into
//! the href of the location.

use crate::ScriptError;
use crate::bindings::{error, string};
use std::cell::RefCell;
use v8::{FunctionCallbackArguments, Global, Local, PinScope, ReturnValue, Value};
use zip_net::Url;

/// The object URL table of one page realm.
type ObjectUrls = RefCell<Vec<(String, Global<Value>)>>;

/// Object URLs of the page realm and its frame realms, so a page can use a
/// blob URL that a popup or a frame created.
static OBJECT_URLS: crate::realm_local::RealmLocal<ObjectUrls> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Drops the object URLs of the realm that closes.
pub(crate) fn clear() {
    OBJECT_URLS.clear_active();
}

/// The `URL` class of one realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  if (zipHost.__zipUrlClasses === true) {
    return;
  }
  zipHost.__zipUrlClasses = true;

  var FIELDS = ['href', 'origin', 'protocol', 'username', 'password', 'host',
                'hostname', 'port', 'pathname', 'search', 'hash'];
  var PARTS = new WeakMap();
  var OBJECT_URLS = new Map();
  var OBJECT_URL_ID = 0;
  function objectPut(url, blob) {
    if (typeof zipHost.__zipObjectUrlPut === 'function') {
      zipHost.__zipObjectUrlPut(url, blob);
    } else {
      OBJECT_URLS.set(url, blob);
    }
  }
  function objectGet(url) {
    if (typeof zipHost.__zipObjectUrlGet === 'function') {
      var found = zipHost.__zipObjectUrlGet(url);
      return found === null ? undefined : found;
    }
    return OBJECT_URLS.get(url);
  }
  function objectDelete(url) {
    if (typeof zipHost.__zipObjectUrlDelete === 'function') {
      zipHost.__zipObjectUrlDelete(url);
    } else {
      OBJECT_URLS.delete(url);
    }
  }

  function partsOf(object) {
    var parts = PARTS.get(object);
    if (parts === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return parts;
  }

  function split(flat) {
    var fields = flat.split('\u0000');
    var parts = {};
    for (var index = 0; index < FIELDS.length; index++) {
      parts[FIELDS[index]] = fields[index] === undefined ? '' : fields[index];
    }
    return parts;
  }

  function baseText(base) {
    if (base === undefined || base === null) {
      return null;
    }
    if (typeof base === 'string') {
      return base;
    }
    if (typeof base.href === 'string') {
      return base.href;
    }
    return String(base);
  }

  function URL(input, base) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'URL': use 'new'");
    }
    var flat = zipHost.__zipUrlParse(String(input), baseText(base));
    if (typeof flat !== 'string') {
      throw new TypeError("Failed to construct 'URL': Invalid URL");
    }
    PARTS.set(this, split(flat));
  }

  FIELDS.forEach(function (name) {
    Object.defineProperty(URL.prototype, name, {
      get: function () { return partsOf(this)[name]; },
      set: function (value) {
        if (name === 'origin') {
          return;
        }
        var parts = partsOf(this);
        if (name === 'href') {
          var flat = zipHost.__zipUrlParse(String(value), null);
          if (typeof flat === 'string') {
            PARTS.set(this, split(flat));
          }
          return;
        }
        var next = zipHost.__zipUrlSet(parts.href, name, String(value));
        if (typeof next === 'string') {
          PARTS.set(this, split(next));
        }
      },
      configurable: true
    });
  });

  URL.prototype.toString = function toString() {
    return partsOf(this).href;
  };
  URL.prototype.toJSON = function toJSON() {
    return partsOf(this).href;
  };
  URL.canParse = function canParse(input, base) {
    if (arguments.length < 1) {
      return false;
    }
    return typeof zipHost.__zipUrlParse(String(input), baseText(base)) === 'string';
  };
  URL.createObjectURL = function createObjectURL(blob) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'createObjectURL': 1 argument required");
    }
    if (typeof Blob !== 'undefined' && !(blob instanceof Blob)) {
      throw new TypeError("Failed to execute 'createObjectURL': the argument is not a Blob");
    }
    var origin = '';
    var opaque = false;
    try {
      var state = globalThis[Symbol.for('zip.window.state')];
      opaque = state !== null && state !== undefined && state.opaqueOrigin === true;
    } catch (error) {}
    if (!opaque) {
      try {
        if (typeof location === 'object' && location !== null &&
            typeof location.origin === 'string' && location.origin !== '' &&
            location.origin !== 'null') {
          origin = location.origin;
        }
      } catch (error) {}
      if (origin === '' && typeof document === 'object' && document !== null &&
          typeof document.URL === 'string' && document.URL !== '') {
        try {
          var parsed = new URL(document.URL);
          if (parsed.origin && parsed.origin !== 'null') origin = parsed.origin;
        } catch (error) {}
      }
    }
    if (origin === '') origin = 'null';
    var url = 'blob:' + origin + '/' + (++OBJECT_URL_ID);
    objectPut(url, blob);
    return url;
  };
  URL.revokeObjectURL = function revokeObjectURL(url) {
    objectDelete(String(url));
  };
  // A `fetch` or an `XMLHttpRequest` of this realm reads the blob behind an
  // object URL through this lookup, so the bytes never leave the realm.
  zipHost.__zipObjectUrl = function (url) { return objectGet(String(url)); };
  Object.defineProperty(URL.prototype, Symbol.toStringTag, {
    value: 'URL', configurable: true
  });

  globalThis.URL = URL;
})
"#;

/// The eleven fields of a parsed URL, with a NUL between them.
fn flatten(url: &Url) -> String {
    let scheme = url.scheme();
    let hostname = url.host().unwrap_or("");
    let host = match url.port() {
        Some(port) => format!("{hostname}:{port}"),
        None => hostname.to_owned(),
    };
    let fields = [
        url.as_str().to_owned(),
        url.origin().unwrap_or_else(|| "null".to_owned()),
        format!("{scheme}:"),
        url.username().unwrap_or("").to_owned(),
        url.password().unwrap_or("").to_owned(),
        host,
        hostname.to_owned(),
        url.port().map(|port| port.to_string()).unwrap_or_default(),
        url.path().to_owned(),
        match url.query() {
            Some(query) if !query.is_empty() => format!("?{query}"),
            _ => String::new(),
        },
        match url.fragment() {
            Some(fragment) if !fragment.is_empty() => format!("#{fragment}"),
            _ => String::new(),
        },
    ];
    fields.join("\0")
}

/// Installs `URL` and its bridge into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipUrlParse", url_parse);
    crate::js_modules::set_function(scope, "__zipUrlSet", url_set);
    crate::js_modules::set_function(scope, "__zipObjectUrlPut", object_url_put);
    crate::js_modules::set_function(scope, "__zipObjectUrlGet", object_url_get);
    crate::js_modules::set_function(scope, "__zipObjectUrlDelete", object_url_delete);
    let Some(host) = crate::js_modules::host(scope) else {
        return Err(error("cannot create the host object for the URL class"));
    };
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the URL class"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the URL class"))?;
    let value = script
        .run(scope)
        .ok_or_else(|| error("cannot install the URL class"))?;
    let Some(function) = Local::<v8::Function>::try_from(value).ok() else {
        return Err(error("cannot install the URL class"));
    };
    function
        .call(scope, host.into(), &[host.into()])
        .ok_or_else(|| error("cannot install the URL class"))?;
    Ok(())
}

/// Runs `__zipObjectUrlPut`: stores a blob under an object URL for all realms.
fn object_url_put(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let value = arguments.get(1);
    if !value.is_object() {
        return;
    }
    let handle = Global::new(scope, value);
    OBJECT_URLS.with(|cell| {
        let mut urls = cell.borrow_mut();
        urls.retain(|(existing, _)| existing != &url);
        urls.push((url, handle));
    });
}

/// Runs `__zipObjectUrlGet`: returns the blob stored under an object URL, or
/// `null` when there is none.
fn object_url_get(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let found = OBJECT_URLS.with(|cell| {
        cell.borrow()
            .iter()
            .find(|(existing, _)| existing == &url)
            .map(|(_, handle)| Local::new(scope, handle))
    });
    match found {
        Some(value) => return_value.set(value),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Runs `__zipObjectUrlDelete`: drops the blob stored under an object URL.
fn object_url_delete(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    OBJECT_URLS.with(|cell| {
        cell.borrow_mut().retain(|(existing, _)| existing != &url);
    });
}

/// Runs `__zipUrlParse`: the fields of `input` against `base`, or `null`.
fn url_parse(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let input = arguments.get(0).to_rust_string_lossy(scope);
    let base_value = arguments.get(1);
    let base = if base_value.is_null_or_undefined() {
        None
    } else {
        Some(base_value.to_rust_string_lossy(scope))
    };
    let base = base.as_deref().filter(|base| !base.is_empty());
    if let Ok(url) = Url::parse_with_base(base, &input)
        && let Some(flat) = string(scope, &flatten(&url))
    {
        return_value.set(flat.into());
    }
}

/// Runs `__zipUrlSet`: the fields after one setter, or `null`.
///
/// A setter with a value the component cannot hold leaves the URL unchanged,
/// so the fields come back as they were, as the standard says.
fn url_set(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let href = arguments.get(0).to_rust_string_lossy(scope);
    let part = arguments.get(1).to_rust_string_lossy(scope);
    let value = arguments.get(2).to_rust_string_lossy(scope);
    let Ok(mut url) = Url::parse(&href) else {
        return;
    };
    match part.as_str() {
        "protocol" => url.set_protocol(&value),
        "username" => url.set_username(&value),
        "password" => url.set_password(&value),
        "host" => url.set_host(&value),
        "hostname" => url.set_hostname(&value),
        "port" => url.set_port(&value),
        "pathname" => url.set_pathname(&value),
        "search" => url.set_search(&value),
        "hash" => url.set_hash(&value),
        _ => return,
    }
    if let Some(flat) = string(scope, &flatten(&url)) {
        return_value.set(flat.into());
    }
}
