//! The `Origin` interface: an origin from a URL, a window or a link.
//!
//! The constructor makes an opaque origin. `Origin.from` accepts a URL string,
//! a `URL`, an `Origin`, a window or a hyperlink element and returns an opaque
//! or tuple origin. Two opaque origins are never same-origin, even when a URL
//! made both; a tuple origin compares its scheme, host and port.

use super::bindings::{error, string};
use crate::ScriptError;
use v8::PinScope;

/// The `Origin` class and its static method.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var ORIGINS = new WeakMap();

  function Origin() {
    if (!(this instanceof Origin)) {
      throw new TypeError("Failed to construct 'Origin': requires 'new'");
    }
    ORIGINS.set(this, null);
  }
  Object.defineProperty(Origin.prototype, Symbol.toStringTag, {
    value: 'Origin', configurable: true
  });
  Object.defineProperty(Origin.prototype, 'opaque', {
    get: function () {
      if (!ORIGINS.has(this)) throw new TypeError('Illegal invocation');
      return ORIGINS.get(this) === null;
    },
    enumerable: true,
    configurable: true
  });

  function tupleKey(value) {
    var index = String(value).indexOf('://');
    if (index < 0) return String(value);
    var scheme = String(value).slice(0, index);
    var rest = String(value).slice(index + 3);
    var host = rest;
    var port = '';
    if (host.charAt(0) === '[') {
      var close = host.indexOf(']');
      if (close >= 0) {
        host = host.slice(0, close + 1);
        if (host.length > 0) port = rest.slice(close + 1);
      }
    } else {
      var colon = rest.lastIndexOf(':');
      if (colon >= 0) {
        host = rest.slice(0, colon);
        port = rest.slice(colon);
      }
    }
    var domain = host;
    if (host.charAt(0) !== '[' && !/^[0-9.]+$/.test(host) && host !== 'localhost') {
      var labels = host.split('.');
      if (labels.length > 2) domain = labels.slice(labels.length - 2).join('.');
    }
    return scheme + '://' + domain;
  }

  function sameSite(left, right) {
    return tupleKey(left) === tupleKey(right);
  }

  Origin.prototype.isSameOrigin = function (other) {
    if (!ORIGINS.has(this)) throw new TypeError('Illegal invocation');
    if (other === null || typeof other !== 'object' || !ORIGINS.has(other)) {
      return false;
    }
    var mine = ORIGINS.get(this);
    var theirs = ORIGINS.get(other);
    if (mine === null || theirs === null) return this === other;
    return mine === theirs;
  };
  Origin.prototype.isSameSite = function (other) {
    if (!ORIGINS.has(this)) throw new TypeError('Illegal invocation');
    if (other === null || typeof other !== 'object' || !ORIGINS.has(other)) {
      return false;
    }
    var mine = ORIGINS.get(this);
    var theirs = ORIGINS.get(other);
    if (mine === null || theirs === null) return this === other;
    return sameSite(mine, theirs);
  };

  function opaqueOrigin() {
    var origin = Object.create(Origin.prototype);
    ORIGINS.set(origin, null);
    return origin;
  }

  function tupleOrigin(serialized) {
    var origin = Object.create(Origin.prototype);
    ORIGINS.set(origin, serialized);
    return origin;
  }

  function originOfURL(text, base) {
    var url;
    try {
      url = base === null || base === undefined
        ? new URL(String(text))
        : new URL(String(text), base);
    } catch (error) {
      throw new TypeError('Origin.from: the value is not a valid URL');
    }
    if (url.protocol === 'file:') return opaqueOrigin();
    var serialized = url.origin;
    if (typeof serialized !== 'string' || serialized === '' || serialized === 'null') {
      return opaqueOrigin();
    }
    return tupleOrigin(serialized);
  }

  function baseURL(element) {
    var document = element.ownerDocument;
    if (document !== null && document !== undefined) {
      if (typeof document.baseURI === 'string' && document.baseURI !== '') {
        return document.baseURI;
      }
      if (typeof document.URL === 'string' && document.URL !== '') {
        return document.URL;
      }
    }
    if (globalThis.location && typeof globalThis.location.href === 'string') {
      return globalThis.location.href;
    }
    return undefined;
  }

  function hyperlinkHref(element) {
    var tag = element.localName;
    if (tag !== 'a' && tag !== 'area') {
      throw new TypeError('Origin.from: the element is not a hyperlink');
    }
    var value = null;
    if (element.namespaceURI === 'http://www.w3.org/2000/svg' &&
        typeof element.getAttributeNS === 'function') {
      value = element.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    }
    if ((value === null || value === undefined || String(value) === '') &&
        typeof element.getAttribute === 'function') {
      value = element.getAttribute('href');
    }
    if (value === null || value === undefined) {
      throw new TypeError('Origin.from: the hyperlink has no href');
    }
    return String(value);
  }

  function isWindow(value) {
    if (value === globalThis) return true;
    try {
      return value !== null && typeof value === 'object' &&
        value.window === value && value.document !== undefined;
    } catch (error) {
      return false;
    }
  }

  function windowOrigin(value) {
    var href = null;
    try {
      if (value.location && typeof value.location.href === 'string') {
        href = value.location.href;
      }
    } catch (error) {}
    if (href === null) {
      try {
        if (value.document && typeof value.document.URL === 'string') {
          href = value.document.URL;
        }
      } catch (error) {}
    }
    if (href === null) return opaqueOrigin();
    var current = null;
    try {
      if (globalThis.location && typeof globalThis.location.href === 'string') {
        current = new URL(globalThis.location.href).origin;
      }
    } catch (error) {}
    var origin = originOfURL(href, null);
    if (ORIGINS.get(origin) === null) return origin;
    if (current !== null && current !== 'null' &&
        !origin.isSameOrigin(tupleOrigin(current))) {
      throw new TypeError('Origin.from: the window is cross-origin');
    }
    return origin;
  }

  Origin.from = function (value) {
    if (typeof value === 'string') {
      return originOfURL(value, null);
    }
    if (value !== null && typeof value === 'object') {
      if (ORIGINS.has(value)) return value;
      if (typeof URL === 'function' && value instanceof URL) {
        return originOfURL(value.href, null);
      }
      if (typeof value.nodeType === 'number' && value.nodeType === 1) {
        return originOfURL(hyperlinkHref(value), baseURL(value));
      }
      if (isWindow(value)) {
        return windowOrigin(value);
      }
    }
    throw new TypeError('Origin.from: unsupported value');
  };

  Object.defineProperty(Origin, 'length', {value: 1, configurable: true});
  globalThis.Origin = Origin;
})();
"#;

/// Installs the `Origin` class into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the origin class"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the origin class"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the origin class"))?;
    Ok(())
}
