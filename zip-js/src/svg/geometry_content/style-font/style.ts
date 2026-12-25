import { host as zipHost } from 'zip:host';
import type { FontSnapshot, SvgFont } from './types';
import { parseNumberText, styleValue } from './api';

export function firstNumberList(
  text: string | null | undefined,
  basis: number | undefined,
  fontSize: number,
) {
  if (text === null || text === undefined) return null;
  var parts = String(text)
    .replace(/^\s+|\s+$/g, '')
    .split(/[\s,]+/);
  if (parts.length === 0 || parts[0] === '') return null;
  var emMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))em$/i.exec(parts[0]!);
  if (emMatch !== null && Number.isFinite(fontSize)) {
    return Number(emMatch[1]) * fontSize;
  }
  return parseNumberText(parts[0]!, basis);
}
export var SNAPSHOT_CACHE: WeakMap<Element, FontSnapshot> = new WeakMap();
export var STYLE_ATTRIBUTES = [
  'class',
  'style',
  'dir',
  'direction',
  'open',
  'popover',
  'inert',
  'hidden',
  'closedby',
  'disabled',
  'checked',
  'selected',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'visibility',
  'display',
  'pointer-events',
  'color',
  'paint-order',
  'clip-path',
  'clip-rule',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end',
  'transform',
  'd',
  'points',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'dx',
  'dy',
  'width',
  'height',
  'rx',
  'ry',
  'cx',
  'cy',
  'r',
  'viewBox',
  'preserveAspectRatio',
  'font',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-size-adjust',
  'text-anchor',
  'dominant-baseline',
  'writing-mode',
  'letter-spacing',
  'word-spacing',
  'text-decoration',
  'textLength',
  'lengthAdjust',
  'startOffset',
  'path',
  'href',
];
export function styleCacheSignature(element: Element) {
  var scope = zipHost as unknown as {
    __zipDocumentRevision?: () => number;
  };
  var parts: string[] = [];
  var node = element;
  var depth = 0;
  var hasRevision = typeof scope.__zipDocumentRevision === 'function';
  if (hasRevision) {
    var epoch =
      typeof zipHost.__zipStyleEpoch === 'function' ? String(zipHost.__zipStyleEpoch()) : '0';
    parts.push('r' + String(scope.__zipDocumentRevision!()), 'e' + epoch);
    while (node !== null && node !== undefined && node.nodeType === 1 && depth < 32) {
      if (node.localName === 'dialog' && typeof node.matches === 'function') {
        try {
          parts.push('modal=' + (node.matches(':modal') ? '1' : '0'));
        } catch (error) {}
      }
      if (
        typeof node.hasAttribute === 'function' &&
        node.hasAttribute('popover') &&
        typeof node.matches === 'function'
      ) {
        try {
          parts.push('popoveropen=' + (node.matches(':popover-open') ? '1' : '0'));
        } catch (error) {}
      }
      node = node.parentNode as Element;
      depth++;
    }
    return parts.join('\u0001');
  }
  node = element;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 32) {
    if (typeof node.getAttribute === 'function') {
      for (var a = 0; a < STYLE_ATTRIBUTES.length; a++) {
        var name = STYLE_ATTRIBUTES[a]!;
        var value = node.getAttribute(name);
        if (value !== null && value !== undefined) parts.push(name + '=' + value);
      }
      if (node.localName === 'dialog' && typeof node.matches === 'function') {
        try {
          parts.push('modal=' + (node.matches(':modal') ? '1' : '0'));
        } catch (error) {}
      }
      if (
        typeof node.hasAttribute === 'function' &&
        node.hasAttribute('popover') &&
        typeof node.matches === 'function'
      ) {
        try {
          parts.push('popoveropen=' + (node.matches(':popover-open') ? '1' : '0'));
        } catch (error) {}
      }
    }
    node = node.parentNode as Element;
    depth++;
  }
  return parts.join('\u0001');
}
export function styleSnapshot(element: Element) {
  if (typeof zipHost.__zipComputedSnapshot !== 'function') return null;
  var signature = styleCacheSignature(element);
  var cached = SNAPSHOT_CACHE.get(element) as FontSnapshot | undefined;
  if (cached !== undefined && cached.signature === signature) return cached.snapshot;
  var snapshot = (
    zipHost.__zipComputedSnapshot as unknown as (el: Element) => Record<string, unknown> | null
  )(element);
  SNAPSHOT_CACHE.set(element, { signature: signature, snapshot: snapshot });
  return snapshot;
}

