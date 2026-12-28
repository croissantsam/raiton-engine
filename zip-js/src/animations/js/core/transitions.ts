import { host as zipHost } from 'zip:host';
import type { AttributeSetBridge, BasicElement, TransitionRecord } from './types';
import { LAST, TRANSITIONS, now, parseDeclarations, transitionPairs } from './state';
import { parseEasing, parseTime } from './timing';
import { interpolateValues } from './values';
import { physicalPropertyFor } from './logical';

// ----- CSS transitions --------------------------------------------------

export var DISCRETE_PROPERTIES: Record<string, boolean> = {
  'fill-rule': true,
  'clip-rule': true,
  'color-interpolation': true,
  'color-interpolation-filters': true,
  'stroke-linecap': true,
  'stroke-linejoin': true,
  'pointer-events': true,
  'text-anchor': true,
  'vector-effect': true,
  'dominant-baseline': true,
  'text-decoration-line': true,
  'text-decoration-style': true,
  'image-rendering': true,
  'shape-rendering': true,
  'text-rendering': true,
  'writing-mode': true,
  direction: true,
  'unicode-bidi': true,
  'white-space': true,
  'text-overflow': true,
  overflow: true,
  'mask-type': true,
  'alignment-baseline': true,
  'text-orientation': true,
  visibility: true,
  'paint-order': true,
  interactivity: true,
  'link-parameters': true,
  float: true,
  clear: true,
  'caption-side': true,
};

export function isDiscreteTransition(property: string, from: string, to: string): boolean {
  if (DISCRETE_PROPERTIES[property] === true) return true;
  if (property === 'text-size-adjust') {
    return (
      !/^\s*(?:\d+(?:\.\d*)?|\.\d+)%\s*$/.test(from) ||
      !/^\s*(?:\d+(?:\.\d*)?|\.\d+)%\s*$/.test(to)
    );
  }
  return false;
}

var TASK_SAMPLE_TIME: number | null = null;

function sampleTime(): number {
  if (TASK_SAMPLE_TIME === null) {
    TASK_SAMPLE_TIME = now();
    setTimeout(function () {
      TASK_SAMPLE_TIME = null;
    }, 0);
  }
  return TASK_SAMPLE_TIME;
}

export function sampleTransition(record: TransitionRecord, prop: string): string {
  var elapsed = sampleTime() - record.start;
  var fraction = record.duration > 0 ? (elapsed - record.delay) / record.duration : 1;
  if (fraction < 0) return record.from;
  if (fraction >= 1) return record.to;
  var progress = parseEasing(record.easing)(fraction);
  return interpolateValues(record.from, record.to, progress, prop);
}

export function transitionValue(element: BasicElement, prop: string): string | null {
  var list = TRANSITIONS.get(element);
  if (list !== undefined) {
    for (var i = list.length - 1; i >= 0; i--) {
      var raw = list[i]! as unknown as {
        property: string;
        cancelled?: boolean;
        removed?: boolean;
      };
      if (raw.cancelled === true || raw.removed === true) continue;
      var record = raw as unknown as TransitionRecord;
      if (
        record.property !== prop &&
        physicalPropertyFor(element, record.property) !== prop
      )
        continue;
      return sampleTransition(record, prop);
    }
  }
  var active = CSS_TRANSITIONS.get(element);
  if (active !== undefined) {
    var fallback: TransitionState | null = null;
    for (var n = active.length - 1; n >= 0; n--) {
      var activeRecord = active[n]!;
      if (activeRecord.cancelled || activeRecord.removed) continue;
      if (
        activeRecord.property !== prop &&
        physicalPropertyFor(element, activeRecord.property) !== prop
      )
        continue;
      if (activeRecord.property !== prop) {
        if (fallback === null) fallback = activeRecord;
        continue;
      }
      return sampleActiveTransition(activeRecord, prop);
    }
    if (fallback !== null) return sampleActiveTransition(fallback, prop);
  }
  return null;
}

function sampleActiveTransition(activeRecord: TransitionState, prop: string): string {
  var sampled = activeRecord as unknown as {
    _valueSampled?: boolean;
    _sampledProperty?: string;
    _sampledDirection?: string;
    _sampledWritingMode?: string;
  };
  if (sampled._valueSampled !== true || sampled._sampledProperty !== prop) {
    sampled._valueSampled = true;
    sampled._sampledProperty = prop;
    activeRecord.start = sampleTime();
  }
  var context = (
    zipHost as unknown as {
      __zipAnimationLogicalContext?: { writingMode?: string; direction?: string };
    }
  ).__zipAnimationLogicalContext;
  if (context !== undefined && context !== null) {
    if (typeof context.direction === 'string') {
      sampled._sampledDirection = context.direction.trim().toLowerCase();
    }
    if (typeof context.writingMode === 'string') {
      sampled._sampledWritingMode = context.writingMode.trim().toLowerCase();
    }
  }
  return sampleTransition(activeRecord, prop);
}

export function installTransitionHook() {
  var original = zipHost.__zipAttributeSet as unknown as AttributeSetBridge;
  if (typeof original !== 'function' || original.__zipAnimationHook === true) return;
  var wrapped = function (
    this: unknown,
    element: BasicElement | null | undefined,
    name: string,
    value: unknown,
  ) {
    if (name === 'style' && element && typeof element === 'object' && element.nodeType === 1) {
      try {
        var oldMap = parseDeclarations(element.getAttribute('style') || '');
        var newMap = parseDeclarations(String(value));
        var properties = (newMap['transition-property'] || oldMap['transition-property'] || '')
          .split(',')
          .map(function (item) {
            return item.trim();
          })
          .filter(function (item) {
            return item !== '';
          });
        var duration = parseTime(
          newMap['transition-duration'] || oldMap['transition-duration'] || '0s',
        );
        var delay = parseTime(newMap['transition-delay'] || oldMap['transition-delay'] || '0s');
        var easing =
          newMap['transition-timing-function'] || oldMap['transition-timing-function'] || 'ease';
        var behavior = newMap['transition-behavior'] || oldMap['transition-behavior'] || '';
        var allowDiscrete = behavior.indexOf('allow-discrete') !== -1;
        if (properties.length > 0 && duration > 0) {
          for (var prop in newMap) {
            if (prop.indexOf('transition-') === 0 || prop.indexOf('animation-') === 0) continue;
            if (oldMap[prop] === newMap[prop]) continue;
            if (properties.indexOf('all') === -1 && properties.indexOf(prop) === -1) continue;
            var last = LAST.get(element);
            var from = oldMap[prop];
            if (from === undefined && last !== undefined && last[prop] !== undefined) {
              from = last[prop];
            }
            if (from === undefined || from === '') continue;
            if (isDiscreteTransition(prop, from, newMap[prop]!) && !allowDiscrete) continue;
            var list = TRANSITIONS.get(element);
            if (list === undefined) {
              list = [];
              TRANSITIONS.set(element, list);
            }
            var pairs = transitionPairs(prop, from, newMap[prop]!);
            for (var pairIndex = 0; pairIndex < pairs.length; pairIndex++) {
              list.push({
                property: pairs[pairIndex]![0],
                from: pairs[pairIndex]![1],
                to: pairs[pairIndex]![2],
                start: now(),
                duration: duration,
                delay: delay,
                easing: easing,
              });
            }
          }
        }
      } catch (error) {}
    }
    return original.apply(this, arguments as unknown as unknown[]);
  };
  (wrapped as unknown as { __zipAnimationHook?: boolean }).__zipAnimationHook = true;
  (zipHost as unknown as { __zipAttributeSet: unknown }).__zipAttributeSet = wrapped;
}
