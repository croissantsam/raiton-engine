import type { SmilElement } from './types';
import { H, XLINK_NS, isElement, svgRootFor, unescapeId } from './state';
import { findById } from './timeline';

// ----- Value helpers ----------------------------------------------------

export function isAnimationElement(element: SmilElement): boolean {
  if (!isElement(element)) return false;
  var name = element.localName;
  return (
    name === 'animate' ||
    name === 'set' ||
    name === 'animateTransform' ||
    name === 'animateMotion' ||
    name === 'animateColor'
  );
}

export function animationConditionallyEnabled(animation: SmilElement): boolean {
  var node: SmilElement | null = animation;
  var depth = 0;
  var languages: string[] = [];
  try {
    if (globalThis.navigator) {
      if (globalThis.navigator.languages && globalThis.navigator.languages.length) {
        for (var li = 0; li < globalThis.navigator.languages.length; li++) {
          languages.push(String(globalThis.navigator.languages[li]).toLowerCase());
        }
      } else if (globalThis.navigator.language) {
        languages.push(String(globalThis.navigator.language).toLowerCase());
      }
    }
  } catch (error) {}
  if (languages.length === 0) languages.push('en-us');
  while (node && node.nodeType === 1 && depth < 64) {
    if (typeof node.getAttribute === 'function') {
      var systemLanguage = node.getAttribute('systemLanguage');
      if (
        systemLanguage !== null &&
        systemLanguage !== undefined &&
        String(systemLanguage).trim() !== ''
      ) {
        var tokens = String(systemLanguage).split(',');
        var matched = false;
        for (var ti = 0; ti < tokens.length; ti++) {
          var token = tokens[ti]!.trim().toLowerCase();
          if (token === '') continue;
          if (token === '*') {
            matched = true;
            break;
          }
          for (var lj = 0; lj < languages.length; lj++) {
            if (languages[lj]! === token || languages[lj]!.indexOf(token + '-') === 0) {
              matched = true;
              break;
            }
          }
          if (matched) break;
        }
        if (!matched) return false;
      }
    }
    node = node.parentNode as SmilElement | null;
    depth++;
  }
  return true;
}
export function isAnimationNode(node: Node): boolean {
  var name = (node as SmilElement).localName;
  return (
    name === 'animate' ||
    name === 'set' ||
    name === 'animateTransform' ||
    name === 'animateMotion' ||
    name === 'animateColor'
  );
}

export function allAnimations(root: Element): SmilElement[] {
  if (!root) return [];
  var enabled: SmilElement[] = [];
  var stack: SmilElement[] = [];
  var first = root.firstElementChild;
  if (first !== null && first !== undefined) stack.push(first as SmilElement);
  while (stack.length > 0) {
    var node = stack.pop()!;
    if (isAnimationNode(node) && animationConditionallyEnabled(node)) {
      enabled.push(node);
    }
    var next = node.nextElementSibling;
    if (next !== null && next !== undefined) stack.push(next as SmilElement);
    var child = node.firstElementChild;
    if (child !== null && child !== undefined) stack.push(child as SmilElement);
  }
  return enabled;
}