export function computedStyleValue(element: Element, name: string): string | null {
  var hitStyles = zipHost.__zipSvgHitStyles;
  if (hitStyles instanceof Map) {
    var snapshot = hitStyles.get(element) as Record<string, unknown> | null | undefined;
    if (snapshot === undefined) {
      snapshot = styleSnapshot(element);
      if (snapshot !== null) hitStyles.set(element, snapshot);
    }
    if (snapshot !== null && snapshot !== undefined) {
      var snapValue = snapshot[name];
      if (snapValue === undefined || snapValue === null) return null;
      var snapText = String(snapValue).replace(/^\s+|\s+$/g, '');
      return snapText === '' ? null : snapText;
    }
  }
  var view = element.ownerDocument && element.ownerDocument.defaultView;
  var getter =
    view && typeof view.getComputedStyle === 'function'
      ? view.getComputedStyle
      : globalThis.getComputedStyle;
  if (typeof getter !== 'function') return null;
  try {
    var declaration = getter(element);
    if (!declaration || typeof declaration.getPropertyValue !== 'function') return null;
    var value = declaration.getPropertyValue(name);
    if (value === null || value === undefined) return null;
    var text = String(value).replace(/^\s+|\s+$/g, '');
    return text === '' ? null : text;
  } catch (error) {
    return null;
  }
}
export function parseFontShorthand(text: string) {
  var tokens = String(text)
    .replace(/^\s+|\s+$/g, '')
    .split(/\s+/);
  var size: string | null = null;
  var family: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (/^[0-9.]+(px|pt|pc|cm|mm|in|em|rem|%)$/i.test(token)) {
      size = token;
      family = tokens.slice(index + 1).join(' ');
      break;
    }
  }
  return { size: size, family: family === '' ? null : family };
}

export function spacingValue(
  element: Element,
  name: string,
  fontSize: number,
  inherited: number | undefined,
): number | undefined {
  var text = computedStyleValue(element, name) || styleValue(element, name);
  if (text === null || text === undefined) return inherited;
  text = String(text).trim().toLowerCase();
  if (text === '') return inherited;
  if (text === 'normal') return 0;
  var value = parseNumberText(text, fontSize);
  return value === null ? inherited : value;
}

export function fontOf(element: Element, inherited: SvgFont | null | undefined): SvgFont {
  var font: SvgFont = {
    size: inherited && inherited.size !== undefined ? inherited.size : 16,
    ahem: inherited ? inherited.ahem === true : false,
    lato: inherited ? inherited.lato === true : false,
    family: inherited ? inherited.family : undefined,
    ligatures: inherited ? inherited.ligatures !== false : true,
    kerning: inherited ? inherited.kerning !== false : true,
    letterSpacing: inherited && inherited.letterSpacing !== undefined ? inherited.letterSpacing : 0,
    wordSpacing: inherited && inherited.wordSpacing !== undefined ? inherited.wordSpacing : 0,
  };
  var ligatureText =
    computedStyleValue(element, 'font-variant-ligatures') ||
    styleValue(element, 'font-variant-ligatures');
  if (ligatureText !== null && ligatureText !== undefined) {
    var ligatureLower = String(ligatureText).trim().toLowerCase();
    if (ligatureLower === 'none') font.ligatures = false;
    else if (ligatureLower !== '') font.ligatures = true;
  }
  var kerningText =
    computedStyleValue(element, 'font-kerning') || styleValue(element, 'font-kerning');
  if (kerningText !== null && kerningText !== undefined) {
    var kerningLower = String(kerningText).trim().toLowerCase();
    if (kerningLower === 'none') font.kerning = false;
    else if (kerningLower === 'normal' || kerningLower === 'auto') font.kerning = true;
  }
  var sizeText: string | null | undefined =
    computedStyleValue(element, 'font-size') || styleValue(element, 'font-size');
  var family: string | null | undefined =
    computedStyleValue(element, 'font-family') || styleValue(element, 'font-family');
  if (sizeText === null || family === null) {
    var shorthand = computedStyleValue(element, 'font') || styleValue(element, 'font');
    if (shorthand !== null) {
      var parsedFont = parseFontShorthand(shorthand as string);
      if (sizeText === null) sizeText = parsedFont.size;
      if (family === null) family = parsedFont.family;
    }
  }
  if (sizeText !== null && String(sizeText).trim() !== '') {
    var trimmed = String(sizeText).trim();
    var value: number | null;
    if (trimmed.slice(-1) === '%') {
      value = parseNumberText(trimmed, font.size);
    } else {
      value = parseNumberText(trimmed);
    }
    if (value !== null && value >= 0) font.size = value;
  }
  var adjustText =
    computedStyleValue(element, 'font-size-adjust') || styleValue(element, 'font-size-adjust');
  if (adjustText !== null && adjustText !== undefined) {
    var adjustNumber = Number(String(adjustText).trim());
    if (Number.isFinite(adjustNumber) && adjustNumber === 0) font.size = 0;
  }
  if (family !== null && String(family).trim() !== '') {
    font.family = String(family);
  }
  if (font.family !== undefined) {
    font.ahem = /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(font.family);
    font.lato = /(^|[\s,"'])lato(?=[,\s"']|$)/i.test(font.family);
  }
  font.letterSpacing = spacingValue(element, 'letter-spacing', font.size, font.letterSpacing);
  font.wordSpacing = spacingValue(element, 'word-spacing', font.size, font.wordSpacing);
  font.advance = font.ahem ? font.size : font.size * 0.6;
  return font;
}
export function inheritedFont(element: Element): SvgFont {
  var chain: Element[] = [];
  var node: Element | null | undefined = element;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    chain.push(node);
    if (node.localName === 'text') break;
    node = node.parentNode as Element;
  }
  var font: SvgFont = { size: 16, ahem: false, advance: 9.6 };
  for (var index = chain.length - 1; index >= 0; index--) {
    font = fontOf(chain[index]!, font);
  }
  return font;
}
