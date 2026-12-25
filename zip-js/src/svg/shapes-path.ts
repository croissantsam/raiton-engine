// SVG paint-path data and ellipse radii.

import { host as zipHost } from 'zip:host';
import type { ShapeElement, StyleDeclarationLike } from './shapes-types';
import { animatedValue, parseNumberText, presentation, viewportSize } from './shapes-core';

export function ellipseRadii(element: ShapeElement): { rx: number; ry: number } | null {
  var viewport = viewportSize(element);
  function one(text: unknown, basis: number): number | null {
    if (text === null || text === undefined) return null;
    var trimmed = String(text).replace(/^\s+|\s+$/g, '');
    if (trimmed === '' || trimmed.toLowerCase() === 'auto') return null;
    var value = parseNumberText(trimmed, basis);
    return value !== null && value >= 0 ? value : null;
  }
  var rx = one(presentation(element, 'rx'), viewport.width);
  var ry = one(presentation(element, 'ry'), viewport.height);
  if (rx === null && ry === null) return null;
  if (rx === null) rx = ry;
  if (ry === null) ry = rx;
  if (!(rx! > 0) || !(ry! > 0)) return null;
  return { rx: rx!, ry: ry! };
}
export function cssPathData(element: ShapeElement): { data: string } | null {
  var hitStyles = zipHost.__zipSvgHitStyles;
  if (hitStyles instanceof Map) {
    var snapshot: unknown = (hitStyles as Map<unknown, unknown>).get(element);
    if (snapshot === undefined) {
      snapshot =
        typeof zipHost.__zipComputedSnapshot === 'function'
          ? zipHost.__zipComputedSnapshot(element)
          : null;
      if (snapshot !== null) (hitStyles as Map<unknown, unknown>).set(element, snapshot);
    }
    if (snapshot !== null) {
      var snapValue = (snapshot as Record<string, unknown>)['d'];
      if (snapValue === undefined || snapValue === null) return null;
      var snapText = String(snapValue).replace(/^\s+|\s+$/g, '');
      if (snapText === '') return null;
      if (snapText.toLowerCase() === 'none') return { data: '' };
      var snapMatch = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(snapText);
      if (snapMatch === null) return null;
      return { data: snapMatch[1]!.replace(/\\"/g, '"').replace(/\\\\/g, '\\') };
    }
  }
  var view = element.ownerDocument && element.ownerDocument.defaultView;
  var getter: ((element: unknown) => StyleDeclarationLike | null) | undefined = (view &&
  typeof view.getComputedStyle === 'function'
    ? view.getComputedStyle
    : globalThis.getComputedStyle) as unknown as
    | ((element: unknown) => StyleDeclarationLike | null)
    | undefined;
  if (typeof getter !== 'function') return null;
  try {
    var declaration = getter(element);
    if (!declaration || typeof declaration.getPropertyValue !== 'function') return null;
    var value = declaration.getPropertyValue('d');
    if (value === null || value === undefined) return null;
    var text = String(value).replace(/^\s+|\s+$/g, '');
    if (text === '') return null;
    if (text.toLowerCase() === 'none') return { data: '' };
    var match = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(text);
    if (match === null) return null;
    return { data: match[1]!.replace(/\\"/g, '"').replace(/\\\\/g, '\\') };
  } catch (error) {
    return null;
  }
}
export function pathData(element: ShapeElement): string | null {
  var animated = animatedValue(element, 'd');
  if (animated !== null) {
    var match = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(animated.trim());
    if (match !== null) return match[1]!.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    if (animated.trim().toLowerCase() === 'none') return '';
    return animated;
  }
  var computed = cssPathData(element);
  if (computed !== null) return computed.data;
  return element.getAttribute('d');
}
