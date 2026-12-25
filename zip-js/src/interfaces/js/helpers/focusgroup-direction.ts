// Directional key resolution for focusgroup navigation.
import type { El } from './focus-inert';
import { focusElementCore } from './focus-inert';
import { radioGroup } from './focus-helpers';
import { composedParent } from './focusgroup-model';

export interface PhysicalKey {
  horizontal: boolean;
  positive: boolean;
}

export function physicalKey(key: string): PhysicalKey | null {
  if (key === 'ArrowLeft' || key === '\uE012' || key === 'Left') {
    return { horizontal: true, positive: false };
  }
  if (key === 'ArrowRight' || key === '\uE014' || key === 'Right') {
    return { horizontal: true, positive: true };
  }
  if (key === 'ArrowUp' || key === '\uE013' || key === 'Up') {
    return { horizontal: false, positive: false };
  }
  if (key === 'ArrowDown' || key === '\uE015' || key === 'Down') {
    return { horizontal: false, positive: true };
  }
  return null;
}

// `writing-mode` and `direction` inherit: when the computed style of a
// descendant does not name the property, read the nearest ancestor that does.
// Both properties are read from one style object, because each
// `getComputedStyle` call is expensive.
interface AxisStyles {
  writing: string;
  direction: string;
}

function styleOf(current: El): { writing: string; direction: string } | null {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return null;
    var style = globalThis.getComputedStyle(current as unknown as Element);
    if (style === null || style === undefined) return null;
    var read = function (name: string): string {
      if (typeof style.getPropertyValue !== 'function') return '';
      return String(style.getPropertyValue(name) || '').trim();
    };
    return { writing: read('writing-mode'), direction: read('direction') };
  } catch (error) {
    return null;
  }
}

// Reading `writing-mode` or `direction` through `getComputedStyle` makes the
// style engine inherit the value and re-match the cascade for every ancestor,
// which costs far more than one key press should. Pages whose stylesheets
// never mention either property, and whose ancestor chain has no `dir` or
// inline directional style, use the initial values, so skip the style read.
interface DirectionSheetCache {
  sheets: unknown[];
  counts: number[];
  hasDirection: boolean;
}

var DIRECTION_SHEETS = new WeakMap<object, DirectionSheetCache>();

function rulesMentionDirection(rules: unknown): boolean {
  if (rules === null || rules === undefined) return false;
  var list = rules as ArrayLike<unknown>;
  var length = Number(list.length || 0);
  if (length > 5000) length = 5000;
  for (var index = 0; index < length; index++) {
    var rule = list[index] as unknown as {
      cssText?: unknown;
      cssRules?: unknown;
      style?: { cssText?: unknown } | null;
    } | null;
    if (rule === null || rule === undefined) continue;
    var text = '';
    try {
      text = String(rule.cssText || '');
    } catch (error) {}
    var lower = text.toLowerCase();
    if (lower.indexOf('writing-mode') !== -1 || lower.indexOf('direction') !== -1) {
      return true;
    }
    var selector = (rule as unknown as { selectorText?: unknown }).selectorText;
    if (typeof selector === 'string') {
      var selectorLower = selector.toLowerCase();
      if (
        selectorLower.indexOf('writing-mode') !== -1 ||
        selectorLower.indexOf('direction') !== -1
      ) {
        return true;
      }
    }
    if (rule.cssRules !== undefined && rule.cssRules !== null && rule.cssRules !== rule) {
      try {
        if (rulesMentionDirection(rule.cssRules)) return true;
      } catch (error) {}
    }
  }
  return false;
}

function sheetsHaveDirection(document_: unknown): boolean {
  if (document_ === null || document_ === undefined) return false;
  var doc = document_ as {
    styleSheets?: ArrayLike<unknown> | null;
  };
  var sheets = doc.styleSheets;
  if (
    sheets === null ||
    sheets === undefined ||
    Number((sheets as ArrayLike<unknown>).length || 0) === 0
  ) {
    return false;
  }
  var sheetList: unknown[] = [];
  var counts: number[] = [];
  var length = Math.min(64, Number((sheets as ArrayLike<unknown>).length || 0));
  for (var index = 0; index < length; index++) {
    var sheet = (sheets as ArrayLike<unknown>)[index];
    sheetList.push(sheet);
    var count = 0;
    try {
      var rules = (sheet as { cssRules?: ArrayLike<unknown> } | null)?.cssRules;
      count = Number((rules as ArrayLike<unknown> | undefined)?.length || 0);
    } catch (error) {}
    counts.push(count);
  }
  var root = (doc as { documentElement?: unknown }).documentElement;
  var cacheKey = (root !== null && root !== undefined ? root : document_) as object;
  var cached = DIRECTION_SHEETS.get(cacheKey);
  if (cached !== undefined) {
    var same = cached.sheets.length === sheetList.length;
    for (var ci = 0; same && ci < sheetList.length; ci++) {
      if (cached.sheets[ci] !== sheetList[ci] || cached.counts[ci] !== counts[ci]) same = false;
    }
    if (same) return cached.hasDirection;
  }
  var hasDirection = false;
  for (var si = 0; si < sheetList.length && !hasDirection; si++) {
    try {
      var sheetRules = (sheetList[si] as { cssRules?: unknown } | null)?.cssRules;
      if (rulesMentionDirection(sheetRules)) hasDirection = true;
    } catch (error) {}
  }
  DIRECTION_SHEETS.set(cacheKey, {
    sheets: sheetList,
    counts: counts,
    hasDirection: hasDirection,
  });
  return hasDirection;
}

