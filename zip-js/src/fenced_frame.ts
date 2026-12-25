// The Fenced Frame API surface: `HTMLFencedFrameElement.config`,
// `FencedFrameConfig`, `Fence`, `window.fence`, and the fenced focus and
// activation rules.
//
// A fenced frame is a frame element that loads the URL held by its config.
// Its document is not reachable from the embedder, its user activation is its
// own tree, and script focus cannot cross its boundary without activation.
// The IDL is `tests/wpt/interfaces/fenced-frame.idl`.
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  if (globalRecord['FencedFrameConfig'] !== undefined) {
    return;
  }

  interface ElementLike {
    localName?: string;
    ownerDocument?: Document | null;
    __zipFencedSource?: unknown;
  }

  interface WindowLike {
    parent?: unknown;
    frameElement?: unknown;
  }

  var CONFIG_URL = Symbol.for('zip.fencedFrameConfig.url');
  var CONFIG_VALUE = Symbol.for('zip.fencedFrameElement.config');

  function label(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  // ---- FencedFrameConfig --------------------------------------------------

  function FencedFrameConfig(this: Record<symbol, unknown>, url: unknown) {
    if (new.target === undefined) {
      throw new TypeError('Illegal constructor');
    }
    var text = String(url);
    var base = '';
    var here: URL | null = null;
    try {
      var doc = (globalThis as unknown as { document?: { baseURI?: unknown } }).document;
      if (doc !== undefined && doc !== null && typeof doc.baseURI === 'string') {
        base = doc.baseURI;
      }
    } catch (error) {}
    if (base === '') {
      try {
        var loc = (globalThis as unknown as { location?: { href?: unknown } }).location;
        if (loc !== undefined && loc !== null && typeof loc.href === 'string') {
          base = loc.href;
        }
      } catch (error) {}
    }
    var parsed: URL;
    try {
      parsed = new URL(text, base === '' ? undefined : base);
    } catch (error) {
      throw new TypeError('The URL is invalid');
    }
    try {
      if (base !== '') here = new URL(base);
    } catch (error) {
      here = null;
    }
    if (here === null || parsed.origin !== here.origin) {
      throw new TypeError('The URL must be same-origin with the document');
    }
    this[CONFIG_URL] = parsed.href;
  }
  label(FencedFrameConfig, 'FencedFrameConfig', 1);
  Object.defineProperty(FencedFrameConfig.prototype, 'constructor', {
    value: FencedFrameConfig,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(FencedFrameConfig.prototype, Symbol.toStringTag, {
    value: 'FencedFrameConfig',
    configurable: true,
  });
  Object.defineProperty(FencedFrameConfig.prototype, 'setSharedStorageContext', {
    value: function setSharedStorageContext(contextString: unknown) {
      if (this === null || typeof this !== 'object') {
        throw new TypeError('Illegal invocation');
      }
      (this as unknown as Record<symbol, unknown>)[Symbol.for('zip.fencedFrameConfig.context')] =
        String(contextString);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'FencedFrameConfig', {
    value: FencedFrameConfig,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  function configUrl(value: unknown): string | null {
    if (value === null || typeof value !== 'object') {
      return null;
    }
    var stored = (value as Record<symbol, unknown>)[CONFIG_URL];
    return typeof stored === 'string' ? stored : null;
  }

  // ---- Fence and window.fence ---------------------------------------------

  function Fence() {
    throw new TypeError('Illegal constructor');
  }
  label(Fence, 'Fence', 0);
  Object.defineProperty(Fence.prototype, 'constructor', {
    value: Fence,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Fence.prototype, Symbol.toStringTag, {
    value: 'Fence',
    configurable: true,
  });
  var fenceMethods: Record<string, { fn: () => unknown; length: number }> = {
    reportEvent: { fn: function () {}, length: 0 },
    setReportEventDataForAutomaticBeacons: { fn: function () {}, length: 0 },
    getNestedConfigs: {
      fn: function () {
        return [];
      },
      length: 0,
    },
    disableUntrustedNetwork: {
      fn: function () {
        return Promise.resolve();
      },
      length: 0,
    },
    notifyEvent: { fn: function () {}, length: 1 },
  };
  Object.keys(fenceMethods).forEach(function (name: string) {
    var entry = fenceMethods[name]!;
    label(entry.fn, name, entry.length);
    Object.defineProperty(Fence.prototype, name, {
      value: entry.fn,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  });
  Object.defineProperty(globalThis, 'Fence', {
    value: Fence,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  // The fenced frame element that roots the tree of `win`, or null when the
  // window is not inside a fenced frame tree.
  function fencedRootOf(win: unknown): ElementLike | null {
    var current = win as WindowLike | null | undefined;
    for (var guard = 0; guard < 64; guard++) {
      if (current === null || current === undefined) return null;
      var frameElement = current.frameElement as ElementLike | null | undefined;
      if (frameElement === null || frameElement === undefined) return null;
      if (frameElement.localName === 'fencedframe') return frameElement;
      var parent = current.parent as WindowLike | null | undefined;
      if (parent === null || parent === undefined || parent === current) return null;
      current = parent;
    }
    return null;
  }

  var fenceInstance = Object.create(Fence.prototype) as object;
  Object.defineProperty(globalThis, 'fence', {
    get: function () {
      return fencedRootOf(globalThis) !== null ? fenceInstance : null;
    },
    enumerable: true,
    configurable: true,
  });

  // ---- HTMLFencedFrameElement.config --------------------------------------

  var elementConstructor = globalRecord['HTMLFencedFrameElement'] as
    | { prototype?: object }
    | undefined;
  if (elementConstructor !== undefined && elementConstructor !== null) {
    var prototype = elementConstructor.prototype;
    if (prototype !== undefined && prototype !== null) {
      Object.defineProperty(prototype, 'config', {
        get: function (this: ElementLike) {
          var stored = (this as unknown as Record<symbol, unknown>)[CONFIG_VALUE];
          return stored === undefined ? null : stored;
        },
        set: function (this: ElementLike, value: unknown) {
          if (value === null || value === undefined) {
            (this as unknown as Record<symbol, unknown>)[CONFIG_VALUE] = null;
            this.__zipFencedSource = '';
          } else {
            var url = configUrl(value);
            if (url === null) {
              throw new TypeError('The value is not a FencedFrameConfig');
            }
            (this as unknown as Record<symbol, unknown>)[CONFIG_VALUE] = value;
            this.__zipFencedSource = url;
          }
          var schedule = windowState(globalThis)['scheduleFrame'];
          if (typeof schedule === 'function') {
            try {
              (schedule as (element: unknown) => void)(this);
            } catch (error) {}
          }
        },
        enumerable: true,
        configurable: true,
      });
    }
  }

  // ---- fenced focus rules -------------------------------------------------

  function activationTree(): { isActive?: boolean; hasBeenActive?: boolean } {
    var state = windowState(globalThis);
    var tree = state['activationTree'] as
      | { isActive?: boolean; hasBeenActive?: boolean }
      | undefined;
    if (tree === undefined || tree === null || typeof tree !== 'object') {
      tree = { isActive: false, hasBeenActive: false };
      state['activationTree'] = tree;
    }
    return tree;
  }

  function parentActiveElement(root: ElementLike): Element | null {
    var doc = root.ownerDocument as Document | null | undefined;
    if (doc === null || doc === undefined) return null;
    try {
      return doc.activeElement;
    } catch (error) {
      return null;
    }
  }

  // A script focus inside a fenced tree may cross the fenced boundary only
  // when the fenced frame already has the focus or the tree has transient
  // activation; crossing consumes the activation.
  windowState(globalThis)['fencedFocusCheck'] = function (): boolean {
    var root = fencedRootOf(globalThis);
    if (root === null) return true;
    if (parentActiveElement(root) === root) return true;
    var tree = activationTree();
    if (tree.isActive !== true) return false;
    tree.isActive = false;
    return true;
  };

  // `window.focus()` in a fenced tree follows the same rule: with activation
  // it pulls the focus out of the embedder and consumes the activation; with
  // none it does nothing. The embedder keeps its focus.
  windowState(globalThis)['fencedWindowFocus'] = function (): boolean {
    var root = fencedRootOf(globalThis);
    if (root === null) return false;
    var tree = activationTree();
    if (tree.isActive !== true) return true;
    tree.isActive = false;
    var active = parentActiveElement(root);
    var doc = root.ownerDocument as Document | null | undefined;
    if (
      doc !== null &&
      doc !== undefined &&
      active !== null &&
      active !== doc.body &&
      active !== doc.documentElement &&
      typeof (active as unknown as { blur?: unknown }).blur === 'function'
    ) {
      (active as unknown as { blur: () => void }).blur();
    }
    return true;
  };
})();
