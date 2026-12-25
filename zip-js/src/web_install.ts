// The Web Install API surface: `navigator.install()`.
//
// The IDL is `[SecureContext] partial interface Navigator { Promise<
// WebInstallResult> install(); Promise<WebInstallResult> install(InstallParams
// options); }` with `dictionary InstallParams { required USVString manifest;
// USVString? manifestId; }`. Outside a secure context this module installs
// nothing, so the member is absent, as `[SecureContext]` requires.
//
// `install()` returns a Promise, so a WebIDL binding failure (a non-object
// argument, a missing required member, an empty or invalid URL) rejects the
// promise with a TypeError instead of throwing synchronously. Argument
// validation runs before the preconditions. The preconditions run in the spec
// order: the permissions-policy feature `web-install` (default allowlist
// `self`, so an opaque origin fails), the sandbox flags of the document and
// its ancestors, the top-level check, and finally transient user activation,
// which a successful call consumes.
//
// Zip has no install UI, manifest fetch or host install flow. A call that
// passes every precondition rejects with `NotSupportedError` (see
// `docs/conformance/gaps.md`).
import { permissionsPolicyAllows } from './shared/window-management';
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  var FEATURE = 'web-install';

  interface FrameElementLike {
    getAttribute?: (name: string) => string | null;
    ownerDocument?: DocumentLike | null;
  }

  interface DocumentLike {
    URL?: unknown;
    baseURI?: unknown;
    defaultView?: WindowLike | null;
    __zipPermissionsPolicy?: unknown;
  }

  interface WindowLike {
    parent?: WindowLike | null;
    top?: WindowLike | null;
    frameElement?: FrameElementLike | null;
    document?: DocumentLike | null;
    location?: { href?: unknown };
  }

  interface WebInstallRecord {
    isSecureContext?: unknown;
    navigator?: object;
    URL?: new (input: string, base?: string) => { href: string };
    DOMException?: new (message: string, name: string) => unknown;
  }

  var record = globalThis as unknown as WebInstallRecord;
  if (record.isSecureContext !== true) return;
  var navigatorObject = record.navigator;
  if (navigatorObject === undefined || navigatorObject === null) return;
  var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
  if (navigatorPrototype === null || navigatorPrototype === Object.prototype) return;

  function domError(name: string, message: string): unknown {
    if (typeof record.DOMException === 'function') {
      return new record.DOMException(message, name);
    }
    return new Error(message);
  }

  function currentDocument(): DocumentLike | null {
    var doc = (globalThis as unknown as { document?: DocumentLike }).document;
    return doc !== undefined && doc !== null && typeof doc === 'object' ? doc : null;
  }

  function baseUrl(): string | undefined {
    var doc = currentDocument();
    if (doc !== null) {
      if (typeof doc.baseURI === 'string' && doc.baseURI !== '') return doc.baseURI;
      if (typeof doc.URL === 'string' && doc.URL !== '') return doc.URL;
    }
    var location = (globalThis as unknown as WindowLike).location;
    if (location !== undefined && location !== null && typeof location.href === 'string') {
      if (location.href !== '') return location.href;
    }
    return undefined;
  }

  function parseUrlMember(value: unknown, member: string): string {
    if (typeof value === 'symbol') {
      throw new TypeError(
        `Failed to execute 'install' on 'Navigator': ${member} cannot convert a symbol to a string.`,
      );
    }
    var text = String(value);
    if (text.trim() === '') {
      throw new TypeError(
        `Failed to execute 'install' on 'Navigator': ${member} is not a valid URL.`,
      );
    }
    var URLConstructor = record.URL;
    if (typeof URLConstructor !== 'function') {
      throw new TypeError(
        "Failed to execute 'install' on 'Navigator': the URL parser is not available.",
      );
    }
    var base = baseUrl();
    try {
      var parsed = base === undefined ? new URLConstructor(text) : new URLConstructor(text, base);
      return parsed.href;
    } catch (error) {
      throw new TypeError(
        `Failed to execute 'install' on 'Navigator': ${member} is not a valid URL.`,
      );
    }
  }

  // WebIDL overload resolution and `InstallParams` conversion. A call with no
  // arguments is `install()`; one dictionary argument needs the required
  // `manifest` member, and `manifestId` is optional and nullable. Unknown
  // members are ignored.
  function convertArguments(args: IArguments): void {
    if (args.length === 0) return;
    var raw = args[0];
    if (raw === undefined || raw === null) {
      throw new TypeError(
        "Failed to execute 'install' on 'Navigator': required member manifest is undefined.",
      );
    }
    if (typeof raw !== 'object' && typeof raw !== 'function') {
      throw new TypeError(
        "Failed to execute 'install' on 'Navigator': The provided value is not of type 'InstallParams'.",
      );
    }
    var options = raw as Record<string, unknown>;
    var manifest = options['manifest'];
    if (manifest === undefined) {
      throw new TypeError(
        "Failed to execute 'install' on 'Navigator': required member manifest is undefined.",
      );
    }
    parseUrlMember(manifest, 'manifest');
    var manifestId = options['manifestId'];
    if (manifestId !== undefined && manifestId !== null) {
      parseUrlMember(manifestId, 'manifestId');
    }
  }

  function headerAllows(): boolean {
    var doc = currentDocument();
    if (doc === null) return true;
    var raw = doc.__zipPermissionsPolicy;
    if (typeof raw !== 'string' || raw.trim() === '') return true;
    var parts = raw.split(',');
    for (var index = 0; index < parts.length; index += 1) {
      var part = parts[index]!;
      var equals = part.indexOf('=');
      if (equals < 0) continue;
      var name = part.slice(0, equals).trim().toLowerCase();
      if (name !== FEATURE) continue;
      var list = part
        .slice(equals + 1)
        .trim()
        .toLowerCase()
        .split(/\s+/);
      return list.indexOf('*') >= 0 || list.indexOf('self') >= 0;
    }
    return true;
  }

  // The `web-install` feature has the default allowlist `self`. An opaque
  // origin never matches `self`, so a sandboxed frame without
  // `allow-same-origin` fails this check before the sandbox check.
  function policyDenied(): boolean {
    if (windowState(globalThis)['opaqueOrigin'] === true) return true;
    if (!permissionsPolicyAllows(globalThis, FEATURE)) return true;
    return !headerAllows();
  }

  function sandboxedAncestor(): boolean {
    var current = globalThis as unknown as WindowLike;
    var guard = 0;
    while (guard < 64) {
      guard += 1;
      var frame: FrameElementLike | null = null;
      try {
        frame = current.frameElement || null;
      } catch (error) {
        frame = null;
      }
      if (frame !== null && frame !== undefined) {
        var sandbox: unknown = null;
        try {
          if (typeof frame.getAttribute === 'function') {
            sandbox = frame.getAttribute('sandbox');
          }
        } catch (error) {
          sandbox = null;
        }
        if (sandbox !== null && sandbox !== undefined) return true;
      }
      var parent: WindowLike | null = null;
      try {
        parent = current.parent || null;
      } catch (error) {
        parent = null;
      }
      if (parent === null || parent === current) break;
      current = parent;
    }
    return false;
  }

  function isTopLevel(): boolean {
    if (windowState(globalThis)['topLevelContext'] === true) return true;
    var view = globalThis as unknown as WindowLike;
    try {
      if (view.frameElement !== null && view.frameElement !== undefined) return false;
      if (view.parent !== null && view.parent !== undefined && view.parent !== view) return false;
      if (view.top !== null && view.top !== undefined && view.top !== view) return false;
    } catch (error) {
      return false;
    }
    return true;
  }

  function runChecks(): unknown | null {
    if (policyDenied()) {
      return domError(
        'SecurityError',
        "Failed to execute 'install' on 'Navigator': the web-install feature is not allowed.",
      );
    }
    if (sandboxedAncestor()) {
      return domError(
        'SecurityError',
        "Failed to execute 'install' on 'Navigator': the document is sandboxed.",
      );
    }
    if (!isTopLevel()) {
      return domError(
        'InvalidStateError',
        "Failed to execute 'install' on 'Navigator': the document is not the top-level document.",
      );
    }
    var state = windowState(globalThis);
    if (state['userActivationActive'] !== true) {
      return domError(
        'NotAllowedError',
        "Failed to execute 'install' on 'Navigator': the call needs transient user activation.",
      );
    }
    state['userActivationActive'] = false;
    return domError(
      'NotSupportedError',
      "Failed to execute 'install' on 'Navigator': web install is not supported by this browser.",
    );
  }

  var installMethod = function (this: unknown): Promise<never> {
    var args = arguments;
    if (this !== navigatorObject) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    return new Promise<never>(function (_resolve, reject) {
      try {
        convertArguments(args);
      } catch (error) {
        reject(error);
        return;
      }
      reject(runChecks());
    });
  };
  Object.defineProperty(installMethod, 'name', { value: 'install', configurable: true });
  Object.defineProperty(installMethod, 'length', { value: 0, configurable: true });
  Object.defineProperty(navigatorPrototype, 'install', {
    value: installMethod,
    writable: true,
    enumerable: true,
    configurable: true,
  });
})();
