import { host as zipHost } from 'zip:host';
import type {
  EventInitDict,
  EventLike,
  EventState,
  HandlerFn,
  ListenerEntry,
  ListenerMap,
  ListenerOptionsInput,
  NodeLike,
} from './types';
import { windowState } from '../../../shared/window-state';
import { ensureSmilLazy } from '../../../shared/smil-lazy';

export var documentTarget = globalThis.document;
// Every realm of the page shares one listener table: a listener added to a
// page node from a frame must run when the frame dispatches the event. The
// table lives on the top window, which a frame reaches after its realm opens.
export var LISTENERS_KEY = Symbol.for('zip.dom.event.listeners');
export function listenerMap(): ListenerMap {
  var root = globalThis;
  try {
    var rootTop = (globalThis as unknown as { top?: unknown }).top;
    if (rootTop && rootTop !== (globalThis as unknown)) root = rootTop as typeof globalThis;
  } catch (ignored) {}
  var map = (root as unknown as Record<symbol, ListenerMap | undefined>)[LISTENERS_KEY];
  if (map === undefined) {
    map = new Map();
    try {
      Object.defineProperty(root, LISTENERS_KEY, {
        value: map,
        configurable: true,
      });
    } catch (ignored) {}
  }
  return map;
}
export var states = new WeakMap<object, EventState>();
// The name of a well-known symbol is the same in every realm of one isolate,
// and an own property with a symbol key is invisible to
// `getOwnPropertyNames`. A frame's event therefore carries its state where
// this realm reads it, as the shared state of the DOM standard says.
export var STATE = Symbol.for('zip.dom.event.state');
// A key must name one target in every realm, because the listener table is
// shared. The id lives on the target under a symbol every realm reads.
export var OBJECT_KEY = Symbol.for('zip.dom.event.key');
export var NEXT_KEY = Symbol.for('zip.dom.event.nextKey');
export function nextObjectKey() {
  var root = globalThis;
  try {
    var rootTop = (globalThis as unknown as { top?: unknown }).top;
    if (rootTop && rootTop !== (globalThis as unknown)) root = rootTop as typeof globalThis;
  } catch (ignored) {}
  var next = (root as unknown as Record<symbol, unknown>)[NEXT_KEY];
  if (typeof next !== 'number') next = 1;
  try {
    Object.defineProperty(root, NEXT_KEY, { value: (next as number) + 1, configurable: true });
  } catch (ignored) {}
  return next;
}
// The value of `window.event`: the event that is dispatching now, or the
// value a script replaced it with.
export var windowEvent: unknown = undefined;
export var eventAccessor: {
  get?: () => unknown;
  set?: (value: unknown) => void;
  enumerable?: boolean;
  configurable?: boolean;
} | null = null;

