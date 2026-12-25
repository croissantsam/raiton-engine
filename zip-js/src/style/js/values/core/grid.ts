// Parsing, serialization and computed values of the CSS Grid placement and
// auto-track properties. Track templates live in the layout engine; this
// module covers the values the style engine must validate on its own:
// `grid-auto-flow`, `grid-template-areas`, `grid-auto-columns`,
// `grid-auto-rows`, the four placement longhands and the `grid-row`,
// `grid-column` and `grid-area` shorthands.

import type { StyleCtx } from './state';
import type { StyleItem } from './computed-values';
import { WIDE } from './grid-tokens';
import { parseTrackList } from './grid-tracks';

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
];

export var GRID_LONGHANDS = LONGHANDS;
export var GRID_SHORTHANDS = ['grid-row', 'grid-column', 'grid-area', 'grid-template', 'grid'];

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
export function computeGridTracks(items: StyleItem[], ctx: StyleCtx): void {
  for (var index = 0; index < items.length; index++) {
    var item = items[index]!;
    if (item.name !== 'grid-auto-columns' && item.name !== 'grid-auto-rows') continue;
    var raw = String(item.value).trim();
    if (WIDE.test(raw.toLowerCase()) || /var\(|env\(|attr\(/i.test(raw)) continue;
    var computed = parseTrackList(raw, 'computed', ctx);
    if (computed !== null) item.value = computed;
  }
}
