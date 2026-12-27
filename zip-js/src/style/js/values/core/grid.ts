// Parsing, serialization and computed values of the CSS Grid placement and
// auto-track properties. Track templates live in the layout engine; this
// module covers the values the style engine must validate on its own:
// `grid-auto-flow`, `grid-template-areas`, `grid-auto-columns`,
// `grid-auto-rows`, the four placement longhands and the `grid-row`,
// `grid-column` and `grid-area` shorthands.

import type { StyleCtx } from './state';
import type { StyleItem } from './computed-values';
import { WIDE, splitGridTokens } from './grid-tokens';
import { computeSubgridValue, parseTrackList } from './grid-tracks';
import { evaluateLengthText } from './zoom-value';
import { fmtComputedNumber } from './normalize-length';
import { parentComputedValue } from './computed-items-lookup';

var LONGHANDS = [
  'grid-auto-columns',
  'grid-auto-rows',
  'grid-auto-flow',
  'grid-column-end',
  'grid-column-start',
  'grid-row-end',
  'grid-row-start',
  'grid-template-areas',
  'grid-template-columns',
  'grid-template-rows',
  'grid-lanes-direction',
  'grid-lanes-pack',
];

export var GRID_LONGHANDS = LONGHANDS;
export var GRID_SHORTHANDS = [
  'grid-row',
  'grid-column',
  'grid-area',
  'grid-template',
  'grid',
  'grid-lanes',
];

export function isGridLonghand(name: string): boolean {
  return LONGHANDS.indexOf(name) !== -1;
}

export function isGridShorthand(name: string): boolean {
  return GRID_SHORTHANDS.indexOf(name) !== -1;
}

export { prepareGridValue } from './grid-tracks';
export { expandGridShorthand, gridShorthandValue } from './grid-shorthands';

// Resolves the computed `<track-size>` lengths of the auto tracks against the
// element font size.
export function computeGridTracks(items: StyleItem[], ctx: StyleCtx, element?: Element): void {
  var flexCtx = {
    fontSize: ctx.fontSize ?? 16,
    rootFontSize: ctx.rootFontSize ?? 16,
    lineHeight: ctx.lineHeight ?? (ctx.fontSize ?? 16) * 1.2,
    rootLineHeight: ctx.rootLineHeight ?? (ctx.rootFontSize ?? 16) * 1.2,
    viewport: ctx.viewport ?? {
      width: globalThis.innerWidth || 1024,
      height: globalThis.innerHeight || 768,
    },
  };
  for (var index = 0; index < items.length; index++) {
    var item = items[index]!;
    if (item.name !== 'grid-auto-columns' && item.name !== 'grid-auto-rows') continue;
    var raw = String(item.value).trim();
    if (WIDE.test(raw.toLowerCase()) || /var\(|env\(|attr\(/i.test(raw)) continue;
    var computed = parseTrackList(raw, 'computed', ctx);
    if (computed !== null) item.value = computed;
  }
  for (var templateCalcIndex = 0; templateCalcIndex < items.length; templateCalcIndex++) {
    var templateCalcItem = items[templateCalcIndex]!;
    if (
      templateCalcItem.name !== 'grid-template-columns' &&
      templateCalcItem.name !== 'grid-template-rows'
    )
      continue;
    var templateCalcRaw = String(templateCalcItem.value).trim();
    if (!/calc\(/i.test(templateCalcRaw) || templateCalcRaw.indexOf('%') !== -1) continue;
    if (/^subgrid(?:\s|$)/i.test(templateCalcRaw)) continue;
    var calcTokens = splitGridTokens(templateCalcRaw);
    var calcOut: string[] = [];
    var calcChanged = false;
    for (var calcIndex = 0; calcIndex < calcTokens.length; calcIndex++) {
      var calcToken = calcTokens[calcIndex]!;
      if (/^(?:calc|min|max|clamp)\(/i.test(calcToken) && element !== undefined) {
        var calcPx = evaluateLengthText(calcToken, flexCtx, element);
        if (calcPx !== null) {
          calcOut.push(fmtComputedNumber(calcPx) + 'px');
          calcChanged = true;
          continue;
        }
      }
      calcOut.push(calcToken);
    }
    if (calcChanged) templateCalcItem.value = calcOut.join(' ');
  }
  if (element === undefined) return;
  var rowPosition = -1;
  var columnPosition = -1;
  for (var templateIndex = 0; templateIndex < items.length; templateIndex++) {
    if (items[templateIndex]!.name === 'grid-template-rows') rowPosition = templateIndex;
    if (items[templateIndex]!.name === 'grid-template-columns') columnPosition = templateIndex;
  }
  var rowRaw = rowPosition === -1 ? 'none' : String(items[rowPosition]!.value).trim();
  var columnRaw = columnPosition === -1 ? 'none' : String(items[columnPosition]!.value).trim();
  if (!/^subgrid(?:\s|$)/i.test(rowRaw) && !/^subgrid(?:\s|$)/i.test(columnRaw)) return;
  var parentDisplay = (parentComputedValue(element, 'display') ?? '').trim().toLowerCase();
  if (parentDisplay.indexOf('grid-lanes') !== 0) return;
  var parentColumns = (parentComputedValue(element, 'grid-template-columns') ?? 'none').trim();
  var lanesAxis =
    parentColumns.toLowerCase() !== 'none' && parentColumns !== '' ? 'columns' : 'rows';
  var axes: Array<[string, number, number]> = [
    ['rows', rowPosition, 0],
    ['columns', columnPosition, 0],
  ];
  for (var axisIndex = 0; axisIndex < axes.length; axisIndex++) {
    var axis = axes[axisIndex]!;
    var position = axis[1]!;
    if (position === -1) continue;
    var current = String(items[position]!.value).trim();
    if (!/^subgrid(?:\s|$)/i.test(current)) continue;
    if (axis[0]! !== lanesAxis) {
      items[position]!.value = 'none';
      continue;
    }
    var startName = 'grid-' + (axis[0] === 'rows' ? 'row' : 'column') + '-start';
    var endName = 'grid-' + (axis[0] === 'rows' ? 'row' : 'column') + '-end';
    var span = 1;
    for (var placementIndex = 0; placementIndex < items.length; placementIndex++) {
      var placementName = items[placementIndex]!.name;
      if (placementName !== startName && placementName !== endName) continue;
      var match = /^span\s+([0-9]+)$/i.exec(String(items[placementIndex]!.value).trim());
      if (match !== null) {
        var parsedSpan = parseInt(match[1]!, 10);
        if (isFinite(parsedSpan) && parsedSpan > span) span = parsedSpan;
      }
    }
    var lineCount = span + 1;
    var resolved = computeSubgridValue(current, lineCount);
    if (resolved !== null) items[position]!.value = resolved;
  }
}
