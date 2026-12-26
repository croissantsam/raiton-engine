import { windowState } from '../../../../shared/window-state';
import { SHEETS, STYLE_SHEETS } from './state';
import { parseRules } from './counter-rules';
import { makeRule } from './cssom';

export function CSSImportRule() {
  throw new TypeError('Illegal constructor');
}

export function StyleSheet() {
  throw new TypeError('Illegal constructor');
}

export function CSSStyleSheet(this: unknown, options?: unknown) {
  if (!(this instanceof CSSStyleSheet)) {
    throw new TypeError('Illegal constructor');
  }
  var raw =
    options !== null && typeof options === 'object' ? (options as Record<string, unknown>) : {};
  var mediaValue = raw['media'] === undefined ? '' : String(raw['media']);
  var baseURL = raw['baseURL'] === undefined ? null : String(raw['baseURL']);
  SHEETS.set(this, {
    rules: [],
    disabled: Boolean(raw['disabled']),
    ownerNode: null,
    href: null,
    title: null,
    mediaValue: mediaValue,
    parentStyleSheet: null,
    ownerRule: null,
    baseURL: baseURL,
    constructed: true,
  });
  return this;
}

export type StyleSheetDocument = Document;

export function makeSheet(text: unknown): CSSStyleSheet {
  var sheet = Object.create(CSSStyleSheet.prototype);
  SHEETS.set(sheet, {
    rules: [],
    disabled: false,
    ownerNode: null,
    href: null,
    title: null,
    mediaValue: 'all',
    parentStyleSheet: null,
    ownerRule: null,
  });
  var state = SHEETS.get(sheet);
  var rules = state.rules as object[];
  var rawRules = parseRules(text);
  for (var index = 0; index < rawRules.length; index++) {
    rules.push(makeRule(rawRules[index]!, null, sheet));
  }
  return sheet;
}

export function styleElementBlockedByCSP(element: Element | null | undefined): boolean {
  return (
    element !== null &&
    element !== undefined &&
    (element as unknown as { __zipCSPBlockedStyle?: boolean }).__zipCSPBlockedStyle === true
  );
}

export function styleElementTypeIsCss(element: Element): boolean {
  if (styleElementBlockedByCSP(element)) return false;
  var raw = typeof element.getAttribute === 'function' ? element.getAttribute('type') : null;
  if (raw === null || raw === undefined || String(raw) === '') return true;
  return String(raw).toLowerCase() === 'text/css';
}

export function styleElementDisabled(element: Element): boolean {
  var sheet = styleSheetFor(element);
  if (sheet === null) return false;
  var state = SHEETS.get(sheet);
  return state !== undefined && state.disabled === true;
}

function segmentCounts(): { horizontal: number; vertical: number } {
  var state = windowState(globalThis);
  var features = Array.isArray(state['displayFeatures'])
    ? (state['displayFeatures'] as Array<{ orientation?: unknown }>)
    : [];
  var horizontal = 1;
  var vertical = 1;
  for (var index = 0; index < features.length; index++) {
    var feature = features[index];
    if (feature === null || typeof feature !== 'object') continue;
    if (feature.orientation === 'vertical') horizontal++;
    else if (feature.orientation === 'horizontal') vertical++;
  }
  return { horizontal: horizontal, vertical: vertical };
}

function devicePosture(): string {
  var state = windowState(globalThis);
  try {
    var top = (globalThis as unknown as { top?: unknown }).top;
    if (top !== null && top !== undefined && top !== globalThis) {
      state = windowState(top);
    }
  } catch (error) {}
  return state['devicePostureType'] === 'folded' ? 'folded' : 'continuous';
}

