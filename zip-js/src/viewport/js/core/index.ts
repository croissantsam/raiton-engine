// Entry point of the viewport bundle: the layout viewport size globals and
// `window.visualViewport`. The host gives the layout viewport size of the
// window; a window with no host size keeps the 1024 by 768 default.

import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { initialScaleOf, parseMetaViewport } from '../../../shared/meta-viewport';
import { setViewportSize, viewportOf } from '../../../shared/viewport';
import { Viewport, VisualViewport, createViewport, createVisualViewport } from './viewport';
import { defineReplaceable } from '../../../shared/replaceable';
import { screensFor } from '../../../shared/window-management';

// Reads the `content` of the first `<meta name="viewport">` in the document.
function metaViewportContent(): string | null {
  var documentObject = (
    globalThis as unknown as {
      document?: { querySelectorAll?: (selector: string) => ArrayLike<Element> };
    }
  ).document;
  if (
    documentObject === undefined ||
    documentObject === null ||
    typeof documentObject.querySelectorAll !== 'function'
  ) {
    return null;
  }
  var metas = documentObject.querySelectorAll('meta');
  for (var index = 0; index < metas.length; index += 1) {
    var meta = metas[index] as Element;
    var name = typeof meta.getAttribute === 'function' ? meta.getAttribute('name') : null;
    if (name === null || name === undefined || String(name).toLowerCase() !== 'viewport') {
      continue;
    }
    var content = typeof meta.getAttribute === 'function' ? meta.getAttribute('content') : null;
    return content === null || content === undefined ? '' : String(content);
  }
  return null;
}

// A top-level page with `<meta name="viewport">` takes the clamped initial
// scale. The realm is created before the document is parsed, so this runs on
// the first `visualViewport` read and retries while the meta is absent.
function applyMetaViewport(): void {
  if (windowState(globalThis)['metaViewportApplied'] === true) return;
  var frameElement = (globalThis as unknown as { frameElement?: unknown }).frameElement;
  if (frameElement !== undefined && frameElement !== null) return;
  var content = metaViewportContent();
  if (content === null) return;
  var record = viewportOf(globalThis);
  record.scale = initialScaleOf(parseMetaViewport(content), record.width, record.height);
  windowState(globalThis)['metaViewportApplied'] = true;
}