export function stateOf(event: unknown): EventState {
  var key = event as object;
  var state = states.get(key);
  if (state === undefined && event !== null && typeof event === 'object') {
    state = (event as unknown as Record<symbol, EventState>)[STATE];
  }
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

export function invalidState(message: string) {
  return new DOMException(message, 'InvalidStateError');
}

export function isNode(value: unknown): value is NodeLike {
  return (
    value !== null && typeof value === 'object' && typeof (value as NodeLike).nodeType === 'number'
  );
}

// The root of a node: the nearest ancestor with no parent, which is a shadow
// root or a document. A shadow root is a node of kind 11 and names its host.
export function treeRoot(node: unknown): unknown {
  var current = node;
  while (isNode(current)) {
    var parent = current.parentNode;
    if (parent === null || parent === undefined) return current;
    current = parent;
  }
  return null;
}

export function isShadowRoot(value: unknown): boolean {
  if (!isNode(value) || value.nodeType !== 11) return false;
  return value.host !== null && value.host !== undefined && isNode(value.host);
}

export function isClosedRoot(value: unknown): boolean {
  if (!isShadowRoot(value)) return false;
  try {
    return (value as NodeLike).mode === 'closed';
  } catch (ignored) {
    return false;
  }
}

// True when `node` sits in the tree of `root`, `root` included.
export function insideTree(root: unknown, node: unknown) {
  var current = node;
  while (isNode(current)) {
    if (current === root) return true;
    var parent = current.parentNode;
    if (parent === null || parent === undefined) return false;
    current = parent;
  }
  return false;
}

// Retargets `value` against `against`, as the DOM standard's retarget
// algorithm says: a node of a shadow tree stands for its host unless the
// other side sits inside the same tree.
export function retarget(value: unknown, against: unknown) {
  var current = value;
  for (;;) {
    if (!isNode(current)) return current;
    var root = treeRoot(current);
    if (!isShadowRoot(root)) return current;
    if (isNode(against) && shadowIncludingInside(root, against)) return current;
    current = (root as unknown as NodeLike).host;
  }
}

// True when `node` sits in the shadow-including tree of `root`, `root`
// included: the walk passes from a shadow root to its host.
export function shadowIncludingInside(root: unknown, node: unknown) {
  var current = node;
  for (;;) {
    if (current === root) return true;
    if (!isNode(current)) return false;
    var parent = current.parentNode;
    if (parent !== null && parent !== undefined) {
      current = parent;
      continue;
    }
    var host = (current as unknown as NodeLike).host;
    if (host !== null && host !== undefined) {
      current = host;
      continue;
    }
    return false;
  }
}

// The global object of the realm a value belongs to. A listener that throws
// reports to the global of its realm, as the callback context of WebIDL says.
export function realmGlobalOf(value: unknown) {
  if (typeof zipHost.__zipRealmGlobalOf === 'function') {
    try {
      var viaHost = zipHost.__zipRealmGlobalOf(value);
      if (viaHost !== null && typeof viaHost === 'object') return viaHost;
    } catch (ignored) {}
  }
  try {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      return globalThis;
    }
    var constructor = (value as { constructor?: { constructor?: unknown } | null }).constructor;
    if (constructor === undefined || constructor === null) return globalThis;
    var builder = constructor.constructor;
    if (typeof builder !== 'function') return globalThis;
    var global = (builder as (body: string) => () => unknown)('return this')();
    if (global !== null && typeof global === 'object') return global;
  } catch (ignored) {
    return globalThis;
  }
  return globalThis;
}

// A window whose frame element left the document has a document that is no
// longer fully active. A listener of such a realm does not run, and neither
// does a listener of a target in such a realm, as the DOM standard's inner
// invoke says.
export function isActiveGlobal(global: unknown) {
  if (global === null || global === undefined) return true;
  // An unload of a frame dispatches `pagehide` and `unload` after the frame
  // left the document, so its listeners still run during that dispatch.
  try {
    if (typeof zipHost.__zipUnloading === 'function' && zipHost.__zipUnloading() === true) {
      return true;
    }
  } catch (ignored) {}
  // A document is fully active only while its own window and every ancestor
  // window are active. A navigation marks the old window inactive, and a
  // removed frame leaves the document, so both stop its listeners.
  try {
    var current = global;
    for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
      var currentRecord = current as NodeLike;
      if (currentRecord.__zipFrameActive === false) return false;
      if (windowState(currentRecord as object)['frameActive'] === false) return false;
      var frame = currentRecord.frameElement as { isConnected?: boolean } | null | undefined;
      if (
        frame !== undefined &&
        frame !== null &&
        typeof frame.isConnected === 'boolean' &&
        frame.isConnected === false
      ) {
        return false;
      }
      var parent = currentRecord.parent;
      if (parent === null || parent === undefined || parent === current) break;
      current = parent;
    }
  } catch (ignored) {}
  return true;
}

export function isActiveTarget(currentTarget: unknown) {
  if (currentTarget === null || currentTarget === undefined) return true;
  if (currentTarget === globalThis) return isActiveGlobal(globalThis);
  try {
    var targetRecord = currentTarget as NodeLike;
    var doc = targetRecord.nodeType === 9 ? currentTarget : targetRecord.ownerDocument || null;
    if (doc !== null && doc !== undefined) {
      if ((doc as NodeLike & { __zipNotFullyActive?: boolean }).__zipNotFullyActive === true) {
        return false;
      }
      var view = (doc as NodeLike).defaultView;
      if (view !== null && view !== undefined) return isActiveGlobal(view);
    }
  } catch (ignored) {}
  return isActiveGlobal(realmGlobalOf(currentTarget));
}

export function noType(name: unknown) {
  return new TypeError(
    "Failed to construct '" + name + "': 1 argument required, but only 0 present.",
  );
}

