// `DOMException` is a real `Error` with its state in internal slots: the
// prototype carries only getters, so an instance reports `name`, `message`
// and `code` through the prototype and `Error.isError` is true.
type DOMExceptionState = { message: string; name: string; code: number };

export function DOMException(this: unknown, message?: unknown, name?: unknown): Error {
  if (new.target === undefined) {
    throw new TypeError("Class constructor DOMException cannot be invoked without 'new'");
  }
  var text = message === undefined ? '' : String(message);
  var label = name === undefined ? 'Error' : String(name);
  var error = Reflect.construct(Error, [], new.target) as object;
  // `Error` writes an own `message` only when it gets one; keep the slot
  // empty so the prototype getter answers and the instance has no own key.
  // V8 also defines an own `stack` accessor on every Error instance; the
  // standard puts it on `Error.prototype`, so DOMException drops its own.
  try {
    delete (error as { message?: unknown }).message;
    delete (error as { stack?: unknown }).stack;
  } catch (ignored) {}
  STATES.set(error, { message: text, name: label, code: 0 });
  var code = CODES[label];
  if (code !== undefined) {
    STATES.set(error, { message: text, name: label, code: code });
  }
  return error as Error;
}

const CODES: Record<string, number> = {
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

const STATES = new WeakMap<object, DOMExceptionState>();

function stateOf(value: unknown, name: string): DOMExceptionState {
  if (value === null || value === undefined || typeof value !== 'object') {
    throw new TypeError("Failed to execute '" + name + "' on 'DOMException': Illegal invocation");
  }
  var state = STATES.get(value as object);
  if (state === undefined) {
    throw new TypeError("Failed to execute '" + name + "' on 'DOMException': Illegal invocation");
  }
  return state;
}

type QuotaState = { quota: number | null; requested: number | null };
const QUOTA = new WeakMap<object, QuotaState>();

// The `QuotaExceededError` interface: a `DOMException` whose name is fixed and
// whose optional `quota` and `requested` fields are non-negative finite numbers
// or null.
export function QuotaExceededError(this: unknown, message?: unknown, options?: unknown): Error {
  if (new.target === undefined) {
    throw new TypeError("Class constructor QuotaExceededError cannot be invoked without 'new'");
  }
  var text = message === undefined ? '' : String(message);
  function doubleOrNull(value: unknown): number | null {
    if (value === undefined) return null;
    var number = Number(value);
    if (!isFinite(number)) {
      throw new TypeError('The quota value must be a finite number');
    }
    return number;
  }
  var quota: number | null = null;
  var requested: number | null = null;
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object' && typeof options !== 'function') {
      throw new TypeError('The options must be an object');
    }
    var record = options as { quota?: unknown; requested?: unknown };
    quota = doubleOrNull(record.quota);
    requested = doubleOrNull(record.requested);
  }
  var error = Reflect.construct(
    DOMException as unknown as new (message?: unknown, name?: unknown) => Error,
    [text, 'QuotaExceededError'],
    new.target,
  );
  QUOTA.set(error, { quota: quota, requested: requested });
  return error;
}

function quotaErrorOf(value: unknown, name: string): QuotaState {
  if (value === null || value === undefined || typeof value !== 'object') {
    throw new TypeError(
      "Failed to execute '" + name + "' on 'QuotaExceededError': Illegal invocation",
    );
  }
  var state = QUOTA.get(value as object);
  if (state === undefined) {
    throw new TypeError(
      "Failed to execute '" + name + "' on 'QuotaExceededError': Illegal invocation",
    );
  }
  return state;
}

