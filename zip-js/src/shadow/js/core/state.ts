import { host as zipHost } from 'zip:host';
export interface ShadowRecord {
  host?: ShadowElement;
  root?: ShadowElement;
  mode?: string;
  clonable?: boolean;
  delegatesFocus?: boolean;
  serializable?: boolean;
  slotAssignment?: string;
  referenceTarget?: string | null;
  customElementRegistry?: boolean;
  declarative?: boolean;
  availableToInternals?: boolean;
}
export interface ShadowElement {
  nodeType?: number;
  localName?: string;
  namespaceURI?: string;
  childNodes: ArrayLike<ShadowElement>;
  firstChild?: ShadowElement | null;
  parentNode?: ShadowElement | null;
  ownerDocument?: Document | null;
  querySelectorAll(selector: string): ArrayLike<ShadowElement>;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  attachShadow(init: unknown): ShadowElement;
  appendChild(node: unknown): unknown;
  removeChild(node: unknown): unknown;
  cloneNode(deep?: boolean): ShadowElement;
  dispatchEvent(event: unknown): unknown;
  content?: ShadowElement | null;
  __zipShadowRoot?: boolean;
  __zipDeclarativeRoot?: ShadowElement | null;
  __zipDeclarativeHost?: ShadowElement;
  __zipShadowRecord?: ShadowRecord;
  __zipHostShadowRecord?: ShadowRecord;
}
export interface ShadowInit {
  mode?: string;
  clonable?: boolean;
  delegatesFocus?: boolean;
  serializable?: boolean;
  slotAssignment?: string;
  referenceTarget?: string | null;
  customElementRegistry?: unknown;
}
export var OPEN = 'open';
export var CLOSED = 'closed';
// The record of one host: its root and its mode.
export var HOSTS = new WeakMap<object, ShadowRecord>();
// The record of one root: its host and its mode.
export var ROOTS = new WeakMap<object, ShadowRecord>();
// A shadow root and its host carry their record as a hidden property too,
// so another realm that calls a method on them reads the same record.
export function rootRecord(root: unknown): ShadowRecord | undefined {
  if (root === null || (typeof root !== 'object' && typeof root !== 'function')) {
    return undefined;
  }
  var record = ROOTS.get(root as object);
  return record === undefined ? (root as ShadowElement).__zipShadowRecord : record;
}
export function hostRecord(host: unknown): ShadowRecord | undefined {
  if (host === null || (typeof host !== 'object' && typeof host !== 'function')) {
    return undefined;
  }
  var record = HOSTS.get(host as object);
  return record === undefined ? (host as ShadowElement).__zipHostShadowRecord : record;
}
// Every shadow root of the realm, so a slot assignment pass can find them.
export var ROOT_LIST = new Set<ShadowElement>();
// The slottables assigned to one slot, in tree order.
export var ASSIGNED = new WeakMap<object, ShadowElement[]>();
// The slot a slottable is assigned to, or absent.
export var NODE_SLOT = new WeakMap<object, ShadowElement>();
// The assigned nodes a page could observe at the last pass, so a node that
// enters or leaves the host lights its slot too.
export var OBSERVED = new WeakMap<object, ShadowElement[]>();
// The slots whose assigned nodes changed since the last notification.
export var CHANGED = new Set<ShadowElement>();
// The fallback children of a slot, and every slot seen by a pass.
export var FALLBACK = new WeakMap<object, ShadowElement[]>();
// The manually assigned nodes of a slot in a manual shadow root.
export var MANUAL = new WeakMap<object, ShadowElement[]>();
// Every slot that holds a manual assignment, including a detached slot, so a
// later assignment can take its node away from it.
export var MANUAL_SLOTS = new Set<ShadowElement>();
export var KNOWN_SLOTS = new Set<ShadowElement>();

export function ShadowRoot() {
  throw new TypeError('ShadowRoot is not constructible');
}
ShadowRoot.prototype = Object.create(DocumentFragment.prototype);
Object.defineProperty(ShadowRoot.prototype, 'constructor', {
  value: ShadowRoot,
  writable: true,
  configurable: true,
});
Object.defineProperty(ShadowRoot.prototype, Symbol.toStringTag, {
  value: 'ShadowRoot',
  configurable: true,
});