// Returns a stable key for one dispatch target. All wrappers of a node share
// their key. Only the page document counts as the document global: a clone
// keeps a key of its own, so its listeners and its path stay separate.
export function keyOf(target: unknown) {
  if (target === documentTarget) {
    var topDocument = null;
    try {
      if (globalThis.top && globalThis.top.document) {
        topDocument = globalThis.top.document;
      }
    } catch (ignored) {}
    if (topDocument === null || target === topDocument) return 'document';
  }
  if (target === null || typeof target !== 'object') return null;
  if (target === globalThis) {
    var ownRealm = zipHost.__zipRealmId;
    if (typeof ownRealm === 'number') return 'window:' + ownRealm;
  }
  var targetRecord = target as NodeLike;
  var targetRealm = targetRecord.__zipRealmId;
  if (typeof targetRealm === 'number' && targetRecord.window === target) {
    return 'window:' + targetRealm;
  }
  var id = targetRecord.__node;
  if (typeof id === 'number') return 'node:' + id;
  var extra = (target as Record<symbol, unknown>)[OBJECT_KEY];
  if (typeof extra !== 'number') {
    extra = nextObjectKey();
    try {
      Object.defineProperty(target, OBJECT_KEY, {
        value: extra,
        configurable: true,
      });
    } catch (ignored) {}
  }
  return 'object:' + extra;
}

// The slot a slottable node is assigned to. The walk follows it even when the
// slot sits in a closed shadow tree; only the `assignedSlot` getter hides it.
export function assignedSlotOf(target: unknown) {
  if (target === null || target === undefined) return null;
  if (typeof zipHost.__zipAssignedSlotInternal === 'function') {
    var internal = zipHost.__zipAssignedSlotInternal(target);
    if (internal !== null && internal !== undefined) return internal;
  }
  if (typeof target !== 'object' && typeof target !== 'function') return null;
  var slot = (target as NodeLike).assignedSlot;
  return slot === null || slot === undefined ? null : slot;
}

// The next target up the event path, as the DOM standard's get the parent
// algorithm says: a slottable node follows its assigned slot, a shadow root
// crosses to its host only for a composed event from another tree, and the
// page document crosses to its window.
export function eventParent(target: unknown, firstTarget: unknown, composed: unknown) {
  if (target === null || target === undefined) return null;
  if (target === documentTarget) return globalThis;
  if (target === globalThis) return null;
  if (!isNode(target)) return null;
  if (isShadowRoot(target)) {
    if (!composed && target === treeRoot(firstTarget)) return null;
    var host = (target as NodeLike).host;
    return host === null || host === undefined ? null : host;
  }
  var slot = assignedSlotOf(target);
  if (slot !== null) return slot;
  var parent = (target as NodeLike).parentNode;
  return parent === null || parent === undefined ? null : parent;
}

// A node of a shadow tree has no window of its own, so `window.event` stays
// undefined for its listeners (DOM standard, "current event"). A shadow root
// names its host and has no parent, so the walk ends there.
export function insideShadowTree(target: unknown) {
  var node = target;
  while (node !== null && node !== undefined && node !== documentTarget) {
    if (typeof node !== 'object') return false;
    var nodeRecord = node as NodeLike;
    var host = nodeRecord.host;
    if (host !== null && host !== undefined) return true;
    node = nodeRecord.parentNode;
  }
  return false;
}

export function listFor(key: unknown, type: string, create: unknown): ListenerEntry[] | null {
  var listeners = listenerMap();
  var byType = listeners.get(key);
  if (byType === undefined) {
    if (!create) return null;
    byType = new Map();
    listeners.set(key, byType);
  }
  var list = byType.get(type);
  if (list === undefined) {
    if (!create) return null;
    list = [];
    byType.set(type, list);
  }
  return list;
}

export function removeListener(key: unknown, type: string, listener: ListenerEntry) {
  listener.removed = true;
  var list = listFor(key, type, false);
  if (list === null) return;
  var index = list.indexOf(listener);
  if (index !== -1) list.splice(index, 1);
}

export interface ListenerOptions {
  capture: boolean;
  once: boolean;
  passive: boolean;
  signal?:
    | {
        aborted?: boolean;
        addEventListener?: (
          type: string,
          listener: (event: { type?: string }) => void,
          options?: { once?: boolean },
        ) => void;
      }
    | null
    | undefined;
}