function install(): void {
  if ((zipHost.__zipViewportInstalled as unknown as boolean) === true) {
    return;
  }
  if (typeof EventTarget !== 'function') {
    return;
  }
  (zipHost as unknown as { __zipViewportInstalled: boolean }).__zipViewportInstalled = true;

  setViewportSize(
    globalThis,
    Number(zipHost.__zipViewportWidth()),
    Number(zipHost.__zipViewportHeight()),
  );

  (globalThis as unknown as { VisualViewport: unknown }).VisualViewport = VisualViewport;
  (globalThis as unknown as { Viewport: unknown }).Viewport = Viewport;

  // `[Replaceable]` getters: a write replaces the accessor with an own data
  // property. A non-configurable property makes the write throw TypeError.
  function defineWindowReplaceable(name: string, getter: () => unknown): void {
    defineReplaceable(globalThis, name, getter);
  }
  function defineSize(name: string): void {
    defineWindowReplaceable(name, function (): number {
      return viewportOf(globalThis).width;
    });
  }
  function defineHeight(name: string): void {
    defineWindowReplaceable(name, function (): number {
      return viewportOf(globalThis).height;
    });
  }
  defineSize('innerWidth');
  defineSize('outerWidth');
  defineHeight('innerHeight');
  defineHeight('outerHeight');
  defineWindowReplaceable('screenLeft', function (): number {
    return 0;
  });
  defineWindowReplaceable('screenTop', function (): number {
    return 0;
  });
  defineWindowReplaceable('screenX', function (): number {
    return 0;
  });
  defineWindowReplaceable('screenY', function (): number {
    return 0;
  });
  // The screen of the window: Zip draws in a headless viewport, so the screen
  // has the size of the viewport and a fixed color depth of 24 bits. `screen`
  // is an instance of the `Screen` interface object from cssom-view.idl.
  function Screen(): never {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(Screen.prototype, 'constructor', {
    value: Screen,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Screen.prototype, Symbol.toStringTag, {
    value: 'Screen',
    configurable: true,
  });
  Object.defineProperty(Screen, 'prototype', {
    value: Screen.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  var screenObject = Object.create(Screen.prototype) as Record<string, unknown>;
  screenObject['availLeft'] = 0;
  screenObject['availTop'] = 0;
  // A host with two or more screens is an extended desktop.
  Object.defineProperty(screenObject, 'isExtended', {
    get: function (): boolean {
      return screensFor(globalThis).length > 1;
    },
    enumerable: true,
    configurable: true,
  });
  var screenHandlers: Record<string, unknown> = {};
  Object.defineProperty(screenObject, 'onchange', {
    get: function (): unknown {
      return typeof screenHandlers['change'] === 'function' ? screenHandlers['change'] : null;
    },
    set: function (value: unknown): void {
      screenHandlers['change'] = typeof value === 'function' ? value : null;
    },
    enumerable: true,
    configurable: true,
  });
  var orientationObject: Record<string, unknown> = {
    addEventListener: function () {},
    removeEventListener: function () {},
    dispatchEvent: function () {
      return false;
    },
  };
  // The test driver may override the orientation through the harness
  // (`screenOrientation` in the window state); the default is the headless
  // landscape viewport.
  function orientationOverride(): { type?: unknown; angle?: unknown } | null {
    var state = windowState(globalThis);
    var value = state['screenOrientation'];
    if (value !== null && value !== undefined && typeof value === 'object') {
      return value as { type?: unknown; angle?: unknown };
    }
    return null;
  }
  Object.defineProperty(orientationObject, 'type', {
    enumerable: true,
    configurable: true,
    get: function () {
      var override = orientationOverride();
      return override !== null && typeof override.type === 'string'
        ? override.type
        : 'landscape-primary';
    },
  });
  Object.defineProperty(orientationObject, 'angle', {
    enumerable: true,
    configurable: true,
    get: function () {
      var override = orientationOverride();
      return override !== null && typeof override.angle === 'number' ? override.angle : 0;
    },
  });
  screenObject['orientation'] = orientationObject;
  function defineScreenConstant(name: string, value: () => number): void {
    var getter = function (this: unknown): number {
      if (this !== screenObject) {
        throw new TypeError('Illegal invocation');
      }
      return value();
    };
    Object.defineProperty(getter, 'name', { value: 'get ' + name, configurable: true });
    Object.defineProperty(getter, 'length', { value: 0, configurable: true });
    Object.defineProperty(Screen.prototype, name, {
      get: getter,
      enumerable: true,
      configurable: true,
    });
  }
  defineScreenConstant('width', function (): number {
    return viewportOf(globalThis).width;
  });
  defineScreenConstant('height', function (): number {
    return viewportOf(globalThis).height;
  });
  defineScreenConstant('availWidth', function (): number {
    return viewportOf(globalThis).width;
  });
  defineScreenConstant('availHeight', function (): number {
    return viewportOf(globalThis).height;
  });
  defineScreenConstant('colorDepth', function (): number {
    return 24;
  });
  defineScreenConstant('pixelDepth', function (): number {
    return 24;
  });
  Object.defineProperty(globalThis, 'Screen', {
    value: Screen,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  defineWindowReplaceable('screen', function (): unknown {
    return screenObject;
  });

  Object.defineProperty(globalThis, 'visualViewport', {
    get: function (): unknown {
      applyMetaViewport();
      var state = windowState(globalThis);
      var existing = state['visualViewport'];
      if (existing !== undefined && existing !== null && typeof existing === 'object') {
        return existing;
      }
      var created = createVisualViewport(globalThis);
      state['visualViewport'] = created;
      return created;
    },
    set: function (value: unknown): void {
      Object.defineProperty(globalThis, 'visualViewport', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(globalThis, 'viewport', {
    get: function (): unknown {
      var state = windowState(globalThis);
      var existing = state['viewportObject'];
      if (existing !== undefined && existing !== null && typeof existing === 'object') {
        return existing;
      }
      var created = createViewport(globalThis);
      state['viewportObject'] = created;
      return created;
    },
    set: function (value: unknown): void {
      Object.defineProperty(globalThis, 'viewport', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  });
}

install();
