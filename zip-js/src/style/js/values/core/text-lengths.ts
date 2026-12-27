// Computed values of the text lengths under the element's font size and
// inherited line height: `line-height`, `text-indent`, `word-spacing`,
// `letter-spacing` and `tab-size`. `lh` and `rlh` read the element and root
// line heights; `inherit` and `initial` resolve through `parentValue`.

import { calcExpression, fmtNum, normalizeLength } from './normalize-length';
import { evaluateLengthText, evaluateMathNumberText } from './zoom-value';
import { splitValueTokens } from './env';
import { computedMathValue, mathValueKind } from './math-canonical';
import { find, put } from './properties';
import type { SvgDef } from './state';
import { lineHeightPx } from './computed-values';
import type { StyleItem } from './computed-values';

export function pxValue(value: string | null): number | null {
  if (value === null) return null;
  var match = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
  return match === null ? null : Number(match[1]);
}

function lineHeightCalcPx(
  raw: string,
  fontSize: number,
  ctx: {
    fontSize: number;
    rootFontSize: number;
    lineHeight: number;
    rootLineHeight: number;
    viewport: { width: number; height: number };
    resolvePercent: boolean;
  },
  element: Element | null,
): number | null {
  var kind = mathValueKind(raw);
  if (kind === 'number' && /^calc\(/i.test(raw)) {
    var body = raw.slice(5, -1);
    var scaled = evaluateLengthText('calc((' + body + ') * 1px)', ctx, element);
    return scaled === null ? null : scaled * fontSize;
  }
  var transformed = raw.replace(
    /([+-]?(?:\d+(?:\.\d+)?|\.\d+))%/g,
    function (_match, numberText: string) {
      return fmtNum((Number(numberText) * fontSize) / 100) + 'px';
    },
  );
  return evaluateLengthText(transformed, ctx, element);
}

export function computedTextLengths(
  items: StyleItem[],
  fontSize: number,
  rootFontSize: number,
  parentValue: (name: string) => string | null,
  rootLineHeight: number,
  element: Element | null = null,
): void {
  var textCtx = {
    fontSize: fontSize,
    rootFontSize: rootFontSize,
    lineHeight: pxValue(parentValue('line-height')) ?? fontSize * 1.2,
    rootLineHeight: rootLineHeight,
    viewport: {
      width: globalThis.innerWidth || 1024,
      height: globalThis.innerHeight || 768,
    },
    resolvePercent: false,
  };
  function resolved(raw: string | null, name: string, initial: string): string | null {
    if (raw === null) {
      var inheritedValue = parentValue(name);
      return inheritedValue === null ? initial : inheritedValue;
    }
    var lower = raw.trim().toLowerCase();
    if (lower === 'inherit' || lower === 'unset') {
      return parentValue(name) ?? initial;
    }
    if (lower === 'initial' || lower === 'revert' || lower === 'revert-layer') return initial;
    return raw;
  }
  var linePosition = find(items, 'line-height');
  var lineRaw = resolved(
    linePosition === -1 ? null : items[linePosition]!.value,
    'line-height',
    'normal',
  );
  if (lineRaw !== null) {
    var lowerLine = lineRaw.trim().toLowerCase();
    if (lowerLine === 'normal') {
      put(items, 'line-height', 'normal', false);
    } else {
      var linePx = lineHeightPx(lineRaw, fontSize, textCtx.lineHeight, textCtx.rootLineHeight);
      if (linePx !== null) put(items, 'line-height', fmtNum(linePx) + 'px', false);
      else if (/^(?:calc|min|max|clamp)\(/i.test(lowerLine)) {
        var lineCalc = lineHeightCalcPx(lowerLine, fontSize, textCtx, element);
        if (lineCalc !== null) {
          if (lineCalc < 0) lineCalc = 0;
          put(items, 'line-height', fmtNum(lineCalc) + 'px', false);
        }
      } else if (/^[+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(lowerLine)) {
        put(items, 'line-height', fmtNum(Number(lowerLine)), false);
      }
    }
  }
  var ownLinePosition = find(items, 'line-height');
  var ownLinePx = ownLinePosition === -1 ? null : pxValue(items[ownLinePosition]!.value);
  if (ownLinePx !== null) textCtx.lineHeight = ownLinePx;
  var textLengthNames: Array<{ name: string; initial: string; allowNormal: boolean }> = [
    { name: 'word-spacing', initial: '0px', allowNormal: true },
    { name: 'letter-spacing', initial: 'normal', allowNormal: true },
  ];
  for (var tl = 0; tl < textLengthNames.length; tl++) {
    var entry = textLengthNames[tl]!;
    var position = find(items, entry.name);
    var rawLength = resolved(
      position === -1 ? null : items[position]!.value,
      entry.name,
      entry.initial,
    );
    if (rawLength === null) continue;
    var lowerLength = rawLength.trim().toLowerCase();
    if (lowerLength === 'normal' && entry.allowNormal) {
      put(items, entry.name, entry.name === 'word-spacing' ? '0px' : 'normal', false);
      continue;
    }
    if (/^[a-z-]+\(/i.test(rawLength.trim())) {
      var foldedMath = computedMathValue(rawLength.trim(), {
        fontSize: textCtx.fontSize,
        rootFontSize: textCtx.rootFontSize,
        lineHeight: textCtx.lineHeight,
        rootLineHeight: textCtx.rootLineHeight,
      });
      if (foldedMath !== null) {
        put(items, entry.name, foldedMath, false);
        continue;
      }
    }
    var def: SvgDef = {
      kind: 'length',
      initial: entry.initial,
      allowUnitlessZero: true,
      allowPercent: false,
    };
    var normalizedLength = normalizeLength(def, rawLength, 'computed', textCtx);
    if (normalizedLength !== null) {
      if (entry.name === 'letter-spacing' && normalizedLength === '0px') {
        put(items, entry.name, 'normal', false);
      } else {
        put(items, entry.name, normalizedLength, false);
      }
    }
  }
  var indentPosition = find(items, 'text-indent');
  var indentRaw = resolved(
    indentPosition === -1 ? null : items[indentPosition]!.value,
    'text-indent',
    '0px',
  );
  if (indentRaw !== null) {
    var indentTokens = splitValueTokens(indentRaw.trim());
    var indentLength: string | null = null;
    var indentHanging = false;
    var indentEachLine = false;
    for (var it = 0; it < indentTokens.length; it++) {
      var indentToken = indentTokens[it]!;
      var indentLower = indentToken.toLowerCase();
      if (indentLower === 'hanging') {
        indentHanging = true;
        continue;
      }
      if (indentLower === 'each-line') {
        indentEachLine = true;
        continue;
      }
      if (indentLength === null) indentLength = indentToken;
    }
    if (indentLength !== null) {
      var indentNormalized = normalizeLength(
        {
          kind: 'length',
          initial: '0px',
          allowUnitlessZero: true,
          allowPercent: true,
        },
        indentLength,
        'computed',
        textCtx,
      );
      if (indentNormalized !== null) {
        var indentOut = indentNormalized;
        if (indentHanging) indentOut += ' hanging';
        if (indentEachLine) indentOut += ' each-line';
        put(items, 'text-indent', indentOut, false);
      }
    }
  }
  var tabPosition = find(items, 'tab-size');
  if (tabPosition !== -1) {
    var tabRaw = resolved(items[tabPosition]!.value, 'tab-size', '8');
    if (tabRaw !== null) {
      var lowerTab = tabRaw.trim().toLowerCase();
      if (/^[+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(lowerTab)) {
        put(items, 'tab-size', fmtNum(Number(lowerTab)), false);
      } else if (mathValueKind(tabRaw.trim()) !== null) {
        var tabMathKind = mathValueKind(tabRaw.trim());
        if (tabMathKind === 'number') {
          var tabNumber = evaluateMathNumberText(tabRaw.trim(), textCtx, element, false);
          if (tabNumber !== null) {
            put(items, 'tab-size', fmtNum(Math.max(0, tabNumber)), false);
          }
        } else if (tabMathKind === 'length') {
          var tabPx = evaluateLengthText(tabRaw.trim(), textCtx, element);
          if (tabPx !== null) {
            put(items, 'tab-size', fmtNum(Math.max(0, tabPx)) + 'px', false);
          }
        }
      } else {
        var tabLength = normalizeLength(
          { kind: 'length', initial: '8', allowUnitlessZero: true },
          tabRaw,
          'computed',
          textCtx,
        );
        if (tabLength !== null) put(items, 'tab-size', tabLength, false);
      }
    }
  }
}
