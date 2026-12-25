// Shared window-management state and rules.
//
// One record per window lives on its window state: the screens the host
// reports, the window bounds, its current screen and the always-on-top flag.
// The page surface in `window_management.ts` reads this record; the frame
// builder stores the record of a popup from its features, the opener's
// permission and the opener's permissions policy. The fullscreen module moves
// the record between screens and restores it on exit.

import { host as zipHost } from 'zip:host';
import { windowState } from './window-state';
import { setViewportSize, viewportOf } from './viewport';

interface WindowHostFns {
  __zipHostScreens?: () => unknown;
  __zipHostWindowGeometry?: () => unknown;
  __zipSetHostWindowGeometry?: (
    screenId: number,
    left: number,
    top: number,
    outerWidth: number,
    outerHeight: number,
    innerWidth: number,
    innerHeight: number,
    alwaysOnTop: number,
  ) => void;
}

var windowHost = zipHost as unknown as WindowHostFns;

export type ScreenRecord = {
  id: number;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  isPrimary: boolean;
  isInternal: boolean;
  devicePixelRatio: number;
};

export type WindowRestore = {
  screenId: number;
  left: number;
  top: number;
  outerWidth: number;
  outerHeight: number;
  innerWidth: number;
  innerHeight: number;
};

export type WindowRecord = {
  screenId: number;
  left: number;
  top: number;
  outerWidth: number;
  outerHeight: number;
  innerWidth: number;
  innerHeight: number;
  alwaysOnTop: boolean;
  popup: boolean;
  fullscreen: boolean;
  restore: WindowRestore | null;
};

// A cross-bundle identifier of one `ScreenDetailed` object. The screen list is
// built in the window-management bundle; fullscreen reads the id in the
// document bundle, so the id is a well-known symbol and not a module local.
var SCREEN_ID = Symbol.for('zip.window-management.screen.id');

export function screenIdOf(value: unknown): number | null {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return null;
  var raw = (value as Record<PropertyKey, unknown>)[SCREEN_ID];
  return typeof raw === 'number' && isFinite(raw) ? raw : null;
}

export function setScreenId(value: object, id: number): void {
  Object.defineProperty(value, SCREEN_ID, {
    value: id,
    writable: false,
    enumerable: false,
    configurable: true,
  });
}

function isScreenList(value: unknown): value is ScreenRecord[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  var first = value[0] as { id?: unknown } | undefined;
  return first !== undefined && first !== null && typeof first.id === 'number';
}

// The screens of the host, shared by the page, its frames and its popups.
export function screensFor(windowObject: unknown): ScreenRecord[] {
  var state = windowState(windowObject);
  var own = state['windowScreens'];
  if (isScreenList(own)) return own;
  try {
    var top = (windowObject as { top?: unknown }).top;
    if (top !== null && top !== undefined && top !== windowObject) {
      var topScreens = windowState(top)['windowScreens'];
      if (isScreenList(topScreens)) return topScreens;
    }
  } catch (error) {}
  try {
    var opener = (windowObject as { opener?: unknown }).opener;
    if (opener !== null && opener !== undefined && opener !== windowObject) {
      var openerScreens = windowState(opener)['windowScreens'];
      if (isScreenList(openerScreens)) return openerScreens;
    }
  } catch (error) {}
  if (typeof windowHost.__zipHostScreens === 'function') {
    try {
      var hostText = String(windowHost.__zipHostScreens() ?? '');
      if (hostText !== '') {
        var parsedScreens = JSON.parse(hostText) as unknown;
        if (isScreenList(parsedScreens)) {
          state['windowScreens'] = parsedScreens;
          return parsedScreens;
        }
      }
    } catch (error) {}
  }
  var viewport = viewportOf(windowObject);
  var fallback: ScreenRecord = {
    id: 1,
    label: '',
    left: 0,
    top: 0,
    width: viewport.width,
    height: viewport.height,
    availLeft: 0,
    availTop: 0,
    availWidth: viewport.width,
    availHeight: viewport.height,
    isPrimary: true,
    isInternal: true,
    devicePixelRatio: 1,
  };
  var list: ScreenRecord[] = [fallback];
  state['windowScreens'] = list;
  return list;
}

