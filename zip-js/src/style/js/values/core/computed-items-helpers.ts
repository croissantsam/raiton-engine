import type { SvgDef } from './state';
import { SVG_NS } from './state';
import { calcExpression, fmtNum, normalizeLength } from './normalize-length';
import { evaluateCalcLength } from './zoom-value';
import { computedBackgroundColor } from './computed-values';

var FLEX_BASIS_COMPUTED_DEF = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
  initial: 'auto',
} as unknown as SvgDef;

// Computes one `flex-basis` length or percentage, including the calc() forms
// whose zero percentage stays written when a length term is present.
function computeFlexBasisLength(
  text: string,
  ctx: {
    fontSize: number;
    rootFontSize: number;
    viewport: { width: number; height: number };
    resolvePercent: boolean;
  },
  element?: Element | null,
): string | null {
  var lower = text.toLowerCase();
  if (lower.slice(0, 5) === 'calc(' && text.charAt(text.length - 1) === ')') {
    var value = calcExpression(text.slice(5, -1), true, ctx);
    if (value === null || !value.length) {
      var lengthValue = evaluateCalcLength(text, ctx, element);
      if (lengthValue === null) return null;
      return fmtNum(Math.max(0, lengthValue)) + 'px';
    }
    var px = value.px!;
    var pct = value.pct!;
    if (px < 0) px = 0;
    if (pct < 0) pct = 0;
    var hasPercent = text.indexOf('%') !== -1;
    if (pct !== 0 && px !== 0) return 'calc(' + fmtNum(pct) + '% + ' + fmtNum(px) + 'px)';
    if (pct !== 0) return fmtNum(pct) + '%';
    if (hasPercent) return 'calc(0% + ' + fmtNum(px) + 'px)';
    return fmtNum(px) + 'px';
  }
  return normalizeLength(FLEX_BASIS_COMPUTED_DEF, text, 'computed', ctx);
}

export function normalizeFlexBasisComputed(
  raw: string,
  ctx: { fontSize: number; rootFontSize: number; viewport: { width: number; height: number } },
  element?: Element | null,
): string | null {
  var text = raw.trim();
  var lower = text.toLowerCase();
  if (text === '') return null;
  if (
    lower === 'auto' ||
    lower === 'content' ||
    lower === 'min-content' ||
    lower === 'max-content' ||
    lower === 'fit-content' ||
    lower === 'stretch'
  ) {
    return lower;
  }
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  var basisCtx = {
    fontSize: ctx.fontSize,
    rootFontSize: ctx.rootFontSize,
    viewport: ctx.viewport,
    resolvePercent: false,
  };
  var fn = /^(fit-content|stretch)\(([\s\S]*)\)$/i.exec(text);
  if (fn !== null) {
    var inner = fn[2]!.trim();
    var computedInner = computeFlexBasisLength(inner, basisCtx, element);
    return computedInner === null ? null : fn[1]!.toLowerCase() + '(' + computedInner + ')';
  }
  return computeFlexBasisLength(text, basisCtx, element);
}

export var WIDE_COMPUTED_LOWER: Record<string, boolean> = {
  inherit: true,
  initial: true,
  unset: true,
  revert: true,
  'revert-layer': true,
};

export function backgroundShorthandColor(raw: unknown): string | null {
  var text = String(raw).trim();
  if (text === '') return null;
  var lower = text.toLowerCase();
  if (lower === 'inherit' || lower === 'initial' || lower === 'unset' || lower === 'revert') {
    return null;
  }
  var direct = computedBackgroundColor(text);
  if (direct !== null) return direct;
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (depth === 0 && /\s/.test(ch)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') tokens.push(current);
  for (var at = 0; at < tokens.length; at++) {
    var color = computedBackgroundColor(tokens[at]!);
    if (color !== null) return color;
  }
  return 'rgba(0, 0, 0, 0)';
}

export function systemLanguageMatches(element: Element): boolean {
  var raw: string | null =
    typeof element.getAttribute === 'function' ? element.getAttribute('systemLanguage') : null;
  if (raw === null || raw === undefined) return true;
  var value = String(raw).trim();
  if (value === '') return false;
  var ranges: string[] = [];
  if (globalThis.navigator) {
    if (globalThis.navigator.languages && globalThis.navigator.languages.length) {
      for (var i = 0; i < globalThis.navigator.languages.length; i++) {
        if (typeof globalThis.navigator.languages[i] === 'string') {
          ranges.push(globalThis.navigator.languages[i]!);
        }
      }
    }
    if (ranges.length === 0 && typeof globalThis.navigator.language === 'string') {
      ranges.push(globalThis.navigator.language);
    }
  }
  if (ranges.length === 0) ranges.push('en-US');
  var tags = value.split(',');
  for (var t = 0; t < tags.length; t++) {
    var tag = tags[t]!.trim().toLowerCase();
    if (tag === '') continue;
    for (var r = 0; r < ranges.length; r++) {
      var range = String(ranges[r]).trim().toLowerCase();
      if (range === '') continue;
      if (tag === range || tag.indexOf(range + '-') === 0 || range.indexOf(tag + '-') === 0)
        return true;
    }
  }
  return false;
}

export function switchActiveChild(switchElement: Element): Element | null {
  var children = switchElement.children;
  if (children === null || children === undefined) return null;
  for (var i = 0; i < children.length; i++) {
    var child = children[i];
    if (child!.namespaceURI !== SVG_NS) continue;
    if (systemLanguageMatches(child!)) return child!;
  }
  return null;
}

export function conditionalAllowed(element: Element): boolean {
  var node: Element | null = element;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    if (node.namespaceURI === SVG_NS) {
      if (!systemLanguageMatches(node)) return false;
      var parent: Element | null = node.parentNode as Element | null;
      if (
        parent !== null &&
        parent !== undefined &&
        parent.nodeType === 1 &&
        parent.namespaceURI === SVG_NS &&
        parent.localName === 'switch'
      ) {
        if (switchActiveChild(parent) !== node) return false;
      }
    }
    node = node.parentNode as Element | null;
    depth++;
  }
  return true;
}