export function optionsOf(options: unknown) {
  if (options === null || typeof options !== 'object') {
    return { capture: Boolean(options), once: false, passive: false, signal: undefined };
  }
  var signal = (options as ListenerOptionsInput).signal;
  // The dictionary member is an `AbortSignal`, so a null value is not
  // convertible and the call throws before anything is added, even when the
  // callback is null too.
  if (signal === null) {
    throw new TypeError('The signal member of the options is not an AbortSignal.');
  }
  var input = options as ListenerOptionsInput;
  return {
    capture: Boolean(input.capture),
    once: Boolean(input.once),
    passive: Boolean(input.passive),
    signal: signal,
  };
}

// The event types whose listener is passive by default and whose trusted
// event becomes non-cancelable when a passive listener is on its path.
export var PASSIVE_INPUT_TYPES: Record<string, boolean> = {
  touchstart: true,
  touchmove: true,
  wheel: true,
  mousewheel: true,
};

// A touch or wheel listener on the window, the document, the document element
// or the body is passive unless the caller says otherwise (DOM standard).
export function defaultPassive(target: unknown, type: string) {
  if (type !== 'touchstart' && type !== 'touchmove' && type !== 'wheel' && type !== 'mousewheel') {
    return false;
  }
  if (target === globalThis) return true;
  if (target === null || typeof target !== 'object') return false;
  var targetRecord = target as NodeLike;
  if (targetRecord.nodeType === 9) return true;
  return targetRecord.localName === 'html' || targetRecord.localName === 'body';
}

export function passiveOf(target: unknown, type: string, options: unknown) {
  if (
    options === null ||
    typeof options !== 'object' ||
    (options as ListenerOptionsInput).passive === undefined
  ) {
    return defaultPassive(target, type);
  }
  return Boolean((options as ListenerOptionsInput).passive);
}

export function addEventListener(
  this: unknown,
  type: string,
  callback: unknown,
  options: ListenerOptions,
) {
  // A nullish receiver names the window, as the HTML standard says.
  var target = this === null || this === undefined ? globalThis : this;
  // The harness of a test file collects the `load` handlers of the window in
  // its own list, as the window of a browser keeps them for the load.
  var harnessLoad = windowState(globalThis)['harnessLoad'];
  if (target === globalThis && typeof harnessLoad === 'function') {
    (harnessLoad as (...args: unknown[]) => unknown)(String(type), callback);
  }
  // The options are read before a null callback returns, because the getters
  // of `capture` and `passive` still run (DOM standard).
  var key = keyOf(target);
  if (key === null) return;
  var typeString = String(type);
  var smilEvent =
    typeString === 'beginEvent' || typeString === 'endEvent' || typeString === 'repeatEvent';
  var options: ListenerOptions = optionsOf(options);
  options.passive = passiveOf(target, typeString, arguments[2]);
  if (callback === null || callback === undefined) return;
  if (smilEvent) ensureSmilLazy();
  // A signal that is already aborted adds nothing, and a signal that aborts
  // later removes the listener, as `add an event listener` says.
  var signal = options.signal;
  var linked = signal !== undefined && signal !== null;
  if (linked && signal!.aborted) return;
  var list = listFor(key, typeString, true)!;
  for (var i = 0; i < list.length; i += 1) {
    if (list[i]!.callback === callback && list[i]!.capture === options.capture) return;
  }
  // The incumbent global is the realm of the script that called
  // `addEventListener`, which can differ from the realm of the callback.
  var incumbent: unknown = undefined;
  if (typeof zipHost.__zipEnteredRealmGlobal === 'function') {
    try {
      var entered = (zipHost.__zipEnteredRealmGlobal as () => unknown)();
      if (entered !== null && entered !== undefined && typeof entered === 'object') {
        incumbent = entered;
      }
    } catch (ignored) {}
  }
  var entry = {
    callback: callback,
    capture: options.capture,
    once: options.once,
    passive: options.passive,
    removed: false,
    // The realm of the listener is fixed when it is added, because an error
    // it raises is reported to that global even after a proxy is revoked.
    realm: realmGlobalOf(callback),
    incumbent: incumbent,
  };
  list.push(entry);
  if (smilEvent) {
    var listenerAdded = (
      zipHost as unknown as { __zipSmilListenerAdded?: (target: unknown) => void }
    ).__zipSmilListenerAdded;
    if (typeof listenerAdded === 'function') listenerAdded(target);
  }
  if (linked && typeof signal!.addEventListener === 'function') {
    signal!.addEventListener(
      'abort',
      function () {
        removeListener(key, typeString, entry);
      },
      { once: true },
    );
  }
}

