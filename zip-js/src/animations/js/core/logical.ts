// Logical property mapping and keyframe value helpers for animations.

import { host as zipHost } from 'zip:host';
import { computedBaseValue } from './state';
import { expandShorthand, shorthandLonghands } from '../../../style/js/values/core/shorthands';
import { customPropertyValue } from '../../../style/js/values/core/trees';

interface LogicalStyleContext {
  writingMode: string;
  direction: string;
}

function styleContext(): LogicalStyleContext | null {
  var context = (zipHost as unknown as { __zipAnimationLogicalContext?: unknown })
    .__zipAnimationLogicalContext;
  if (
    context !== null &&
    context !== undefined &&
    typeof context === 'object' &&
    typeof (context as LogicalStyleContext).writingMode === 'string' &&
    typeof (context as LogicalStyleContext).direction === 'string'
  ) {
    return context as LogicalStyleContext;
  }
  return null;
}

function writingModeOf(element: unknown): string {
  var context = styleContext();
  if (context !== null) return context.writingMode.trim().toLowerCase();
  var value = computedBaseValue(element as never, 'writing-mode');
  return (value || 'horizontal-tb').trim().toLowerCase();
}

function directionOf(element: unknown): string {
  var context = styleContext();
  if (context !== null) return context.direction.trim().toLowerCase();
  var value = computedBaseValue(element as never, 'direction');
  return (value || 'ltr').trim().toLowerCase();
}

function physicalSide(
  blockStart: string,
  inlineStart: string,
  logical: string,
): string | null {
  if (logical === 'block-start') return blockStart;
  if (logical === 'block-end') {
    if (blockStart === 'top') return 'bottom';
    if (blockStart === 'bottom') return 'top';
    if (blockStart === 'left') return 'right';
    return 'left';
  }
  if (logical === 'inline-start') return inlineStart;
  if (logical === 'inline-end') {
    if (inlineStart === 'left') return 'right';
    if (inlineStart === 'right') return 'left';
    if (inlineStart === 'top') return 'bottom';
    return 'top';
  }
  return null;
}

export function physicalPropertyFor(element: unknown, rawName: string): string {
  var name = String(rawName || '').toLowerCase();
  var writingMode = writingModeOf(element);
  var direction = directionOf(element);
  var vertical =
    writingMode === 'vertical-rl' ||
    writingMode === 'vertical-lr' ||
    writingMode === 'sideways-rl' ||
    writingMode === 'sideways-lr';
  var inlineAxis = vertical ? 'height' : 'width';
  var blockAxis = vertical ? 'width' : 'height';
  if (name === 'block-size') return blockAxis;
  if (name === 'inline-size') return inlineAxis;
  if (name === 'min-block-size') return 'min-' + blockAxis;
  if (name === 'min-inline-size') return 'min-' + inlineAxis;
  if (name === 'max-block-size') return 'max-' + blockAxis;
  if (name === 'max-inline-size') return 'max-' + inlineAxis;
  if (name === 'overflow-block') return vertical ? 'overflow-x' : 'overflow-y';
  if (name === 'overflow-inline') return vertical ? 'overflow-y' : 'overflow-x';
  if (name === 'overscroll-behavior-block') {
    return vertical ? 'overscroll-behavior-x' : 'overscroll-behavior-y';
  }
  if (name === 'overscroll-behavior-inline') {
    return vertical ? 'overscroll-behavior-y' : 'overscroll-behavior-x';
  }
  var blockStart =
    writingMode === 'vertical-rl' || writingMode === 'sideways-rl'
      ? 'right'
      : writingMode === 'vertical-lr' || writingMode === 'sideways-lr'
        ? 'left'
        : writingMode === 'horizontal-bt'
          ? 'bottom'
          : 'top';
  var inlineStart = vertical
    ? direction === 'rtl'
      ? 'bottom'
      : 'top'
    : direction === 'rtl'
      ? 'right'
      : 'left';
  var sideMatch = /^(.*)-(block-start|block-end|inline-start|inline-end)(-.*)?$/.exec(name);
  if (sideMatch !== null) {
    var prefix = sideMatch[1]!;
    var side = physicalSide(blockStart, inlineStart, sideMatch[2]!);
    if (side !== null && /^(?:margin|padding|border|inset|scroll-margin|scroll-padding)$/.test(prefix)) {
      if (prefix === 'inset') return side + (sideMatch[3] || '');
      return prefix + '-' + side + (sideMatch[3] || '');
    }
  }
  var radiusMatch =
    /^border-(start|end)-(start|end)-radius$/.exec(name);
  if (radiusMatch !== null) {
    var first = radiusMatch[1] === 'start' ? blockStart : physicalSide(blockStart, inlineStart, 'block-end')!;
    var second =
      radiusMatch[2] === 'start' ? inlineStart : physicalSide(blockStart, inlineStart, 'inline-end')!;
    return 'border-' + first + '-' + second + '-radius';
  }
  if (name === 'border-block' || name === 'border-inline') return name;
  return name;
}

export function isLogicalAnimationProperty(name: string): boolean {
  var lower = String(name || '').toLowerCase();
  if (
    /^(?:min-|max-)?(?:block|inline)-size$/.test(lower) ||
    /^(?:overflow|overscroll-behavior)-(?:block|inline)$/.test(lower) ||
    /^(?:margin|padding|border|inset|scroll-margin|scroll-padding)-(?:block|inline)-(?:start|end)(?:-[a-z]+)?$/.test(
      lower,
    ) ||
    /^border-(?:start|end)-(?:start|end)-radius$/.test(lower)
  ) {
    return true;
  }
  return false;
}

export function expandAnimationValue(
  name: string,
  text: string,
): Array<[string, string]> | null {
  var expanded = expandShorthand(name, text);
  if (expanded !== null) return expanded;
  if (!/var\(/i.test(text)) return null;
  var longhands = shorthandLonghands(name);
  if (longhands === null || longhands.length <= 1) return null;
  return longhands.map(function (longhand): [string, string] {
    return [longhand, text];
  });
}

export function resolveAnimationVariables(element: unknown, rawValue: unknown): string {
  var value = String(rawValue);
  if (!/var\(/i.test(value)) return value;
  var pattern = /var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g;
  for (var pass = 0; pass < 8; pass++) {
    if (!/var\(/i.test(value)) break;
    var changed = false;
    value = value.replace(pattern, function (match: string, name: string, fallback?: string) {
      var resolved = computedBaseValue(element as never, name);
      if (resolved === '' && element && typeof element === 'object') {
        var custom = customPropertyValue(element as Element, name);
        if (custom !== null) resolved = custom.trim();
      }
      if (resolved !== '') {
        changed = true;
        return resolved;
      }
      if (fallback !== undefined) {
        changed = true;
        return fallback.trim();
      }
      return match;
    });
    if (!changed) break;
  }
  return value;
}

export function framePropertyValue(
  element: unknown,
  props: Record<string, unknown>,
  prop: string,
  priorities?: Record<string, number>,
): unknown {
  var found = false;
  var result: unknown;
  var bestPriority = -Infinity;
  for (var name in props) {
    if (physicalPropertyFor(element, name) !== prop) continue;
    var value = props[name];
    if (value === undefined || value === null) continue;
    if (priorities !== undefined) {
      var priority = priorities[name] === undefined ? 0 : priorities[name]!;
      if (found && priority < bestPriority) continue;
      bestPriority = priority;
    }
    found = true;
    result = value;
  }
  return found ? result : undefined;
}