export function targetOf(animation: SmilElement): SmilElement | null {
  if (!animation) return null;
  var href = animation.getAttribute('href');
  if (href === null || href === undefined) {
    href = animation.getAttributeNS && animation.getAttributeNS(XLINK_NS, 'href');
  }
  if (href !== null && href !== undefined && href !== '') {
    var id = String(href).replace(/^#/, '');
    var found = findById(animation, unescapeId(id));
    if (isElement(found)) return found;
  }
  return isElement(animation.parentNode) ? (animation.parentNode as SmilElement) : null;
}

export function normalizeName(name: unknown): string {
  var value = String(name);
  if (value === 'pathLength') return 'path-length';
  if (value === 'viewBox') return 'viewBox';
  return value;
}

export function animationAttribute(animation: SmilElement): string {
  var name = animation.getAttribute('attributeName');
  if (name === null || name === undefined) {
    if (animation.localName === 'animateMotion') return 'transform';
    return '';
  }
  return normalizeName(String(name).trim());
}

export function directAttribute(element: SmilElement, name: unknown): string {
  if (!isElement(element) || typeof element.getAttribute !== 'function') return '';
  if (name === 'class') {
    var cls = element.getAttribute('class');
    return cls === null || cls === undefined ? '' : String(cls);
  }
  var raw = element.getAttribute(name === 'path-length' ? 'pathLength' : (name as string));
  return raw === null || raw === undefined ? '' : String(raw);
}

export function baseValue(element: SmilElement, name: unknown): string {
  var raw = directAttribute(element, name);
  if (raw !== '') return raw;
  var map = H.inlineMap(element);
  if (map[name as string] !== undefined) return map[name as string]!;
  if (
    name === 'fill' ||
    name === 'stroke' ||
    name === 'color' ||
    name === 'stroke-width' ||
    name === 'opacity'
  ) {
    var node: SmilElement | null = element.parentNode as SmilElement | null;
    var depth = 0;
    while (node && node.nodeType === 1 && depth < 64) {
      var parentAttribute = directAttribute(node, name);
      if (parentAttribute !== '') return parentAttribute;
      var parentMap = H.inlineMap(node);
      if (parentMap[name as string] !== undefined) return parentMap[name as string]!;
      node = node.parentNode as SmilElement | null;
      depth++;
    }
  }
  if (name === 'orient' && raw === '') return '0';
  return raw;
}

export function fontSizeOf(element: SmilElement | null): number {
  var node: SmilElement | null = element;
  var depth = 0;
  while (node && node.nodeType === 1 && depth < 64) {
    var raw: string | null = null;
    if (typeof node.getAttribute === 'function') raw = node.getAttribute('font-size');
    if (raw === null || raw === undefined) {
      var map = H.inlineMap(node);
      if (map['font-size'] !== undefined) raw = map['font-size']!;
    }
    if (raw !== null && raw !== undefined) {
      var match = /^\s*([0-9]*\.?[0-9]+)\s*(px|em|rem)?\s*$/.exec(String(raw));
      if (match !== null) {
        var number = Number(match[1]);
        if (match[2] === 'em') {
          var parentSize: number = fontSizeOf(node.parentNode as SmilElement | null);
          return number * parentSize;
        }
        if (match[2] === 'rem') return number * 16;
        return number;
      }
    }
    node = node.parentNode as SmilElement | null;
    depth++;
  }
  return 16;
}

export function parseBasisExtent(raw: unknown, fallback: number): number {
  if (raw === null || raw === undefined) return fallback;
  var text = String(raw).trim();
  if (text === '' || text.charAt(text.length - 1) === '%') return fallback;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z]*)$/i.exec(text);
  if (match === null) return fallback;
  var value = Number(match[1]);
  if (!isFinite(value) || value <= 0) return fallback;
  var unit = match[2]!.toLowerCase();
  var factors: Record<string, number> = {
    '': 1,
    px: 1,
    in: 96,
    cm: 96 / 2.54,
    mm: 96 / 25.4,
    q: 96 / 101.6,
    pt: 96 / 72,
    pc: 16,
    em: 16,
    ex: 8,
    ch: 8,
    rem: 16,
  };
  if (factors[unit] === undefined) return fallback;
  return value * factors[unit]!;
}
export function lengthBasisFor(attr: string, element: SmilElement): number {
  var root = svgRootFor(element) || element;
  var width = 300,
    height = 150;
  if (root && typeof root.getAttribute === 'function') {
    width = parseBasisExtent(root.getAttribute('width'), 300);
    height = parseBasisExtent(root.getAttribute('height'), 150);
  }
  if (
    attr === 'x' ||
    attr === 'cx' ||
    attr === 'rx' ||
    attr === 'x1' ||
    attr === 'x2' ||
    attr === 'width' ||
    attr === 'dx' ||
    attr === 'textLength'
  ) {
    return width;
  }
  if (
    attr === 'y' ||
    attr === 'cy' ||
    attr === 'ry' ||
    attr === 'y1' ||
    attr === 'y2' ||
    attr === 'height' ||
    attr === 'dy'
  ) {
    return height;
  }
  return Math.sqrt((width * width + height * height) / 2);
}
export function parseSimpleLength(
  text: string,
  element: SmilElement,
  attr: string,
): { value: number; unit: string; px: number } | null {
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(String(text).trim());
  if (match === null) return null;
  var value = Number(match[1]);
  if (!isFinite(value)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '' || unit === 'px') return { value: value, unit: unit, px: value };
  var fontSize = fontSizeOf(element);
  var factors: Record<string, number> = {
    in: 96,
    cm: 96 / 2.54,
    mm: 96 / 25.4,
    q: 96 / 101.6,
    pt: 96 / 72,
    pc: 16,
    em: fontSize,
    ex: fontSize / 2,
    ch: fontSize / 2,
    rem: 16,
  };
  if (unit === '%') return { value: value, unit: '%', px: value };
  if (factors[unit] === undefined) return null;
  return { value: value, unit: unit, px: value * factors[unit]! };
}
export function parseCalcLength(
  text: string,
  element: SmilElement,
  attr: string,
): { value: number; unit: string; px: number } | null {
  var inner = String(text).trim().slice(5, -1).trim();
  if (inner === '') return null;
  var tokens = inner
    .replace(/\s*([+-])\s*/g, ' $1 ')
    .trim()
    .split(/\s+/);
  var total = 0,
    sign = 1,
    expectTerm = true,
    saw = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (token === '+' || token === '-') {
      if (expectTerm && saw) return null;
      sign = token === '-' ? -1 : 1;
      expectTerm = true;
      continue;
    }
    var term = parseSimpleLength(token, element, attr);
    if (term === null) return null;
    var px = term.unit === '%' ? (term.value * lengthBasisFor(attr, element)) / 100 : term.px;
    total += sign * px;
    sign = 1;
    expectTerm = false;
    saw = true;
  }
  if (!saw || expectTerm) return null;
  return { value: total, unit: 'px', px: total };
}
export function parseLengthValue(
  text: unknown,
  element: SmilElement,
  attr: string,
): { value: number; unit: string; px: number } | null {
  var source = String(text).trim();
  if (/^calc\(/i.test(source)) {
    if (source.charAt(source.length - 1) !== ')') return null;
    return parseCalcLength(source, element, attr);
  }
  return parseSimpleLength(source, element, attr);
}

export function parseAngleValue(
  text: unknown,
): { degrees: number; unit: string; valueInUnit: number; factor: number } | null {
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(
    String(text).trim(),
  );
  if (match === null) return null;
  var unit = (match[2] || 'deg').toLowerCase();
  var value = Number(match[1]);
  if (!isFinite(value)) return null;
  var factor = 1;
  if (unit === 'rad') factor = 180 / Math.PI;
  else if (unit === 'grad') factor = 0.9;
  else if (unit === 'turn') factor = 360;
  var suffix =
    unit === 'deg'
      ? 'deg'
      : unit === 'rad'
        ? 'rad'
        : unit === 'grad'
          ? 'grad'
          : unit === 'turn'
            ? 'turn'
            : 'deg';
  return {
    degrees: value * factor,
    unit: suffix,
    valueInUnit:
      unit === 'rad'
        ? (value * 180) / Math.PI / (180 / Math.PI)
        : unit === 'grad'
          ? (value * 180) / Math.PI / 0.9
          : value,
    factor: factor,
  };
}

export function formatAngle(degrees: number, unit: string): string {
  var factor = 1;
  if (unit === 'rad') factor = 180 / Math.PI;
  else if (unit === 'grad') factor = 0.9;
  else if (unit === 'turn') factor = 360;
  return H.formatNumber(degrees / factor) + unit;
}

export function parseNumberList(text: unknown): number[] | null {
  var parts = H.splitList(text as string);
  if (parts.length === 0) return null;
  var values: number[] = [];
  for (var i = 0; i < parts.length; i++) {
    var number = Number(parts[i]);
    if (!isFinite(number)) return null;
    values.push(number);
  }
  return values;
}

export function serializeNumbers(values: number[]): string {
  return values.map(H.formatNumber).join(' ');
}

export function resolveColor(text: unknown, element: SmilElement): string {
  var rawValue = String(text || '').trim();
  var value = '';
  for (var ui = 0; ui < rawValue.length; ui++) {
    var uch = rawValue.charAt(ui);
    if (uch === String.fromCharCode(92)) {
      ui++;
      if (ui < rawValue.length) value += rawValue.charAt(ui);
    } else {
      value += uch;
    }
  }
  var lower = value.toLowerCase();
  if (lower === 'inherit' || lower === 'unset') {
    var node: SmilElement | null = element.parentNode as SmilElement | null;
    var depth = 0;
    while (node && node.nodeType === 1 && depth < 64) {
      var raw = directAttribute(node, 'fill');
      if (raw === '') raw = directAttribute(node, 'color');
      if (raw !== '') return resolveColor(raw, node);
      var map = H.inlineMap(node);
      if (map['fill'] !== undefined) return resolveColor(map['fill']!, node);
      if (map['color'] !== undefined) return resolveColor(map['color']!, node);
      node = node.parentNode as SmilElement | null;
      depth++;
    }
    return 'rgb(0, 0, 0)';
  }
  if (lower === 'currentcolor') {
    var node: SmilElement | null = element,
      depth = 0;
    while (node && node.nodeType === 1 && depth < 64) {
      var colorRaw = directAttribute(node, 'color');
      if (colorRaw === '') {
        var map2 = H.inlineMap(node);
        if (map2['color'] !== undefined) colorRaw = map2['color']!;
      }
      if (colorRaw !== '') {
        var lowerColor = String(colorRaw).trim().toLowerCase();
        if (lowerColor !== 'currentcolor' && lowerColor !== 'inherit' && lowerColor !== 'unset')
          return resolveColor(colorRaw, node);
      }
      node = node.parentNode as SmilElement | null;
      depth++;
    }
    return 'rgb(0, 0, 0)';
  }
  return value;
}