export function recordOf(root: object): ShadowRecord {
  var record = rootRecord(root);
  if (record === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return record;
}

export function accessor(
  target: object,
  name: PropertyKey,
  get: (this: ShadowElement) => unknown,
  set?: (this: ShadowElement, value: unknown) => void,
): void {
  Object.defineProperty(target, name, {
    get: get,
    set: set,
    enumerable: true,
    configurable: true,
  } as PropertyDescriptor);
}

accessor(ShadowRoot.prototype, 'host', function () {
  return recordOf(this).host;
});
accessor(ShadowRoot.prototype, 'activeElement', function () {
  var helper = zipHost.__zipShadowRootActiveElement;
  return typeof helper === 'function' ? helper(this) : null;
});
accessor(ShadowRoot.prototype, 'mode', function () {
  return recordOf(this).mode;
});
accessor(ShadowRoot.prototype, 'clonable', function () {
  return recordOf(this).clonable === true;
});
accessor(ShadowRoot.prototype, 'delegatesFocus', function () {
  return recordOf(this).delegatesFocus === true;
});
accessor(ShadowRoot.prototype, 'serializable', function () {
  return recordOf(this).serializable === true;
});
accessor(ShadowRoot.prototype, 'slotAssignment', function () {
  return recordOf(this).slotAssignment === 'manual' ? 'manual' : 'named';
});
accessor(
  ShadowRoot.prototype,
  'referenceTarget',
  function () {
    var value = recordOf(this).referenceTarget;
    return value === undefined ? null : value;
  },
  function (value) {
    var record = recordOf(this);
    var next = value === null || value === undefined ? null : String(value);
    record.referenceTarget = next;
    var host = record.host;
    var hostRec = host === undefined ? undefined : hostRecord(host);
    if (hostRec !== undefined) hostRec.referenceTarget = next;
  },
);
accessor(ShadowRoot.prototype, 'styleSheets', function () {
  recordOf(this);
  return typeof zipHost.__zipStyleSheetsOf === 'function' ? zipHost.__zipStyleSheetsOf(this) : [];
});
accessor(
  ShadowRoot.prototype,
  'innerHTML',
  function () {
    recordOf(this);
    return zipHost.__zipInnerHTML(this);
  },
  function (value) {
    recordOf(this);
    zipHost.__zipSetInnerHTML(this, String(value));
  },
);

// A cached selection view of one shadow root: it reads the selection of the
// root's document, and its toString() shows the text of a range inside the
// shadow tree while the document selection hides it.
var SELECTION_VIEWS = new WeakMap<object, object>();
Object.defineProperty(ShadowRoot.prototype, 'getSelection', {
  value: function (this: ShadowElement) {
    recordOf(this);
    var cached = SELECTION_VIEWS.get(this as unknown as object);
    if (cached !== undefined) {
      return cached;
    }
    var owner = this.ownerDocument;
    var view = owner && owner.defaultView;
    var selection =
      view && typeof view.getSelection === 'function'
        ? view.getSelection()
        : typeof globalThis.getSelection === 'function'
          ? globalThis.getSelection()
          : null;
    if (selection === null || selection === undefined || typeof selection !== 'object') {
      return null;
    }
    var proxy = Object.create(selection);
    Object.defineProperty(proxy, '__shadowVisible', { value: true });
    SELECTION_VIEWS.set(this as unknown as object, proxy);
    return proxy;
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(ShadowRoot.prototype, 'elementFromPoint', {
  value: function (this: ShadowElement, x: unknown, y: unknown) {
    recordOf(this);
    if (arguments.length < 2) {
      throw new TypeError('elementFromPoint needs two arguments');
    }
    var fx = Number(x);
    var fy = Number(y);
    if (!isFinite(fx) || !isFinite(fy)) {
      throw new TypeError('The point must be finite');
    }
    if (fx < 0 || fy < 0) {
      return null;
    }
    return null;
  },
  writable: true,
  enumerable: true,
  configurable: true,
});
Object.defineProperty(ShadowRoot.prototype, 'elementsFromPoint', {
  value: function (this: ShadowElement, x: unknown, y: unknown) {
    recordOf(this);
    if (arguments.length < 2) {
      throw new TypeError('elementsFromPoint needs two arguments');
    }
    var fx = Number(x);
    var fy = Number(y);
    if (!isFinite(fx) || !isFinite(fy)) {
      throw new TypeError('The point must be finite');
    }
    if (fx < 0 || fy < 0) {
      return [];
    }
    return [];
  },
  writable: true,
  enumerable: true,
  configurable: true,
});

// Creates a shadow root in the realm of the host's node document.