function singleMediaQueryMatches(query: string): boolean {
  var text = query.trim().toLowerCase();
  if (text === '' || text === 'all' || text === 'screen' || text === 'only screen') return true;
  var negate = false;
  if (text.slice(0, 4) === 'not ') {
    negate = true;
    text = text.slice(4).trim();
  }
  if (text.slice(0, 5) === 'only ') text = text.slice(5).trim();
  if (text === '' || text === 'all' || text === 'screen') return !negate;
  var parts = text.split(/\s+and\s+/);
  var matches = true;
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!.trim();
    var feature = /^\(\s*(horizontal|vertical)-viewport-segments\s*:\s*(\d+)\s*\)$/.exec(part);
    if (feature !== null) {
      var counts = segmentCounts();
      var actual = feature[1] === 'horizontal' ? counts.horizontal : counts.vertical;
      if (actual !== Number(feature[2])) matches = false;
    } else {
      var posture = /^\(\s*device-posture\s*:\s*(continuous|folded)\s*\)$/.exec(part);
      if (posture !== null) {
        if (devicePosture() !== posture[1]) matches = false;
      } else if (part === 'screen' || part === 'all') {
        continue;
      } else if (!sizeFeatureMatches(part)) {
        matches = false;
      }
    }
  }
  return negate ? !matches : matches;
}

function viewportSize(): { width: number; height: number } {
  var window_ = globalThis as unknown as { innerWidth?: number; innerHeight?: number };
  return {
    width: typeof window_.innerWidth === 'number' ? window_.innerWidth : 1024,
    height: typeof window_.innerHeight === 'number' ? window_.innerHeight : 768,
  };
}

function viewportLengthBound(
  amount: number,
  unit: string,
  viewport: { width: number; height: number },
): number {
  var lower = unit.toLowerCase();
  if (lower === '' || lower === 'px') return amount;
  if (lower === 'cqw' || lower === 'cqi') return (amount * viewport.width) / 100;
  if (lower === 'cqh' || lower === 'cqb') return (amount * viewport.height) / 100;
  if (lower === 'cqmin') return (amount * Math.min(viewport.width, viewport.height)) / 100;
  if (lower === 'cqmax') return (amount * Math.max(viewport.width, viewport.height)) / 100;
  return NaN;
}

function sizeFeatureMatches(part: string): boolean {
  var viewport = viewportSize();
  var booleanFeature = /^\(\s*(width|height)\s*\)$/i.exec(part);
  if (booleanFeature !== null) {
    var size = booleanFeature[1]!.toLowerCase() === 'width' ? viewport.width : viewport.height;
    return size > 0;
  }
  var range = /^\(\s*(width|height)\s*(<=|>=|<|>)\s*([+-]?[0-9.]+)([a-z]*)\s*\)$/i.exec(part);
  if (range !== null) {
    var actual = range[1]!.toLowerCase() === 'width' ? viewport.width : viewport.height;
    var wanted = viewportLengthBound(Number(range[3]), range[4]!, viewport);
    if (isNaN(wanted)) return false;
    var operator = range[2]!;
    if (operator === '<') return actual < wanted;
    if (operator === '<=') return actual <= wanted;
    if (operator === '>') return actual > wanted;
    return actual >= wanted;
  }
  var colon = /^\(\s*(min-|max-)?(width|height)\s*:\s*([+-]?[0-9.]+)([a-z]*)\s*\)$/i.exec(part);
  if (colon !== null) {
    var value = colon[2]!.toLowerCase() === 'width' ? viewport.width : viewport.height;
    var bound = viewportLengthBound(Number(colon[3]), colon[4]!, viewport);
    if (isNaN(bound)) return false;
    if (colon[1] === 'min-') return value >= bound;
    if (colon[1] === 'max-') return value <= bound;
    return value === bound;
  }
  var orientation = /^\(\s*orientation\s*:\s*(portrait|landscape)\s*\)$/i.exec(part);
  if (orientation !== null) {
    var landscape = viewport.width > viewport.height;
    return orientation[1]!.toLowerCase() === 'landscape' ? landscape : !landscape;
  }
  return false;
}

export function mediaQueryMatches(query: string): boolean {
  var text = String(query).trim();
  var queries = text.split(',');
  for (var index = 0; index < queries.length; index++) {
    if (singleMediaQueryMatches(queries[index]!)) return true;
  }
  return false;
}

