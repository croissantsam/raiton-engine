import { host as zipHost } from 'zip:host';
(function () {
  'use strict';
  if ((zipHost.__zipWorkerRealm as unknown) === true) {
    return;
  }
  (zipHost as unknown as { __zipWorkerRealm: unknown }).__zipWorkerRealm = true;
  (globalThis as unknown as { self: unknown }).self = globalThis;
  if (typeof globalThis.console !== 'object' || globalThis.console === null) {
    (globalThis as unknown as { console: unknown }).console = {
      log: function () {},
      warn: function () {},
      error: function () {},
    };
  }
  var navigatorObject: Record<string, unknown> = {};
  Object.defineProperties(navigatorObject, {
    userAgent: { value: 'Zip/0.1', writable: false, enumerable: true, configurable: true },
    platform: { value: '', writable: false, enumerable: true, configurable: true },
    language: { value: 'en', writable: false, enumerable: true, configurable: true },
  });
  (globalThis as unknown as { navigator: unknown }).navigator = navigatorObject;
  (globalThis as unknown as { performance: unknown }).performance = {
    now: function () {
      return Date.now();
    },
  };
  if (typeof globalThis.queueMicrotask !== 'function') {
    globalThis.queueMicrotask = function (callback) {
      void Promise.resolve().then(callback);
    };
  }
  var exceptionCodes: Record<string, number> = {
    IndexSizeError: 1,
    HierarchyRequestError: 3,
    WrongDocumentError: 4,
    InvalidCharacterError: 5,
    NoModificationAllowedError: 7,
    NotFoundError: 8,
    NotSupportedError: 9,
    InUseAttributeError: 10,
    InvalidStateError: 11,
    SyntaxError: 12,
    InvalidModificationError: 13,
    NamespaceError: 14,
    InvalidAccessError: 15,
    TypeMismatchError: 17,
    SecurityError: 18,
    NetworkError: 19,
    AbortError: 20,
    URLMismatchError: 21,
    QuotaExceededError: 22,
    TimeoutError: 23,
    InvalidNodeTypeError: 24,
    DataCloneError: 25,
  };
  var legacyCodes: Record<string, number> = {
    INDEX_SIZE_ERR: 1,
    DOMSTRING_SIZE_ERR: 2,
    HIERARCHY_REQUEST_ERR: 3,
    WRONG_DOCUMENT_ERR: 4,
    INVALID_CHARACTER_ERR: 5,
    NO_DATA_ALLOWED_ERR: 6,
    NO_MODIFICATION_ALLOWED_ERR: 7,
    NOT_FOUND_ERR: 8,
    NOT_SUPPORTED_ERR: 9,
    INUSE_ATTRIBUTE_ERR: 10,
    INVALID_STATE_ERR: 11,
    SYNTAX_ERR: 12,
    INVALID_MODIFICATION_ERR: 13,
    NAMESPACE_ERR: 14,
    INVALID_ACCESS_ERR: 15,
    VALIDATION_ERR: 16,
    TYPE_MISMATCH_ERR: 17,
    SECURITY_ERR: 18,
    NETWORK_ERR: 19,
    ABORT_ERR: 20,
    URL_MISMATCH_ERR: 21,
    QUOTA_EXCEEDED_ERR: 22,
    TIMEOUT_ERR: 23,
    INVALID_NODE_TYPE_ERR: 24,
    DATA_CLONE_ERR: 25,
  };
  function DOMException(this: unknown, message?: unknown, name?: unknown) {
    if (!(this instanceof DOMException)) {
      return new (DOMException as unknown as new (message?: string, name?: string) => Error)(
        message as string | undefined,
        name as string | undefined,
      );
    }
    var text = message === undefined ? '' : String(message);
    var error = new Error(text);
    Object.setPrototypeOf(error, DOMException.prototype);
    var codeName = name === undefined ? 'Error' : String(name);
    error.name = codeName;
    Object.defineProperty(error, 'code', {
      value: exceptionCodes[codeName] || 0,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    return error;
  }
  DOMException.prototype = Object.create(Error.prototype);
  Object.defineProperty(DOMException.prototype, 'constructor', {
    value: DOMException,
    writable: true,
    configurable: true,
  });
  Object.keys(exceptionCodes).forEach(function (name) {
    var code = exceptionCodes[name]!;
    Object.defineProperty(DOMException, name, {
      value: code,
      writable: false,
      enumerable: true,
      configurable: false,
    });
    Object.defineProperty(DOMException.prototype, name, {
      value: code,
      writable: false,
      enumerable: true,
      configurable: false,
    });
  });
  Object.keys(legacyCodes).forEach(function (name) {
    var code = legacyCodes[name]!;
    Object.defineProperty(DOMException, name, {
      value: code,
      writable: false,
      enumerable: true,
      configurable: false,
    });
    Object.defineProperty(DOMException.prototype, name, {
      value: code,
      writable: false,
      enumerable: true,
      configurable: false,
    });
  });
  (globalThis as unknown as { DOMException: unknown }).DOMException = DOMException;
})();