function mayHaveDirectionStyles(element: El): boolean {
  var ownerDocument = element.ownerDocument as unknown as {
    styleSheets?: { length?: number } | null;
  } | null;
  if (sheetsHaveDirection(ownerDocument)) return true;
  var current: El | null = element;
  var guard = 0;
  while (current !== null && guard < 32) {
    if (current.getAttribute !== undefined) {
      var dir = current.getAttribute('dir');
      if (dir !== null && dir !== undefined && String(dir).trim() !== '') return true;
      var inline = current.getAttribute('style');
      if (inline !== null && inline !== undefined) {
        var text = String(inline).toLowerCase();
        if (text.indexOf('writing-mode') !== -1 || text.indexOf('direction') !== -1) {
          return true;
        }
      }
    }
    current = composedParent(current);
    guard++;
  }
  return false;
}

function axisStyles(element: El): AxisStyles {
  var result: AxisStyles = { writing: '', direction: '' };
  if (!mayHaveDirectionStyles(element)) return result;
  var current: El | null = element;
  var guard = 0;
  while (current !== null && guard < 32) {
    var style = styleOf(current);
    if (style !== null) {
      if (result.writing === '' && style.writing !== '') result.writing = style.writing;
      if (result.direction === '' && style.direction !== '') result.direction = style.direction;
      if (result.writing !== '' && result.direction !== '') return result;
    }
    current = composedParent(current);
    guard++;
  }
  return result;
}

interface Direction {
  inlineAxis: boolean;
  forward: boolean;
}

// Maps a physical arrow key to the inline or block axis of the focused
// element, following its writing-mode and direction.
export function directionOf(active: El, key: PhysicalKey): Direction | null {
  var styles = axisStyles(active);
  var writing = styles.writing || 'horizontal-tb';
  var vertical = writing.indexOf('vertical') === 0 || writing.indexOf('sideways') === 0;
  if (vertical) {
    if (key.horizontal) {
      // Block axis: right-to-left in vertical-rl, left-to-right otherwise.
      var rl = writing === 'vertical-rl' || writing === 'sideways-rl';
      return { inlineAxis: false, forward: rl ? !key.positive : key.positive };
    }
    return { inlineAxis: true, forward: key.positive };
  }
  if (!key.horizontal) {
    return { inlineAxis: false, forward: key.positive };
  }
  var rtl = styles.direction === 'rtl';
  return { inlineAxis: true, forward: rtl ? !key.positive : key.positive };
}

// Native radio group navigation: a directional key checks and focuses the
// next or previous radio of the same name and form owner.
export function moveRadio(active: El, physical: PhysicalKey): boolean {
  var root = (active.getRootNode === undefined ? null : active.getRootNode()) as El | null;
  if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
    root = active.ownerDocument as unknown as El;
  }
  if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
    return false;
  }
  var members = new Set<El>([active]);
  var others = radioGroup(active);
  for (var oi = 0; oi < others.length; oi++) members.add(others[oi]!);
  var inputs = root.querySelectorAll('input');
  var all: El[] = [];
  for (var ii = 0; ii < inputs.length; ii++) {
    var input = inputs[ii] as unknown as El;
    if (members.has(input)) all.push(input);
  }
  if (all.length < 2) return false;
  var index = all.indexOf(active);
  if (index === -1) return false;
  var next = physical.positive ? index + 1 : index - 1;
  if (next < 0 || next >= all.length) next = (next + all.length) % all.length;
  var target = all[next]!;
  if (target === active) return false;
  try {
    target['checked'] = true;
  } catch (error) {}
  focusElementCore(target);
  return true;
}