// Removing a listener reads only `capture`: the other members of the options
// are not part of the removal, and their getters must not run.
export function captureOf(options: unknown) {
  if (options === null || typeof options !== 'object') return Boolean(options);
  return Boolean((options as ListenerOptionsInput).capture);
}

export function removeEventListener(
  this: unknown,
  type: string,
  callback: unknown,
  options: unknown,
) {
  var target = this === null || this === undefined ? globalThis : this;
  var key = keyOf(target);
  if (key === null) return;
  var capture = captureOf(options);
  var list = listFor(key, String(type), false);
  if (list === null) return;
  for (var i = 0; i < list.length; i += 1) {
    if (list[i]!.callback === callback && list[i]!.capture === capture) {
      removeListener(key, String(type), list[i]!);
      return;
    }
  }
}

export function callListener(listener: ListenerEntry, currentTarget: unknown, event: EventLike) {
  var callback = listener.callback;
  if (typeof callback === 'function') {
    callback.call(currentTarget, event);
    return;
  }
  // An object listener is read once per dispatch, as the DOM standard says.
  if (callback === null || callback === undefined) return;
  var handle = (callback as { handleEvent?: unknown }).handleEvent;
  if (typeof handle !== 'function') {
    // The error belongs to the realm of the listener, as the WebIDL callback
    // context says, so a cross-realm listener throws its own `TypeError`.
    var realm = listener.realm === undefined ? globalThis : listener.realm;
    var TypeErrorOfRealm =
      typeof (realm as { TypeError?: unknown }).TypeError === 'function'
        ? (realm as { TypeError: new (message: string) => Error }).TypeError
        : TypeError;
    throw new TypeErrorOfRealm("The listener's handleEvent is not callable.");
  }
  (handle as (this: unknown, event: unknown) => void).call(callback, event);
}

// An error a listener raises belongs to the realm of the listener. A call
// through a revoked proxy makes V8 build its error in the calling realm, so
// the report carries the same kind of error from the realm of the listener.
export function realmError(error: unknown, realm: unknown) {
  if (realm === undefined || realm === null || realm === globalThis) return error;
  if (error === null || typeof error !== 'object') return error;
  try {
    var TypeErrorOfRealm = (realm as { TypeError?: unknown }).TypeError;
    if (typeof TypeErrorOfRealm !== 'function') return error;
    if (error instanceof TypeError && !(error instanceof TypeErrorOfRealm)) {
      return new (TypeErrorOfRealm as new (message: string) => Error)(String(error.message));
    }
  } catch (ignored) {
    return error;
  }
  return error;
}

// A listener that throws does not stop the dispatch: the error is reported to
// the window as an `error` event, as the DOM standard says. A listener of that
// error event that throws ends the report, so it cannot recurse without bound.
export var reporting = false;
function errorDetails(error: unknown): {
  message: string;
  filename: string;
  lineno: number;
  colno: number;
} {
  var message = '';
  var filename = '';
  var lineno = 0;
  var colno = 0;
  try {
    if (
      error !== null &&
      error !== undefined &&
      (error as { message?: unknown }).message !== undefined
    ) {
      var name = (error as { name?: unknown }).name;
      var text = String((error as { message?: unknown }).message);
      message = name ? String(name) + ': ' + text : text;
      var stack = (error as { stack?: unknown }).stack;
      if (typeof stack === 'string') {
        var match = /(?:\(|\bat\s+)([^()\s]+):(\d+):(\d+)\)?/.exec(stack);
        if (match) {
          filename = match[1]!;
          lineno = Number(match[2]) || 0;
          colno = Number(match[3]) || 0;
        }
      }
    } else {
      message = String(error);
    }
  } catch (ignored) {
    message = '';
  }
  return { message: message, filename: filename, lineno: lineno, colno: colno };
}
export function reportException(error: unknown, target: unknown) {
  if (reporting) return;
  var global = target === undefined || target === null ? globalThis : target;
  var details = errorDetails(error);
  var workerReport = windowState(global)['workerReportError'];
  if (typeof workerReport === 'function') {
    (
      workerReport as (
        message: string,
        filename: string,
        lineno: number,
        colno: number,
        thrown: unknown,
      ) => void
    )(details.message, details.filename, details.lineno, details.colno, error);
    return;
  }
  var event = new (ErrorEvent as unknown as new (type: string, init?: EventInitDict) => EventLike)(
    'error',
    {
      cancelable: true,
      message: details.message,
      filename: details.filename,
      lineno: details.lineno,
      colno: details.colno,
      error: error,
    },
  );
  reporting = true;
  try {
    (global as { dispatchEvent: (event: unknown) => boolean }).dispatchEvent(event);
  } catch (ignored) {
    // A window listener that throws changes nothing.
  } finally {
    reporting = false;
  }
}