export function styleMediaMatches(element: Element): boolean {
  var raw = typeof element.getAttribute === 'function' ? element.getAttribute('media') : null;
  if (raw === null || raw === undefined || String(raw).trim() === '') return true;
  var queries = String(raw).split(',');
  for (var index = 0; index < queries.length; index++) {
    if (mediaQueryMatches(queries[index]!)) return true;
  }
  return false;
}

export function styleSheetFor(element: Element): CSSStyleSheet | null {
  if (element.isConnected !== true) {
    return null;
  }
  if ((element as unknown as { __zipStylePending?: boolean }).__zipStylePending === true) {
    return null;
  }
  if (!styleElementTypeIsCss(element)) return null;
  var text = typeof element.textContent === 'string' ? element.textContent : '';
  var media = typeof element.getAttribute === 'function' ? element.getAttribute('media') || '' : '';
  var textNode = element.firstChild;
  var cached = STYLE_SHEETS.get(element);
  if (
    cached !== undefined &&
    cached.text === text &&
    cached.media === media &&
    cached.textNode === textNode
  ) {
    return cached.sheet;
  }
  var sheet = makeSheet(text);
  SHEETS.get(sheet).ownerNode = element;
  SHEETS.get(sheet).title = element.getAttribute('title') || '';
  SHEETS.get(sheet).mediaValue = media === '' ? 'all' : media;
  STYLE_SHEETS.set(element, { text: text, media: media, textNode: textNode, sheet: sheet });
  return sheet;
}

export function relTokens(element: Element): string[] {
  var raw = typeof element.getAttribute === 'function' ? element.getAttribute('rel') : null;
  if (raw === null || raw === undefined) return [];
  return String(raw)
    .toLowerCase()
    .split(/[\t\n\f\r ]+/)
    .filter(function (token) {
      return token !== '';
    });
}

export function isStylesheetLink(element: Element): boolean {
  return relTokens(element).indexOf('stylesheet') !== -1;
}

export function isAlternateLink(element: Element): boolean {
  return relTokens(element).indexOf('alternate') !== -1;
}

export var DEFAULT_STYLE_TITLES = new WeakMap<object, string>();

export function setDefaultStyleTitle(document_: object, title: string): void {
  DEFAULT_STYLE_TITLES.set(document_, title);
}

export function getDefaultStyleTitle(document_: object | null | undefined): string {
  if (document_ === null || document_ === undefined) return '';
  var stored = DEFAULT_STYLE_TITLES.get(document_);
  if (stored !== undefined) return stored;
  var noted = (document_ as unknown as { __zipDefaultStyleTitle?: unknown }).__zipDefaultStyleTitle;
  return typeof noted === 'string' ? noted : '';
}

export function linkActive(element: Element): boolean {
  if (element.isConnected !== true || !isStylesheetLink(element)) {
    return false;
  }
  if (!isAlternateLink(element)) {
    return true;
  }
  var title = element.getAttribute('title');
  var name = title === null || title === undefined ? '' : String(title).trim();
  if (name === '') return false;
  var document_ = element.ownerDocument || globalThis.document;
  return document_ !== null && document_ !== undefined && getDefaultStyleTitle(document_) === name;
}

export function linkCssText(element: Element): string {
  var href = typeof element.getAttribute === 'function' ? element.getAttribute('href') : null;
  if (href === null || href === undefined) return '';
  var value = String(href).trim();
  if (value.slice(0, 5).toLowerCase() !== 'data:') return '';
  var comma = value.indexOf(',');
  if (comma === -1) return '';
  var header = value.slice(5, comma).toLowerCase();
  var payload = value.slice(comma + 1);
  try {
    if (header.indexOf(';base64') !== -1) {
      return atob(payload);
    }
    return decodeURIComponent(payload);
  } catch (error) {
    return payload;
  }
}

export interface StylePendingElement {
  localName?: string;
  __zipStylePending?: boolean;
}
