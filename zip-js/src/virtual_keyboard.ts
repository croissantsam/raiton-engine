// The VirtualKeyboard API (`navigator.virtualKeyboard` and `VirtualKeyboard`).
//
// The IDL is `[SecureContext] partial interface Navigator { [SameObject]
// readonly attribute VirtualKeyboard virtualKeyboard; }` and `[Exposed=Window,
// SecureContext] interface VirtualKeyboard : EventTarget`. The virtual keyboard
// belongs to the host: this module asks the host functions of
// `virtual_keyboard.rs` for the show/hide request, the bounding rectangle, the
// `overlaysContent` state and the geometry generation that drives the
// `geometrychange` event. A host with no keyboard answers an empty rectangle
// and ignores show and hide.
//
// A focused editable element whose effective policy is `auto` asks the host to
// show the keyboard, and focus leaving editable content asks it to hide, as a
// user agent does with an on-screen keyboard. The `keyboard-inset-*`
// environment values read the current rectangle through the window state.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  var record = globalThis as unknown as {
    isSecureContext?: unknown;
    VirtualKeyboard?: unknown;
    navigator?: object;
    DOMRect?: new (x: number, y: number, width: number, height: number) => object;
    Event?: new (type: string) => object;
  };
  if (record.isSecureContext !== true) return;
  if (record.VirtualKeyboard !== undefined) return;

  interface VirtualKeyboardHost {
    __zipVirtualKeyboardShow?: () => void;
    __zipVirtualKeyboardHide?: () => void;
    __zipVirtualKeyboardVisible?: () => boolean;
    __zipVirtualKeyboardRect?: () => unknown;
    __zipVirtualKeyboardOverlaysContent?: () => boolean;
    __zipVirtualKeyboardSetOverlaysContent?: (value: boolean) => void;
    __zipVirtualKeyboardGeneration?: () => number;
  }

  var host = zipHost as unknown as VirtualKeyboardHost;

  interface ListenerTarget {
    addEventListener: (type: string, listener: (event: unknown) => void) => void;
    removeEventListener: (type: string, listener: (event: unknown) => void) => void;
  }

  function rectValues(): [number, number, number, number] {
    var raw: unknown = null;
    if (typeof host.__zipVirtualKeyboardRect === 'function') {
      try {
        raw = host.__zipVirtualKeyboardRect();
      } catch (error) {
        raw = null;
      }
    }
    if (Array.isArray(raw) && raw.length >= 4) {
      var x = Number(raw[0]);
      var y = Number(raw[1]);
      var width = Number(raw[2]);
      var height = Number(raw[3]);
      if (
        isFinite(x) &&
        isFinite(y) &&
        isFinite(width) &&
        isFinite(height) &&
        width > 0 &&
        height > 0
      ) {
        return [x, y, width, height];
      }
    }
    return [0, 0, 0, 0];
  }

  function isVisible(): boolean {
    if (typeof host.__zipVirtualKeyboardVisible === 'function') {
      try {
        return host.__zipVirtualKeyboardVisible() === true;
      } catch (error) {}
    }
    return false;
  }

  function showKeyboard(): void {
    if (typeof host.__zipVirtualKeyboardShow === 'function') host.__zipVirtualKeyboardShow();
  }

  function hideKeyboard(): void {
    if (typeof host.__zipVirtualKeyboardHide === 'function') host.__zipVirtualKeyboardHide();
  }

  function readOverlaysContent(): boolean {
    if (typeof host.__zipVirtualKeyboardOverlaysContent !== 'function') return false;
    try {
      return host.__zipVirtualKeyboardOverlaysContent() === true;
    } catch (error) {
      return false;
    }
  }

  var handlers = new WeakMap<object, ((event: unknown) => void) | null>();
  var keyboard: object = Object.create(VirtualKeyboard.prototype) as object;
  handlers.set(keyboard, null);

  function VirtualKeyboard() {
    throw new TypeError('Illegal constructor');
  }

  var eventTarget = (globalThis as unknown as { EventTarget?: { prototype: object } }).EventTarget;
  if (eventTarget !== undefined && eventTarget !== null) {
    Object.setPrototypeOf(VirtualKeyboard, eventTarget);
    Object.setPrototypeOf(VirtualKeyboard.prototype, eventTarget.prototype);
  }
  Object.defineProperty(VirtualKeyboard.prototype, 'constructor', {
    value: VirtualKeyboard,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(VirtualKeyboard.prototype, Symbol.toStringTag, {
    value: 'VirtualKeyboard',
    configurable: true,
  });
  Object.defineProperty(VirtualKeyboard, 'prototype', {
    value: VirtualKeyboard.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });

  function nameAccessor(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  function brandCheck(receiver: unknown): object {
    if (receiver !== keyboard) {
      throw new TypeError('Illegal invocation');
    }
    return keyboard;
  }

  var showFn = function (this: unknown) {
    brandCheck(this);
    showKeyboard();
  };
  nameAccessor(showFn, 'show', 0);
  Object.defineProperty(VirtualKeyboard.prototype, 'show', {
    value: showFn,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  var hideFn = function (this: unknown) {
    brandCheck(this);
    hideKeyboard();
  };
  nameAccessor(hideFn, 'hide', 0);
  Object.defineProperty(VirtualKeyboard.prototype, 'hide', {
    value: hideFn,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  var getBoundingRect = function (this: unknown) {
    brandCheck(this);
    var rect = rectValues();
    if (typeof record.DOMRect === 'function') {
      return new record.DOMRect(rect[0], rect[1], rect[2], rect[3]);
    }
    return {
      x: rect[0],
      y: rect[1],
      width: rect[2],
      height: rect[3],
      top: rect[1],
      left: rect[0],
      right: rect[0] + rect[2],
      bottom: rect[1] + rect[3],
    };
  };
  nameAccessor(getBoundingRect, 'get boundingRect', 0);
  Object.defineProperty(VirtualKeyboard.prototype, 'boundingRect', {
    get: getBoundingRect,
    enumerable: true,
    configurable: true,
  });

  var getOverlaysContent = function (this: unknown) {
    brandCheck(this);
    return readOverlaysContent();
  };
  nameAccessor(getOverlaysContent, 'get overlaysContent', 0);
  var setOverlaysContent = function (this: unknown, value: unknown) {
    brandCheck(this);
    if (typeof host.__zipVirtualKeyboardSetOverlaysContent === 'function') {
      host.__zipVirtualKeyboardSetOverlaysContent(Boolean(value));
    }
  };
  nameAccessor(setOverlaysContent, 'set overlaysContent', 1);
  Object.defineProperty(VirtualKeyboard.prototype, 'overlaysContent', {
    get: getOverlaysContent,
    set: setOverlaysContent,
    enumerable: true,
    configurable: true,
  });

  var getOnGeometryChange = function (this: unknown) {
    var target = brandCheck(this);
    var handler = handlers.get(target);
    return handler === undefined ? null : handler;
  };
  nameAccessor(getOnGeometryChange, 'get ongeometrychange', 0);
  var setOnGeometryChange = function (this: unknown, value: unknown) {
    var target = brandCheck(this);
    var previous = handlers.get(target);
    if (previous !== undefined && previous !== null) {
      (target as ListenerTarget).removeEventListener('geometrychange', previous);
    }
    var next = typeof value === 'function' ? (value as (event: unknown) => void) : null;
    handlers.set(target, next);
    if (next !== null) {
      (target as ListenerTarget).addEventListener('geometrychange', next);
    }
  };
  nameAccessor(setOnGeometryChange, 'set ongeometrychange', 1);
  Object.defineProperty(VirtualKeyboard.prototype, 'ongeometrychange', {
    get: getOnGeometryChange,
    set: setOnGeometryChange,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(globalThis, 'VirtualKeyboard', {
    value: VirtualKeyboard,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  var navigatorObject = record.navigator;
  if (navigatorObject !== undefined && navigatorObject !== null) {
    var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
    if (navigatorPrototype !== null && navigatorPrototype !== Object.prototype) {
      var getVirtualKeyboard = function (this: unknown) {
        if (this !== navigatorObject) {
          throw new TypeError('Illegal invocation');
        }
        return keyboard;
      };
      nameAccessor(getVirtualKeyboard, 'get virtualKeyboard', 0);
      Object.defineProperty(navigatorPrototype, 'virtualKeyboard', {
        get: getVirtualKeyboard,
        enumerable: true,
        configurable: true,
      });
    }
  }

  // ----- geometrychange delivery ------------------------------------------

  var lastGeneration: number | null = null;

  function currentGeneration(): number {
    if (typeof host.__zipVirtualKeyboardGeneration !== 'function') return 0;
    try {
      return Number(host.__zipVirtualKeyboardGeneration()) || 0;
    } catch (error) {
      return 0;
    }
  }

  function pump(): void {
    var generation = currentGeneration();
    if (lastGeneration === null) {
      lastGeneration = generation;
      return;
    }
    if (generation === lastGeneration) return;
    lastGeneration = generation;
    var event: object | null = null;
    try {
      if (typeof record.Event === 'function') event = new record.Event('geometrychange');
    } catch (error) {
      event = null;
    }
    if (event === null) return;
    try {
      (
        keyboard as unknown as ListenerTarget & { dispatchEvent: (e: object) => boolean }
      ).dispatchEvent(event);
    } catch (error) {}
  }
  (zipHost as unknown as { __zipVirtualKeyboardPump?: unknown }).__zipVirtualKeyboardPump = pump;

  // ----- automatic policy keyboard on focus ---------------------------------

  function isEditable(element: unknown): boolean {
    if (element === null || element === undefined || typeof element !== 'object') return false;
    var node = element as {
      hasAttribute?: (name: string) => boolean;
      getAttribute?: (name: string) => string | null;
      nodeType?: number;
    };
    if (
      node.nodeType !== 1 ||
      typeof node.hasAttribute !== 'function' ||
      typeof node.getAttribute !== 'function'
    )
      return false;
    if (!node.hasAttribute('contenteditable')) return false;
    var value = String(node.getAttribute('contenteditable') || '')
      .trim()
      .toLowerCase();
    return value === '' || value === 'true' || value === 'plaintext-only';
  }

  function policyOf(element: unknown): string {
    if (element === null || element === undefined || typeof element !== 'object') return '';
    var value = (element as { virtualKeyboardPolicy?: unknown }).virtualKeyboardPolicy;
    var text = typeof value === 'string' ? value : '';
    return text === 'manual' ? 'manual' : 'auto';
  }

  var autoShown = false;

  function onFocusIn(event: unknown): void {
    var target =
      event !== null && event !== undefined ? (event as { target?: unknown }).target : null;
    if (!isEditable(target) || policyOf(target) !== 'auto') return;
    showKeyboard();
    autoShown = isVisible();
  }

  function onFocusOut(event: unknown): void {
    if (!autoShown) return;
    var next =
      event !== null && event !== undefined
        ? (event as { relatedTarget?: unknown }).relatedTarget
        : null;
    if (isEditable(next) && policyOf(next) === 'auto') return;
    hideKeyboard();
    autoShown = false;
  }

  try {
    var doc = (globalThis as unknown as { document?: EventTarget }).document;
    if (doc !== undefined && doc !== null && typeof doc.addEventListener === 'function') {
      doc.addEventListener('focusin', onFocusIn as (event: Event) => void, true);
      doc.addEventListener('focusout', onFocusOut as (event: Event) => void, true);
    }
  } catch (error) {}

  // ----- keyboard-inset-* environment values --------------------------------

  var INSET_NAMES: Record<string, boolean> = {
    'keyboard-inset-top': true,
    'keyboard-inset-right': true,
    'keyboard-inset-bottom': true,
    'keyboard-inset-left': true,
    'keyboard-inset-width': true,
    'keyboard-inset-height': true,
  };

  function insetValue(name: string): string | null {
    if (INSET_NAMES[name] !== true) return null;
    var rect = rectValues();
    if (rect[2] <= 0 || rect[3] <= 0) return '0px';
    var state = windowState(globalThis);
    var viewport = state['viewport'] as { width?: unknown; height?: unknown } | undefined;
    var viewportWidth = 1024;
    var viewportHeight = 768;
    if (viewport !== undefined && viewport !== null && typeof viewport === 'object') {
      if (typeof viewport.width === 'number' && viewport.width > 0) viewportWidth = viewport.width;
      if (typeof viewport.height === 'number' && viewport.height > 0)
        viewportHeight = viewport.height;
    }
    var top = Math.max(0, rect[1]);
    var left = Math.max(0, rect[0]);
    var right = Math.max(0, viewportWidth - (rect[0] + rect[2]));
    var bottom = Math.max(0, viewportHeight - (rect[1] + rect[3]));
    var value: number;
    if (name === 'keyboard-inset-top') value = top;
    else if (name === 'keyboard-inset-right') value = right;
    else if (name === 'keyboard-inset-bottom') value = bottom;
    else if (name === 'keyboard-inset-left') value = left;
    else if (name === 'keyboard-inset-width') value = Math.max(0, viewportWidth - left - right);
    else value = Math.max(0, viewportHeight - top - bottom);
    return String(Math.round(value * 10000) / 10000) + 'px';
  }

  var state = windowState(globalThis);
  state['keyboardInset'] = insetValue;
})();