export function windowRecordOf(windowObject: unknown): WindowRecord {
  var state = windowState(windowObject);
  var existing = state['windowRecord'];
  if (existing !== null && existing !== undefined && typeof existing === 'object') {
    return existing as WindowRecord;
  }
  var screens = screensFor(windowObject);
  var screen = screens[0]!;
  var viewport = viewportOf(windowObject);
  var record: WindowRecord = {
    screenId: screen.id,
    left: screen.left,
    top: screen.top,
    outerWidth: viewport.width,
    outerHeight: viewport.height,
    innerWidth: viewport.width,
    innerHeight: viewport.height,
    alwaysOnTop: false,
    popup: false,
    fullscreen: false,
    restore: null,
  };
  if (typeof windowHost.__zipHostWindowGeometry === 'function') {
    try {
      var geometryText = String(windowHost.__zipHostWindowGeometry() ?? '');
      if (geometryText !== '') {
        var hostRecord = JSON.parse(geometryText) as Partial<WindowRecord>;
        if (typeof hostRecord.screenId === 'number' && isFinite(hostRecord.screenId)) {
          record.screenId = hostRecord.screenId;
          record.left = typeof hostRecord.left === 'number' ? hostRecord.left : screen.left;
          record.top = typeof hostRecord.top === 'number' ? hostRecord.top : screen.top;
          record.outerWidth =
            typeof hostRecord.outerWidth === 'number' ? hostRecord.outerWidth : viewport.width;
          record.outerHeight =
            typeof hostRecord.outerHeight === 'number' ? hostRecord.outerHeight : viewport.height;
          record.innerWidth =
            typeof hostRecord.innerWidth === 'number' ? hostRecord.innerWidth : viewport.width;
          record.innerHeight =
            typeof hostRecord.innerHeight === 'number' ? hostRecord.innerHeight : viewport.height;
          record.alwaysOnTop = hostRecord.alwaysOnTop === true;
          state['windowFromHost'] = true;
        }
      }
    } catch (error) {}
  }
  state['windowRecord'] = record;
  return record;
}

// Reports the window bounds to the host after a move, resize or fullscreen
// change. A window whose record did not come from the host is not reported.
export function syncWindowGeometry(windowObject: unknown): void {
  var state = windowState(windowObject);
  if (state['windowFromHost'] !== true) return;
  if (typeof windowHost.__zipSetHostWindowGeometry !== 'function') return;
  var record = windowRecordOf(windowObject);
  windowHost.__zipSetHostWindowGeometry(
    record.screenId,
    record.left,
    record.top,
    record.outerWidth,
    record.outerHeight,
    record.innerWidth,
    record.innerHeight,
    record.alwaysOnTop ? 1 : 0,
  );
}

// The permission state of the top-level document of a window. A frame checks
// the permission of the page that holds it, not the `about:blank` address of
// the frame.
export function windowManagementPermission(windowObject: unknown): string {
  var target = windowObject;
  try {
    var top = (windowObject as { top?: unknown }).top;
    if (top !== null && top !== undefined && typeof top === 'object') target = top;
  } catch (error) {}
  var state = windowState(target);
  if (typeof state['permissionGet'] === 'function') {
    try {
      return String((state['permissionGet'] as (name: string) => unknown)('window-management'));
    } catch (error) {}
  }
  var own = windowState(windowObject);
  if (typeof own['permissionGet'] === 'function') {
    try {
      return String((own['permissionGet'] as (name: string) => unknown)('window-management'));
    } catch (error) {}
  }
  return 'prompt';
}

// The HTML window-features string as a lowercase name map. A feature written
// with no value maps to `true`; a value keeps its lowercase text.
export function parseWindowFeatures(text: unknown): Record<string, string | boolean> {
  var out: Record<string, string | boolean> = Object.create(null) as Record<
    string,
    string | boolean
  >;
  var raw = text === undefined || text === null ? '' : String(text);
  var parts = raw.split(',');
  for (var index = 0; index < parts.length; index += 1) {
    var part = parts[index]!.trim();
    if (part === '') continue;
    var equals = part.indexOf('=');
    var name = (equals < 0 ? part : part.slice(0, equals)).trim().toLowerCase();
    if (name === '') continue;
    if (equals < 0) {
      out[name] = true;
      continue;
    }
    out[name] = part
      .slice(equals + 1)
      .trim()
      .toLowerCase();
  }
  return out;
}

function featureTrue(value: string | boolean | undefined): boolean {
  if (value === undefined) return false;
  if (value === true) return true;
  var text = String(value).toLowerCase();
  if (text === '' || text === 'yes' || text === 'true') return true;
  if (text === 'no' || text === 'false' || text === '0') return false;
  var number = Number(text);
  if (isFinite(number)) return number !== 0;
  return true;
}

function featureNumber(parsed: Record<string, string | boolean>, name: string): number | null {
  if (!(name in parsed)) return null;
  var value = parsed[name];
  if (typeof value === 'boolean') return null;
  var number = Number(value);
  return isFinite(number) ? number : null;
}

// The permissions-policy allow attribute of one frame element for `feature`.
// Returns `null` when the attribute names no directive for the feature.
function allowAttributeVerdict(frame: unknown, feature: string): boolean | null {
  var allow = '';
  try {
    var element = frame as { getAttribute?: (name: string) => unknown };
    if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
      return null;
    }
    allow = String(element.getAttribute('allow') ?? '');
  } catch (error) {
    return null;
  }
  if (allow.trim() === '') return null;
  var directives = allow.split(';');
  for (var index = 0; index < directives.length; index += 1) {
    var trimmed = directives[index]!.trim();
    if (trimmed === '') continue;
    var space = trimmed.search(/\s/);
    var name = (space < 0 ? trimmed : trimmed.slice(0, space)).toLowerCase();
    if (name !== feature.toLowerCase()) continue;
    var list =
      space < 0
        ? ''
        : trimmed
            .slice(space + 1)
            .trim()
            .toLowerCase();
    if (list === '') return true;
    var tokens = list.split(/\s+/);
    if (tokens.indexOf("'none'") >= 0) return false;
    return true;
  }
  return null;
}

