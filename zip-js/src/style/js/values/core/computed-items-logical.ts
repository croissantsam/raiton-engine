import { find, put } from './properties';
import { computedFallbackValue } from './computed-items-fallback';
import type { StyleItem } from './computed-values-types';

export function resolveLogicalSizes(items: StyleItem[], element: Element): boolean {
  var wmPosition = find(items, 'writing-mode');
  var wm =
    wmPosition === -1
      ? computedFallbackValue(element, 'writing-mode')
      : String(items[wmPosition]!.value);
  wm = wm.trim().toLowerCase();
  var vertical =
    wm === 'vertical-rl' || wm === 'vertical-lr' || wm === 'sideways-rl' || wm === 'sideways-lr';
  var pairs: Array<[string, string, string]> = [
    ['inline-size', 'width', vertical ? 'height' : 'width'],
    ['block-size', 'height', vertical ? 'width' : 'height'],
    ['min-inline-size', 'min-width', vertical ? 'min-height' : 'min-width'],
    ['min-block-size', 'min-height', vertical ? 'min-width' : 'min-height'],
    ['max-inline-size', 'max-width', vertical ? 'max-height' : 'max-width'],
    ['max-block-size', 'max-height', vertical ? 'max-width' : 'max-height'],
  ];
  var mapped = false;
  for (var pair = 0; pair < pairs.length; pair++) {
    var logicalName = pairs[pair]![0]!;
    var physicalName = pairs[pair]![2]!;
    var logicalPosition = find(items, logicalName);
    if (logicalPosition === -1) continue;
    mapped = true;
    if (find(items, physicalName) === -1) {
      put(items, physicalName, items[logicalPosition]!.value, items[logicalPosition]!.important);
    }
  }
  var overscrollPairs: Array<[string, string]> = [
    [
      'overscroll-behavior-inline',
      vertical ? 'overscroll-behavior-y' : 'overscroll-behavior-x',
    ],
    [
      'overscroll-behavior-block',
      vertical ? 'overscroll-behavior-x' : 'overscroll-behavior-y',
    ],
  ];
  for (var osPair = 0; osPair < overscrollPairs.length; osPair++) {
    var osLogical = overscrollPairs[osPair]![0]!;
    var osPhysical = overscrollPairs[osPair]![1]!;
    var osLogicalPosition = find(items, osLogical);
    if (osLogicalPosition === -1) continue;
    if (find(items, osPhysical) === -1) {
      put(items, osPhysical, items[osLogicalPosition]!.value, items[osLogicalPosition]!.important);
    }
  }
  return mapped;
}

function pixelExtent(value: string): number | null {
  var trimmed = String(value).trim();
  if (trimmed === '0') return 0;
  var match = /^(-?[0-9]*\.?[0-9]+)px$/i.exec(trimmed);
  return match === null ? null : Number(match[1]);
}

export function clampSize(
  items: StyleItem[],
  sizeName: string,
  minName: string,
  maxName: string,
): void {
  var position = find(items, sizeName);
  if (position === -1) return;
  var value = pixelExtent(items[position]!.value);
  if (value === null) return;
  var maxPosition = find(items, maxName);
  var minPosition = find(items, minName);
  var maximum = maxPosition === -1 ? null : pixelExtent(items[maxPosition]!.value);
  var minimum = minPosition === -1 ? null : pixelExtent(items[minPosition]!.value);
  var result = value;
  if (maximum !== null) result = Math.min(result, maximum);
  if (minimum !== null) result = Math.max(result, minimum);
  if (result !== value) items[position]!.value = result + 'px';
}