export function windowEventIsOurs() {
  var descriptor = Object.getOwnPropertyDescriptor(globalThis, 'event');
  if (descriptor === undefined || eventAccessor === null) return false;
  // The Window receiver guard wraps the accessors of the global; the marker
  // under the wrapped getter names the getter this module defined.
  var getter: unknown = descriptor.get;
  if (getter !== null && (typeof getter === 'object' || typeof getter === 'function')) {
    var target = (getter as Record<symbol, unknown>)[Symbol.for('zip.guardTarget')];
    if (target !== undefined) getter = target;
  }
  return getter === eventAccessor.get;
}

// A listener sees the event through the `event` property of its own realm,
// not the realm of the object it was registered on. The restore function
// puts the previous event of that realm back after the call.
export function setEventForRealm(realm: unknown, value: unknown) {
  var global: unknown = realm === null || realm === undefined ? globalThis : realm;
  if (global === globalThis) {
    if (!windowEventIsOurs()) return function () {};
    var previous = windowEvent;
    windowEvent = value;
    return function () {
      windowEvent = previous;
    };
  }
  var setter = windowState(global)['setEventForRealm'];
  if (typeof setter === 'function') {
    return (setter as (this: unknown, value: unknown) => () => void).call(global, value);
  }
  return function () {};
}

// Installs the report hook the bindings call for an exception of a callback.
export function installReportHook(): void {
  // The bindings of other modules report an exception of a callback through
  // this hook, so the window `error` event sees it as a browser's does.
  Object.defineProperty(windowState(globalThis), 'reportException', {
    value: reportException,
    configurable: true,
  });
}

// Installs `window.event` and the realm hooks that set it during a dispatch.
export function installWindowEventHooks(): void {
  // `window.event` is [Replaceable]: a script may replace it with a data
  // property, and a dispatch then leaves the replaced value alone.
  eventAccessor = {
    // `window.event` belongs to one global: a frame window is an object of its
    // own, and its `event` stays undefined even while the page dispatches.
    get: function () {
      return this === globalThis ? windowEvent : undefined;
    },
    set: function (value: unknown) {
      Object.defineProperty(globalThis, 'event', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  };
  Object.defineProperty(globalThis, 'event', eventAccessor!);
  Object.defineProperty(windowState(globalThis), 'setEventForRealm', {
    value: function (value: unknown) {
      if (!windowEventIsOurs()) return function () {};
      var previous = windowEvent;
      windowEvent = value;
      return function () {
        windowEvent = previous;
      };
    },
    configurable: true,
  });
  // Runs one handler with the event visible as `window.event` of its realm.
  // The frame module calls the `onload` properties itself, as a browser's
  // frame load does, and those calls sit outside a dispatch of the event.
  Object.defineProperty(windowState(globalThis), 'invokeEventHandler', {
    value: function (
      callback: { call: (thisArg: unknown, ...args: unknown[]) => unknown },
      thisArg: unknown,
      event: unknown,
    ) {
      var realm = realmGlobalOf(callback);
      var restore = setEventForRealm(realm, insideShadowTree(thisArg) ? undefined : event);
      if (typeof zipHost.__zipPushRealmGlobal === 'function') {
        zipHost.__zipPushRealmGlobal(realm, true);
      }
      try {
        return callback.call(thisArg, event);
      } finally {
        if (typeof zipHost.__zipPopRealmGlobal === 'function') {
          zipHost.__zipPopRealmGlobal();
        }
        restore();
      }
    },
    configurable: true,
  });
}
