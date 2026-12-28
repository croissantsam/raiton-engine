import { SVG_NS } from './state';
import type { SvgDef } from './state';
import { fmtComputedNumber, normalizeLength } from './normalize-length';
import { evaluateLengthText } from './zoom-value';
import { find } from './properties';
import { clampSize, resolveLogicalSizes } from './computed-items-logical';
import { computedFallbackValue } from './computed-items-fallback';
import type { StyleItem } from './computed-values-types';

export function applyLogicalSizes(
  element: Element,
  items: StyleItem[],
  preFontSize: number,
  preRootFontSize: number,
): void {
  var logicalSizesMapped = element.namespaceURI !== SVG_NS && resolveLogicalSizes(items, element);
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml') {
    var htmlCtx = {
      fontSize: preFontSize,
      rootFontSize: preRootFontSize,
      viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
    };
    var htmlLengthDef = { kind: 'length', unitless: 'number' };
    var htmlLengths = ['width', 'height'];
    for (var hlIndex = 0; hlIndex < htmlLengths.length; hlIndex++) {
      var hlName = htmlLengths[hlIndex];
      var hlPos = find(items, hlName!);
      if (hlPos === -1) continue;
      var hlRaw = String(items[hlPos]!.value).trim();
      var hlMathValue = evaluateLengthText(hlRaw, htmlCtx, element);
      if (hlMathValue !== null && !isFinite(hlMathValue)) {
        items[hlPos]!.value = fmtComputedNumber(hlMathValue) + 'px';
        continue;
      }
      if (
        hlMathValue !== null &&
        isFinite(hlMathValue) &&
        /(?:cq[whib]|cqmin|cqmax)(?![a-z-])|(?:progress|clamp)\(/i.test(hlRaw)
      ) {
        items[hlPos]!.value = fmtComputedNumber(hlMathValue) + 'px';
        continue;
      }
      var hlNormalized = normalizeLength(
        htmlLengthDef as SvgDef,
        items[hlPos]!.value,
        'computed',
        htmlCtx,
      );
      if (hlNormalized !== null) items[hlPos]!.value = hlNormalized;
      else if (hlMathValue !== null) {
        items[hlPos]!.value = fmtComputedNumber(hlMathValue) + 'px';
      }
    }
  }
  if (logicalSizesMapped) {
    var displayPosition = find(items, 'display');
    var display = (
      displayPosition === -1
        ? computedFallbackValue(element, 'display')
        : String(items[displayPosition]!.value)
    )
      .trim()
      .toLowerCase();
    var writingPosition = find(items, 'writing-mode');
    var writing = (
      writingPosition === -1
        ? computedFallbackValue(element, 'writing-mode')
        : String(items[writingPosition]!.value)
    )
      .trim()
      .toLowerCase();
    var vertical =
      writing === 'vertical-rl' ||
      writing === 'vertical-lr' ||
      writing === 'sideways-rl' ||
      writing === 'sideways-lr';
    var tableCell = display === 'table-cell';
    // Table cells ignore min/max constraints on their block size, but keep
    // them on their inline size.
    if (!tableCell || !vertical) clampSize(items, 'width', 'min-width', 'max-width');
    if (!tableCell || vertical) clampSize(items, 'height', 'min-height', 'max-height');
  }
}
