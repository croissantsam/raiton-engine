// The Window Management API surface: `Screen.isExtended`, `getScreenDetails`
// with `ScreenDetails` and `ScreenDetailed`, `alwaysOnTopPopup`, window bounds
// getters and movement methods, and the additional windowing controls. The
// host state lives in the window state record of `shared/window-management`;
// a window with no host screens reports one virtual screen.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';
import { dispatchViewportResize, setViewportSize, viewportOf } from './shared/viewport';
import {
  enterFullscreen,
  exitFullscreen,
  screenIdOf,
  screensFor,
  setScreenId,
  syncWindowGeometry,
  windowManagementPermission,
  windowRecordOf,
} from './shared/window-management';
import type { ScreenRecord } from './shared/window-management';

(function () {
  'use strict';

  if (
    (zipHost as unknown as { __zipWindowManagementInstalled?: boolean })
      .__zipWindowManagementInstalled === true
  ) {
    return;
  }
  (
    zipHost as unknown as { __zipWindowManagementInstalled: boolean }
  ).__zipWindowManagementInstalled = true;

  var SCREEN_OF = new WeakMap<object, ScreenRecord>();
  var DETAIL_INFO = new WeakMap<
    object,
    { windowObject: unknown; list: object[]; byId: Record<string, object> }
  >();
  var HANDLERS = new WeakMap<object, Record<string, unknown>>();
  var EMPTY_SCREENS: object[] = Object.freeze([]) as unknown as object[];

  function accessor(proto: object, name: string, read: (this: object) => unknown): void {
    Object.defineProperty(proto, name, {
      get: function (this: object): unknown {
        return read.call(this);
      },
      enumerable: true,
      configurable: true,
    });
  }

  // ---- ScreenDetailed -----------------------------------------------------

  function ScreenDetailed(this: unknown): void {
    throw new TypeError('Illegal constructor');
  }
  var ScreenCtor = (globalThis as unknown as { Screen?: { prototype?: object } }).Screen;
  var ScreenProto =
    ScreenCtor !== undefined && ScreenCtor !== null && typeof ScreenCtor.prototype === 'object'
      ? ScreenCtor.prototype
      : Object.prototype;
  Object.setPrototypeOf(ScreenDetailed.prototype, ScreenProto);
  Object.defineProperty(ScreenDetailed.prototype, 'constructor', {
    value: ScreenDetailed,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(ScreenDetailed.prototype, Symbol.toStringTag, {
    value: 'ScreenDetailed',
    configurable: true,
  });

  function screenOf(instance: object): ScreenRecord {
    var screen = SCREEN_OF.get(instance);
    if (screen === undefined) throw new TypeError('Illegal invocation');
    return screen;
  }
  accessor(ScreenDetailed.prototype, 'left', function (this) {
    return screenOf(this).left;
  });
  accessor(ScreenDetailed.prototype, 'top', function (this) {
    return screenOf(this).top;
  });
  accessor(ScreenDetailed.prototype, 'width', function (this) {
    return screenOf(this).width;
  });
  accessor(ScreenDetailed.prototype, 'height', function (this) {
    return screenOf(this).height;
  });
  accessor(ScreenDetailed.prototype, 'availLeft', function (this) {
    return screenOf(this).availLeft;
  });
  accessor(ScreenDetailed.prototype, 'availTop', function (this) {
    return screenOf(this).availTop;
  });
  accessor(ScreenDetailed.prototype, 'availWidth', function (this) {
    return screenOf(this).availWidth;
  });
  accessor(ScreenDetailed.prototype, 'availHeight', function (this) {
    return screenOf(this).availHeight;
  });
  accessor(ScreenDetailed.prototype, 'isPrimary', function (this) {
    return screenOf(this).isPrimary;
  });
  accessor(ScreenDetailed.prototype, 'isInternal', function (this) {
    return screenOf(this).isInternal;
  });
  accessor(ScreenDetailed.prototype, 'devicePixelRatio', function (this) {
    return screenOf(this).devicePixelRatio;
  });
  accessor(ScreenDetailed.prototype, 'label', function (this) {
    return screenOf(this).label;
  });

  function makeDetailed(screen: ScreenRecord): object {
    var detailed = Object.create(ScreenDetailed.prototype) as object;
    SCREEN_OF.set(detailed, screen);
    setScreenId(detailed, screen.id);
    return detailed;
  }

  // ---- ScreenDetails ------------------------------------------------------

  function ScreenDetails(this: unknown): void {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(ScreenDetails.prototype, globalThis.EventTarget.prototype);
  Object.defineProperty(ScreenDetails.prototype, 'constructor', {
    value: ScreenDetails,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(ScreenDetails.prototype, Symbol.toStringTag, {
    value: 'ScreenDetails',
    configurable: true,
  });

  function detailsInfo(instance: object): {
    windowObject: unknown;
    list: object[];
    byId: Record<string, object>;
  } {
    var info = DETAIL_INFO.get(instance);
    if (info === undefined) throw new TypeError('Illegal invocation');
    return info;
  }
  accessor(ScreenDetails.prototype, 'screens', function (this) {
    var info = detailsInfo(this);
    if (windowState(info.windowObject)['frameActive'] === false) return EMPTY_SCREENS;
    return info.list;
  });
  accessor(ScreenDetails.prototype, 'currentScreen', function (this) {
    var info = detailsInfo(this);
    if (windowState(info.windowObject)['frameActive'] === false) return null;
    var record = windowRecordOf(info.windowObject);
    var found = info.byId[String(record.screenId)];
    return found === undefined ? null : found;
  });

  function installHandlerAttribute(proto: object, type: string): void {
    Object.defineProperty(proto, 'on' + type, {
      get: function (this: object): unknown {
        var handlers = HANDLERS.get(this);
        var value = handlers === undefined ? undefined : handlers[type];
        return typeof value === 'function' ? value : null;
      },
      set: function (this: object, value: unknown): void {
        var handlers = HANDLERS.get(this);
        if (handlers === undefined) {
          handlers = {};
          HANDLERS.set(this, handlers);
        }
        handlers[type] = typeof value === 'function' ? value : null;
      },
      enumerable: true,
      configurable: true,
    });
  }
  installHandlerAttribute(ScreenDetails.prototype, 'screenschange');
  installHandlerAttribute(ScreenDetails.prototype, 'currentscreenchange');

  function makeScreenDetails(windowObject: unknown): object {
    var screens = screensFor(windowObject);
    var details = Object.create(ScreenDetails.prototype) as object;
    var list: object[] = [];
    var byId: Record<string, object> = {};
    for (var index = 0; index < screens.length; index += 1) {
      var screen = screens[index]!;
      var detailed = makeDetailed(screen);
      list.push(detailed);
      byId[String(screen.id)] = detailed;
    }
    Object.freeze(list);
    DETAIL_INFO.set(details, { windowObject: windowObject, list: list, byId: byId });
    return details;
  }

  // ---- window.getScreenDetails() -----------------------------------------

  function getScreenDetails(this: unknown): Promise<object> {
    return new Promise<object>(function (resolve, reject) {
      var state = windowState(globalThis);
      if (state['frameActive'] === false) {
        reject(new globalThis.DOMException('The frame is detached', 'InvalidStateError'));
        return;
      }
      if (windowManagementPermission(globalThis) !== 'granted') {
        reject(
          new globalThis.DOMException(
            'The window-management permission is not granted',
            'NotAllowedError',
          ),
        );
        return;
      }
      resolve(makeScreenDetails(globalThis));
    });
  }

  // ---- window bounds, movement and always-on-top --------------------------

  function defineWindowGetter(name: string, read: () => unknown): void {
    Object.defineProperty(globalThis, name, {
      get: function (): unknown {
        return read();
      },
      set: function (value: unknown): void {
        // `[Replaceable]` and legacy setters: a write replaces the accessor.
        Object.defineProperty(globalThis, name, {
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

  function defineWindowMethod(name: string, method: (...args: unknown[]) => unknown): void {
    Object.defineProperty(globalThis, name, {
      value: method,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  defineWindowGetter('screenX', function () {
    return windowRecordOf(globalThis).left;
  });
  defineWindowGetter('screenLeft', function () {
    return windowRecordOf(globalThis).left;
  });
  defineWindowGetter('screenY', function () {
    return windowRecordOf(globalThis).top;
  });
  defineWindowGetter('screenTop', function () {
    return windowRecordOf(globalThis).top;
  });
  function outerCoordinate(name: string): number {
    var record = windowState(globalThis)['windowRecord'] as
      | { popup?: unknown; fullscreen?: unknown; outerWidth?: unknown; outerHeight?: unknown }
      | undefined;
    var width = name === 'outerWidth';
    if (
      record !== undefined &&
      record !== null &&
      (record.popup === true || record.fullscreen === true) &&
      typeof (width ? record.outerWidth : record.outerHeight) === 'number'
    ) {
      return Number(width ? record.outerWidth : record.outerHeight);
    }
    var viewport = viewportOf(globalThis);
    return width ? viewport.width : viewport.height;
  }
  defineWindowGetter('outerWidth', function () {
    return outerCoordinate('outerWidth');
  });
  defineWindowGetter('outerHeight', function () {
    return outerCoordinate('outerHeight');
  });

  // A popup frame keeps its inner size in its window record, like a browser
  // window; another window follows its layout viewport.
  function innerCoordinate(name: 'innerWidth' | 'innerHeight'): number {
    var record = windowState(globalThis)['windowRecord'] as { popup?: unknown } | undefined;
    if (record !== undefined && record !== null && record.popup === true) {
      return windowRecordOf(globalThis)[name];
    }
    var viewport = viewportOf(globalThis);
    return name === 'innerWidth' ? viewport.width : viewport.height;
  }
  defineWindowGetter('innerWidth', function () {
    return innerCoordinate('innerWidth');
  });
  defineWindowGetter('innerHeight', function () {
    return innerCoordinate('innerHeight');
  });

  Object.defineProperty(globalThis, 'alwaysOnTopPopup', {
    get: function (): boolean {
      return windowRecordOf(globalThis).alwaysOnTop === true;
    },
    enumerable: true,
    configurable: true,
  });

  function finiteNumber(value: unknown): number | null {
    var number = Number(value);
    return isFinite(number) ? number : null;
  }

  function applyResize(width: number, height: number): void {
    var record = windowRecordOf(globalThis);
    if (width > 0) {
      record.outerWidth = width;
      record.innerWidth = width;
    }
    if (height > 0) {
      record.outerHeight = height;
      record.innerHeight = height;
    }
    setViewportSize(globalThis, record.innerWidth, record.innerHeight);
    dispatchViewportResize(globalThis);
    syncWindowGeometry(globalThis);
  }

  defineWindowMethod('moveTo', function (x: unknown, y: unknown): void {
    var record = windowRecordOf(globalThis);
    if (record.alwaysOnTop) return;
    var nextX = finiteNumber(x);
    var nextY = finiteNumber(y);
    if (nextX !== null) record.left = nextX;
    if (nextY !== null) record.top = nextY;
    syncWindowGeometry(globalThis);
  });
  defineWindowMethod('moveBy', function (dx: unknown, dy: unknown): void {
    var record = windowRecordOf(globalThis);
    if (record.alwaysOnTop) return;
    var deltaX = finiteNumber(dx);
    var deltaY = finiteNumber(dy);
    if (deltaX !== null) record.left += deltaX;
    if (deltaY !== null) record.top += deltaY;
    syncWindowGeometry(globalThis);
  });
  function requireResizeActivation(alwaysOnTop: boolean): void {
    if (!alwaysOnTop) return;
    var state = windowState(globalThis);
    if (state['userActivationActive'] !== true) {
      throw new globalThis.DOMException('The resize requires a user gesture', 'NotAllowedError');
    }
    state['userActivationActive'] = false;
  }
  defineWindowMethod('resizeTo', function (width: unknown, height: unknown): void {
    var record = windowRecordOf(globalThis);
    requireResizeActivation(record.alwaysOnTop);
    var nextWidth = finiteNumber(width);
    var nextHeight = finiteNumber(height);
    if (nextWidth === null) nextWidth = record.outerWidth;
    if (nextHeight === null) nextHeight = record.outerHeight;
    applyResize(nextWidth, nextHeight);
  });
  defineWindowMethod('resizeBy', function (dx: unknown, dy: unknown): void {
    var record = windowRecordOf(globalThis);
    requireResizeActivation(record.alwaysOnTop);
    var deltaX = finiteNumber(dx);
    var deltaY = finiteNumber(dy);
    applyResize(
      record.outerWidth + (deltaX === null ? 0 : deltaX),
      record.outerHeight + (deltaY === null ? 0 : deltaY),
    );
  });

  // ---- additional windowing controls -------------------------------------

  // A page outside an installed web-app scope cannot control its window.
  function notInAppScope(): Promise<void> {
    return Promise.reject(
      new globalThis.DOMException(
        'The page is not in an installed web app scope',
        'InvalidStateError',
      ),
    );
  }
  defineWindowMethod('maximize', function (): Promise<void> {
    return notInAppScope();
  });
  defineWindowMethod('minimize', function (): Promise<void> {
    return notInAppScope();
  });
  defineWindowMethod('restore', function (): Promise<void> {
    return notInAppScope();
  });
  defineWindowMethod('setResizable', function (_resizable: unknown): Promise<void> {
    return notInAppScope();
  });

  // ---- install globals ----------------------------------------------------

  defineWindowMethod('getScreenDetails', getScreenDetails);
  Object.defineProperty(globalThis, 'ScreenDetails', {
    value: ScreenDetails,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'ScreenDetailed', {
    value: ScreenDetailed,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  // Exported helpers for other bundles of this realm.
  (zipHost as unknown as Record<string, unknown>)['__zipWindowManagement'] = {
    enterFullscreen: enterFullscreen,
    exitFullscreen: exitFullscreen,
    screenIdOf: screenIdOf,
  };
})();