export function installQuotaExceededError(): void {
  Object.setPrototypeOf(QuotaExceededError, DOMException);
  var target = QuotaExceededError as unknown as { prototype: unknown };
  target.prototype = Object.create((DOMException as unknown as { prototype: object }).prototype);
  Object.defineProperty(QuotaExceededError, 'prototype', { writable: false });
  Object.defineProperty(target.prototype, 'constructor', {
    value: QuotaExceededError,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(target.prototype, Symbol.toStringTag, {
    value: 'QuotaExceededError',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  function getQuota(this: unknown): number | null {
    return quotaErrorOf(this, 'quota').quota;
  }
  function getRequested(this: unknown): number | null {
    return quotaErrorOf(this, 'requested').requested;
  }
  Object.defineProperty(getQuota, 'name', { value: 'get quota', configurable: true });
  Object.defineProperty(getRequested, 'name', { value: 'get requested', configurable: true });
  Object.defineProperty(target.prototype, 'quota', {
    get: getQuota,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(target.prototype, 'requested', {
    get: getRequested,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(QuotaExceededError, 'length', { value: 0, configurable: true });
  Object.defineProperty(QuotaExceededError, 'name', {
    value: 'QuotaExceededError',
    writable: false,
    enumerable: false,
    configurable: true,
  });
}

/// Installs the `Error.prototype.stack` accessor of the TC39 proposal.
///
/// V8 158 defines `stack` as an own accessor of every Error instance and puts
/// no accessor on `Error.prototype`. The standard puts one accessor on the
/// prototype: its getter formats the stack of an error object and its setter
/// installs an own data property, except on `Error.prototype` itself.
function installErrorStackAccessor(): void {
  var probe = new Error('probe');
  var own = Object.getOwnPropertyDescriptor(probe, 'stack');
  var nativeGetter =
    own !== undefined && typeof own.get === 'function'
      ? (own.get as (this: unknown) => unknown)
      : null;
  function getStack(this: unknown): unknown {
    if (this === null || (typeof this !== 'object' && typeof this !== 'function')) {
      throw new TypeError('Illegal invocation');
    }
    if (nativeGetter === null) {
      return undefined;
    }
    return nativeGetter.call(this);
  }
  function setStack(this: unknown, value: unknown): void {
    if (this === null || (typeof this !== 'object' && typeof this !== 'function')) {
      throw new TypeError('Illegal invocation');
    }
    if (this === Error.prototype) {
      return;
    }
    Object.defineProperty(this, 'stack', {
      value: value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  Object.defineProperty(Error.prototype, 'stack', {
    get: getStack,
    set: setStack,
    enumerable: false,
    configurable: true,
  });
}

export function installDOMException(): void {
  installErrorStackAccessor();
  var target = DOMException as unknown as {
    prototype: unknown;
  };
  target.prototype = Object.create(Error.prototype);
  Object.defineProperty(DOMException, 'prototype', {
    writable: false,
  });
  Object.defineProperty(DOMException, 'length', { value: 0, configurable: true });
  Object.defineProperty(target.prototype, 'constructor', {
    value: DOMException,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(target.prototype, Symbol.toStringTag, {
    value: 'DOMException',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  function getName(this: unknown): string {
    return stateOf(this, 'name').name;
  }
  function getMessage(this: unknown): string {
    return stateOf(this, 'message').message;
  }
  function getCode(this: unknown): number {
    return stateOf(this, 'code').code;
  }
  Object.defineProperty(getName, 'name', { value: 'get name', configurable: true });
  Object.defineProperty(getMessage, 'name', { value: 'get message', configurable: true });
  Object.defineProperty(getCode, 'name', { value: 'get code', configurable: true });
  Object.defineProperty(target.prototype, 'name', {
    get: getName,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(target.prototype, 'message', {
    get: getMessage,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(target.prototype, 'code', {
    get: getCode,
    enumerable: true,
    configurable: true,
  });

  // The legacy error constants. They are enumerable, as WebIDL makes every
  // constant, so a script that reads an exception with `for (var prop in e)`
  // finds the name of its code. `dom/common.js` of WPT reads them that way.
  var CONSTANTS = {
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
  for (var constant in CONSTANTS) {
    Object.defineProperty(target.prototype, constant, {
      value: (CONSTANTS as Record<string, number>)[constant],
      enumerable: true,
      writable: false,
      configurable: false,
    });
    Object.defineProperty(DOMException, constant, {
      value: (CONSTANTS as Record<string, number>)[constant],
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
}