export function permissionsPolicyAllows(openerWindow: unknown, feature: string): boolean {
  var current = openerWindow;
  var guard = 0;
  while (current !== null && current !== undefined && guard < 16) {
    guard += 1;
    var frame: unknown = null;
    try {
      frame = (current as { frameElement?: unknown }).frameElement;
    } catch (error) {}
    var verdict = allowAttributeVerdict(frame, feature);
    if (verdict !== null) return verdict;
    var parent: unknown = null;
    try {
      parent = (current as { parent?: unknown }).parent;
    } catch (error) {}
    if (parent === null || parent === undefined || parent === current) break;
    current = parent;
  }
  return true;
}

// The window record of a popup that the opener asked for with `window.open`.
export function popupWindowRecord(openerWindow: unknown, featuresText: unknown): WindowRecord {
  var parsed = parseWindowFeatures(featuresText);
  var popup = true;
  if ('popup' in parsed) popup = featureTrue(parsed['popup']);
  var requestedOnTop = 'alwaysontop' in parsed ? featureTrue(parsed['alwaysontop']) : false;
  var screens = screensFor(openerWindow);
  var openerRecord = windowRecordOf(openerWindow);
  var granted = windowManagementPermission(openerWindow) === 'granted';
  var policy = permissionsPolicyAllows(openerWindow, 'window-management');
  var alwaysOnTop = requestedOnTop && popup && granted && policy;
  var screen = screens[0]!;
  for (var index = 0; index < screens.length; index += 1) {
    if (screens[index]!.id === openerRecord.screenId) screen = screens[index]!;
  }
  var openerViewport = viewportOf(openerWindow);
  var width = featureNumber(parsed, 'width');
  if (width === null || width <= 0) width = openerViewport.width;
  var height = featureNumber(parsed, 'height');
  if (height === null || height <= 0) height = openerViewport.height;
  var left = featureNumber(parsed, 'left');
  if (left === null) left = screen.left + Math.floor((screen.width - width) / 2);
  var top = featureNumber(parsed, 'top');
  if (top === null) top = screen.top + Math.floor((screen.height - height) / 2);
  var centerX = left + width / 2;
  var centerY = top + height / 2;
  var chosen = screen;
  for (var scan = 0; scan < screens.length; scan += 1) {
    var candidate = screens[scan]!;
    if (
      centerX >= candidate.left &&
      centerX < candidate.left + candidate.width &&
      centerY >= candidate.top &&
      centerY < candidate.top + candidate.height
    ) {
      chosen = candidate;
      break;
    }
  }
  return {
    screenId: chosen.id,
    left: left,
    top: top,
    outerWidth: width,
    outerHeight: height,
    innerWidth: width,
    innerHeight: height,
    alwaysOnTop: alwaysOnTop,
    popup: popup,
    fullscreen: false,
    restore: null,
  };
}

// Moves a window to `screenId` and remembers where to return on exit.
export function enterFullscreen(windowObject: unknown, screenId: number): boolean {
  var screens = screensFor(windowObject);
  var target: ScreenRecord | null = null;
  for (var index = 0; index < screens.length; index += 1) {
    if (screens[index]!.id === screenId) target = screens[index]!;
  }
  if (target === null) return false;
  var record = windowRecordOf(windowObject);
  if (!record.fullscreen) {
    record.restore = {
      screenId: record.screenId,
      left: record.left,
      top: record.top,
      outerWidth: record.outerWidth,
      outerHeight: record.outerHeight,
      innerWidth: record.innerWidth,
      innerHeight: record.innerHeight,
    };
  }
  record.fullscreen = true;
  record.screenId = target.id;
  record.left = target.left;
  record.top = target.top;
  record.outerWidth = target.width;
  record.outerHeight = target.height;
  record.innerWidth = target.width;
  record.innerHeight = target.height;
  setViewportSize(windowObject, target.width, target.height);
  syncWindowGeometry(windowObject);
  return true;
}

// Returns a fullscreen window to the screen and bounds it had on entry.
export function exitFullscreen(windowObject: unknown): void {
  var record = windowRecordOf(windowObject);
  if (!record.fullscreen) return;
  var restore = record.restore;
  record.fullscreen = false;
  if (restore !== null) {
    record.screenId = restore.screenId;
    record.left = restore.left;
    record.top = restore.top;
    record.outerWidth = restore.outerWidth;
    record.outerHeight = restore.outerHeight;
    record.innerWidth = restore.innerWidth;
    record.innerHeight = restore.innerHeight;
    setViewportSize(windowObject, restore.innerWidth, restore.innerHeight);
  }
  record.restore = null;
  syncWindowGeometry(windowObject);
}
