import { SVG_DEFS, SVG_NS } from './state';
import type { SvgDef } from './state';
import { lengthFactor, normalizeLength, numericToken } from './normalize-length';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { normalizeSvgSpecified } from './normalize-svg';
import { parentElementOf } from './mathml';
import { elementRaw } from './computed-values-raw';

export function svgViewportSize(element: Element): { width: number; height: number } {
  var node: Node | null = element;
  var svg: Element | null = null;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    if ((node as Element).namespaceURI === SVG_NS && (node as Element).localName === 'svg') {
      svg = node as Element;
      break;
    }
    node = node.parentNode;
    depth++;
  }
  if (svg === null) {
    return { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 };
  }
  function dimension(name: string, fallback: number): number {
    if (svg === null || typeof svg.getAttribute !== 'function') return fallback;
    var raw = svg.getAttribute(name);
    if (raw === null || raw === undefined) return fallback;
    var match = numericToken(String(raw).trim());
    if (match === null) return fallback;
    var number = Number(match[1]);
    var unit = match[2]!.toLowerCase();
    if (unit === '' || unit === 'px') return number > 0 ? number : fallback;
    if (unit === '%') {
      var extent = name === 'width' ? globalThis.innerWidth || 1024 : globalThis.innerHeight || 768;
      return number > 0 ? (number * extent) / 100 : fallback;
    }
    var factor = lengthFactor(unit, { fontSize: 16 });
    if (factor === null) return fallback;
    return number > 0 ? number * factor : fallback;
  }
  return { width: dimension('width', 300), height: dimension('height', 150) };
}

export function sizingResolved(element: Element, name: string): boolean {
  if (name !== 'width' && name !== 'height') return false;
  var local = String(element.localName || '');
  return local === 'rect' || local === 'image' || local === 'foreignObject';
}

export var SVG_NON_RENDERED: Record<string, boolean> = {
  defs: true,
  title: true,
  desc: true,
  metadata: true,
  symbol: true,
  marker: true,
  clipPath: true,
  mask: true,
  linearGradient: true,
  radialGradient: true,
  pattern: true,
  script: true,
  style: true,
  filter: true,
};

export function inNonRenderedSvg(element: Element): boolean {
  var node: Node | null = element;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    if (
      (node as Element).namespaceURI === SVG_NS &&
      SVG_NON_RENDERED[String((node as Element).localName || '')] === true
    )
      return true;
    node = node.parentNode;
  }
  return false;
}

export function sizingDefFor(element: Element, name: string): SvgDef {
  if (name === 'width' || name === 'height') {
    if (sizingResolved(element, name)) return SVG_DEFS[name]!;
    return {
      kind: 'length',
      allowAuto: true,
      resolvePercent: false,
      initial: 'auto',
      axis: name === 'height' ? 'height' : 'width',
    };
  }
  return SVG_DEFS[name]!;
}

export function specifiedSvgValue(element: Element, name: string, depth: number): string {
  var def = sizingDefFor(element, name);
  if (element === null || element === undefined || element.nodeType !== 1 || depth > 64) {
    return def.initial;
  }
  var includeAttribute = true;
  var localName = String(element.localName || '');
  if ((name === 'width' || name === 'height') && !sizingResolved(element, name)) {
    includeAttribute = false;
  }
  if (name === 'cx' || name === 'cy') {
    includeAttribute = localName === 'circle' || localName === 'ellipse';
  } else if (name === 'r') {
    includeAttribute = localName === 'circle';
  } else if (name === 'rx' || name === 'ry') {
    includeAttribute = localName === 'ellipse' || localName === 'rect';
  } else if (name === 'd') {
    includeAttribute = localName === 'path';
  } else if (name === 'x' || name === 'y' || name === 'width' || name === 'height') {
    includeAttribute =
      localName === 'rect' ||
      localName === 'image' ||
      localName === 'foreignObject' ||
      localName === 'use';
  } else if (name === 'fill') {
    includeAttribute =
      localName !== 'animate' &&
      localName !== 'animateMotion' &&
      localName !== 'animateTransform' &&
      localName !== 'set';
  }
  var found = elementRaw(element, name, includeAttribute);
  if (found === null && name === 'font-family') {
    var fontNode: Element | null = element;
    while (fontNode !== null && fontNode !== undefined && fontNode.nodeType === 1) {
      var fontFound = elementRaw(fontNode, 'font', fontNode.namespaceURI === SVG_NS);
      if (fontFound !== null) {
        var fontText = String(fontFound.raw).trim();
        var familyMatch =
          /(?:^|\s)(?:[0-9.]+(?:px|pt|pc|cm|mm|in|em|rem|%))(?:\s*\/\s*[^\s]+)?\s+([\s\S]+)$/i.exec(
            fontText,
          );
        if (familyMatch !== null) return familyMatch[1]!.trim();
      }
      fontNode = parentElementOf(fontNode);
    }
  }
  if (
    found === null &&
    name === 'cursor' &&
    (localName === 'a' || localName === 'area') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('href')
  ) {
    return 'pointer';
  }
  if (found !== null) {
    var text = String(found.raw).trim();
    var lower = text.toLowerCase();
    if (lower === 'inherit') {
      var inheritParent = parentElementOf(element);
      return inheritParent === null
        ? def.initial
        : specifiedSvgValue(inheritParent, name, depth + 1);
    }
    if (lower === 'initial' || lower === 'revert') return def.initial;
    if (lower === 'unset') {
      if (!def.inherited) return def.initial;
      var unsetParent = parentElementOf(element);
      return unsetParent === null ? def.initial : specifiedSvgValue(unsetParent, name, depth + 1);
    }
    var mode =
      found.source === 'attr' || (found.source === 'animation' && (def.kind === 'd' || def.geom))
        ? 'attribute'
        : 'specified';
    var normalized;
    if (name === 'width' || name === 'height') {
      if (/^(?:calc|min|max|clamp)\(/i.test(text) && text.charAt(text.length - 1) === ')') {
        var sizeKind = mathValueKind(text);
        normalized =
          sizeKind === 'length' || sizeKind === 'percentage' || sizeKind === 'mixed'
            ? canonicalMathValue(text)
            : null;
      } else {
        normalized = normalizeLength(def, text, mode, { fontSize: 16 });
      }
    } else if (name === 'filter' && /^[a-z-]+\(/i.test(text)) {
      normalized = text;
    } else {
      if (name === 'path-length' && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) {
        text += 'px';
      }
      normalized = normalizeSvgSpecified(name, text, mode);
    }
    if (normalized !== null) return normalized;
  }
  if (def.inherited) {
    var inheritedParent = parentElementOf(element);
    if (inheritedParent !== null) {
      return specifiedSvgValue(inheritedParent, name, depth + 1);
    }
  }
  return def.initial;
}
