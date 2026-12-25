// Computed style reads and box side values for the layout helpers.

import { host as zipHost } from 'zip:host';
import type { SideValues, TreeNode } from './types';
import { API, HTML_NS, MATHML_NS, SKIP_HTML, SKIP_SVG, SVG_NS, parseNumberText } from './context';
export function getterOf(element: TreeNode) {
  var view = element.ownerDocument && element.ownerDocument.defaultView;
  return view && typeof view.getComputedStyle === 'function'
    ? view.getComputedStyle
    : globalThis.getComputedStyle;
}
export var LAYOUT_SNAPSHOT_CACHE = new WeakMap();
function styleStateToken(): string | null {
  var scope = zipHost as unknown as {
    __zipDocumentRevision?: () => number;
  };
  if (typeof scope.__zipDocumentRevision !== 'function') return null;
  var revision = String(scope.__zipDocumentRevision());
  var epoch =
    typeof zipHost.__zipStyleEpoch === 'function' ? String(zipHost.__zipStyleEpoch()) : '0';
  return revision + ':' + epoch;
}
export function layoutSnapshot(element: TreeNode) {
  var hitStyles = zipHost.__zipSvgHitStyles;
  if (hitStyles instanceof Map) {
    var cachedHit = hitStyles.get(element);
    if (cachedHit !== undefined) return cachedHit;
  }
  if (typeof zipHost.__zipSvgStyleSnapshot === 'function') {
    var shared = zipHost.__zipSvgStyleSnapshot(element);
    if (hitStyles instanceof Map && shared !== null) hitStyles.set(element, shared);
    return shared;
  }
  var token = styleStateToken();
  if (token !== null) {
    var tokenCached = LAYOUT_SNAPSHOT_CACHE.get(element);
    if (tokenCached !== undefined && tokenCached.token === token) return tokenCached.snapshot;
    if (typeof zipHost.__zipComputedSnapshot !== 'function') return null;
    var tokenSnapshot = zipHost.__zipComputedSnapshot(element);
    LAYOUT_SNAPSHOT_CACHE.set(element, { token: token, snapshot: tokenSnapshot });
    return tokenSnapshot;
  }
  var signature = '';
  var node: TreeNode | null = element;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 32) {
    if (typeof node.getAttribute === 'function') {
      signature +=
        (node.getAttribute('class') || '') +
        '\u0001' +
        (node.getAttribute('style') || '') +
        '\u0001' +
        (node.getAttribute('dir') || '') +
        '\u0001';
    }
    node = node.parentNode;
    depth++;
  }
  var cached = LAYOUT_SNAPSHOT_CACHE.get(element);
  if (cached !== undefined && cached.signature === signature) return cached.snapshot;
  if (typeof zipHost.__zipComputedSnapshot !== 'function') return null;
  var snapshot = zipHost.__zipComputedSnapshot(element);
  LAYOUT_SNAPSHOT_CACHE.set(element, { signature: signature, snapshot: snapshot });
  return snapshot;
}
export function styleValue(element: TreeNode, name: string) {
  var snapshot = layoutSnapshot(element);
  if (snapshot !== null) {
    var snapValue = snapshot[name];
    return snapValue === undefined || snapValue === null
      ? ''
      : String(snapValue).replace(/^\s+|\s+$/g, '');
  }
  var getter = getterOf(element);
  if (typeof getter !== 'function') return '';
  try {
    var declaration = getter(element as unknown as Element);
    if (!declaration || typeof declaration.getPropertyValue !== 'function') return '';
    var value = declaration.getPropertyValue(name);
    return value === null || value === undefined ? '' : String(value).replace(/^\s+|\s+$/g, '');
  } catch (error) {
    return '';
  }
}
export function parseLength(text: unknown, basis: number | undefined): number | null {
  if (text === null || text === undefined) return null;
  var trimmed = String(text).replace(/^\s+|\s+$/g, '');
  if (trimmed === '' || trimmed.toLowerCase() === 'auto') return null;
  return parseNumberText(trimmed, basis);
}
export function splitSides(text: string): string[] {
  var words = String(text)
    .replace(/^\s+|\s+$/g, '')
    .split(/\s+/);
  if (words.length === 0 || words[0] === '') return [];
  if (words.length === 1) return [words[0]!, words[0]!, words[0]!, words[0]!];
  if (words.length === 2) return [words[0]!, words[1]!, words[0]!, words[1]!];
  if (words.length === 3) return [words[0]!, words[1]!, words[2]!, words[1]!];
  return [words[0]!, words[1]!, words[2]!, words[3]!];
}
export function parseSides(
  element: TreeNode,
  prefix: string,
  basis: number | undefined,
  fallback: number,
) {
  var result: SideValues = { top: fallback, right: fallback, bottom: fallback, left: fallback };
  var shorthand = styleValue(element, prefix);
  if (shorthand !== '') {
    var values = splitSides(shorthand);
    var names: Array<keyof SideValues> = ['top', 'right', 'bottom', 'left'];
    for (var index = 0; index < 4; index++) {
      var parsed = parseLength(values[index], basis);
      if (parsed !== null) result[names[index]!] = parsed;
    }
  }
  for (var side = 0; side < 4; side++) {
    var name = (['top', 'right', 'bottom', 'left'] as Array<keyof SideValues>)[side]!;
    var single = styleValue(element, prefix + '-' + name);
    if (single !== '') {
      var value = parseLength(single, basis);
      if (value !== null) result[name] = value;
    }
  }
  return result;
}
export function borderSides(element: TreeNode, basis: number | undefined) {
  var result: SideValues = { top: 0, right: 0, bottom: 0, left: 0 };
  var styles: Array<keyof SideValues> = ['top', 'right', 'bottom', 'left'];
  var globalStyle = styleValue(element, 'border-style');
  var widths = parseSides(element, 'border-width', basis, 0);
  var globalShorthand = styleValue(element, 'border');
  for (var index = 0; index < 4; index++) {
    var side = styles[index]!;
    var visible = globalStyle !== '' && !/^(none|hidden)$/i.test(globalStyle);
    var sideStyle = styleValue(element, 'border-' + side + '-style');
    if (sideStyle !== '' && !/^(none|hidden)$/i.test(sideStyle)) visible = true;
    var width = widths[side];
    // A shorthand sets the base, then the longhands win over it, as the CSS
    // cascade orders them. A side longhand still overrides the `border` one.
    var shorthands = [globalShorthand, styleValue(element, 'border-' + side)];
    for (var sh = 0; sh < shorthands.length; sh++) {
      var shorthand = shorthands[sh]!;
      if (shorthand === '') continue;
      var tokens = shorthand.split(/\s+/);
      for (var token = 0; token < tokens.length; token++) {
        var part = tokens[token]!.toLowerCase();
        if (/^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/.test(part)) {
          visible = !/^(none|hidden)$/.test(part);
        } else if (part === 'thin') width = 1;
        else if (part === 'medium') width = 3;
        else if (part === 'thick') width = 5;
        else {
          var parsedWidth = parseLength(tokens[token]!, basis);
          if (parsedWidth !== null) width = parsedWidth;
        }
      }
    }
    var widthShorthand = styleValue(element, 'border-width');
    if (widthShorthand !== '') {
      var parsedWidths = splitSides(widthShorthand);
      var parsed = parseLength(parsedWidths[index], basis);
      if (parsed !== null) width = parsed;
    }
    var sideWidth = styleValue(element, 'border-' + side + '-width');
    if (sideWidth !== '') {
      var parsedSideWidth = parseLength(sideWidth, basis);
      if (parsedSideWidth !== null) width = parsedSideWidth;
    }
    if (visible && width > 0) result[side] = width;
  }
  return result;
}
export function hasMarginDeclaration(element: TreeNode) {
  var names = ['margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left'];
  for (var index = 0; index < names.length; index++) {
    if (styleValue(element, names[index]!) !== '') return true;
  }
  return false;
}
export function isRendered(element: TreeNode) {
  if (!element || element.nodeType !== 1) return false;
  var rawInline = element.getAttribute && element.getAttribute('style');
  if (rawInline && /(?:^|;)\s*display\s*:\s*none\b/i.test(String(rawInline))) return false;
  var name = element.localName || '';
  if (element.namespaceURI === SVG_NS) {
    if (SKIP_SVG[name]) return false;
  } else if (element.namespaceURI === HTML_NS) {
    if (SKIP_HTML[name]) return false;
  } else if (element.namespaceURI === MATHML_NS) {
    // MathML elements render unless their computed display is none.
  } else {
    return false;
  }
  var display = styleValue(element, 'display').toLowerCase();
  if (display === 'none') return false;
  if (typeof API.presentation === 'function') {
    var rawDisplay = API.presentation(element, 'display');
    if (
      rawDisplay !== null &&
      rawDisplay !== undefined &&
      String(rawDisplay).trim().toLowerCase() === 'none'
    )
      return false;
  }
  return true;
}
