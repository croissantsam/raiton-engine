import { host as zipHost } from 'zip:host';
import { COLOR_NAMES } from './state';
import { calcExpression, fmtComputedNumber, fmtNum, normalizeLength } from './normalize-length';
import { evaluateLengthText, evaluateMathNumberText } from './zoom-value';
import { normalizeSvgSpecified, parseTransformList } from './normalize-svg';
import type { StyleCtx } from './state';
import { normalizeAlpha, normalizeDasharray } from './normalize-color';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import {
  inNonRenderedSvg,
  sizingDefFor,
  sizingResolved,
  specifiedSvgValue,
  svgViewportSize,
} from './computed-values-svg';
import { absolutizeUrlValue } from './computed-values-urls';
import { computeBorderSpacing } from './border-spacing';

export function computedSvgValue(
  name: string,
  specified: string,
  element: Element,
  ctx: {
    resolvePercent?: boolean;
    fontSize?: number;
    rootFontSize?: number;
    viewport?: { width: number; height: number };
  },
  colorValue: string,
): string {
  var styleCtx: StyleCtx = { fontSize: ctx.fontSize ?? 16 };
  if (name === 'baseline-shift') {
    var baselineShiftLower = specified.trim().toLowerCase();
    if (
      baselineShiftLower === 'sub' ||
      baselineShiftLower === 'super' ||
      baselineShiftLower === 'bottom' ||
      baselineShiftLower === 'center' ||
      baselineShiftLower === 'top'
    ) {
      return baselineShiftLower;
    }
    var baselineShiftLength = normalizeLength(
      { kind: 'length', initial: '0px', allowPercent: true, allowUnitlessZero: true },
      specified,
      'computed',
      {
        fontSize: styleCtx.fontSize,
        rootFontSize: styleCtx.rootFontSize,
        viewport: styleCtx.viewport,
      },
    );
    return baselineShiftLength === null ? specified : baselineShiftLength;
  }
  if (ctx.rootFontSize !== undefined) styleCtx.rootFontSize = ctx.rootFontSize;
  if (ctx.viewport !== undefined) styleCtx.viewport = ctx.viewport;
  if (ctx.resolvePercent !== undefined) styleCtx.resolvePercent = ctx.resolvePercent;
  if (name === 'baseline-source') return 'auto';
  if (name === 'scale') {
    var scaleText = specified.trim();
    if (scaleText.toLowerCase() !== 'none') {
      var computedScale = evaluateMathNumberText(scaleText, styleCtx, element, true);
      if (computedScale !== null && !isFinite(computedScale)) {
        return fmtComputedNumber(computedScale);
      }
    }
    return specified;
  }
  var def = sizingDefFor(element, name);
  if (def.kind === 'transform') {
    return parseTransformList(specified, 'computed') || 'none';
  }
  if (def.kind === 'd') {
    if (specified === 'none' || specified === '') return 'none';
    var pathText = specified;
    var wrapped = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(specified);
    if (wrapped !== null) pathText = wrapped[1]!;
    var formatted =
      typeof zipHost.__zipSvgPathAbsoluteString === 'function'
        ? (zipHost.__zipSvgPathAbsoluteString(pathText) as string | null)
        : null;
    if (formatted === null || formatted === undefined || formatted === '') return 'none';
    return 'path("' + formatted.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
  }
  if (def.kind === 'length') {
    if (sizingResolved(element, name) && inNonRenderedSvg(element)) return 'auto';
    if (specified === 'auto' && sizingResolved(element, name)) {
      return ctx.resolvePercent ? '0px' : 'auto';
    }
    if (/^(?:calc|min|max|clamp)\(/i.test(specified)) {
      var computedLength = evaluateLengthText(specified, styleCtx, element);
      if (computedLength !== null && !isFinite(computedLength)) {
        return fmtComputedNumber(computedLength) + 'px';
      }
    }
    return normalizeLength(def, specified, 'computed', styleCtx) as string;
  }
  if (def.kind === 'alpha') {
    var alphaText = specified.trim();
    if (
      /^(?:calc|abs|sign|round|mod|rem|min|max|clamp|exp|log|pow|sqrt|hypot|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(
        alphaText,
      ) &&
      alphaText.charAt(alphaText.length - 1) === ')'
    ) {
      var alphaMath = evaluateMathNumberText(alphaText, styleCtx, null, true);
      if (alphaMath !== null) {
        if (isNaN(alphaMath)) return '0';
        return fmtNum(Math.min(1, Math.max(0, alphaMath)));
      }
      var alphaCalc = calcExpression(alphaText.slice(5, -1), true, styleCtx);
      var alphaNumber: number | null = null;
      if (alphaCalc !== null) {
        if (!alphaCalc.length) alphaNumber = alphaCalc.num!;
        else if (alphaCalc.px === 0 && alphaCalc.pct !== 0) alphaNumber = alphaCalc.pct! / 100;
      }
      if (alphaNumber !== null && isFinite(alphaNumber)) {
        return fmtNum(Math.min(1, Math.max(0, alphaNumber)));
      }
    }
    return normalizeAlpha(specified, 'computed') as string;
  }
  if (def.kind === 'spacing') {
    if (name === 'border-spacing') return computeBorderSpacing(specified, styleCtx, element);
    return normalizeSvgSpecified(name, specified, 'computed') as string;
  }
  if (def.kind === 'dasharray')
    return normalizeDasharray(specified, 'computed', styleCtx) as string;
  if (def.kind === 'paint') {
    var paint = specified === 'currentcolor' ? colorValue : specified;
    if (COLOR_NAMES[paint] !== undefined) return COLOR_NAMES[paint]!;
    return absolutizeUrlValue(paint, element);
  }
  if (def.kind === 'color') {
    if (specified === 'currentcolor') return colorValue;
    if (specified === 'transparent') return 'rgba(0, 0, 0, 0)';
    if (COLOR_NAMES[specified] !== undefined) return COLOR_NAMES[specified];
    return specified;
  }
  if (def.kind === 'marker') return absolutizeUrlValue(specified, element);
  return specified;
}
