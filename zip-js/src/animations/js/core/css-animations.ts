// Bridge between CSS animations and the Web Animations model.
//
// CSS animations with a scroll/view timeline or an animation range are
// represented by real Animation objects so getAnimations() and style sampling
// use the same timeline code as Element.animate().

import { Animation } from './animation-class';
import { KeyframeEffect } from './effect';
import { timelineForDocument } from './timeline';
import {
  ScrollTimeline,
  ViewTimeline,
  animationRangeValue,
  isScrollTimeline,
} from './timeline-scroll';
import { animMap, animNames } from '../style-hook';
import {
  cssKeyframesFor,
  expandAnimationShorthand,
  stylesheetAnimationMap,
  splitCommaFunctions,
} from './keyframes';
import { inlineMap } from './state';
import { parseTime } from './timing';
import type { AnimationInternal } from './animation-types';
import type { KeyframeFrame } from './types';

interface CssAnimationRecord {
  signature: string;
  baseSignature?: string;
  animations: AnimationInternal[];
}

var CSS_RECORDS = new WeakMap<object, CssAnimationRecord>();
var CSS_RECORDS_PSEUDO = new WeakMap<object, Record<string, CssAnimationRecord>>();

function recordFor(element: object, pseudo: string): CssAnimationRecord | undefined {
  if (pseudo === '') return CSS_RECORDS.get(element);
  var map = CSS_RECORDS_PSEUDO.get(element);
  return map === undefined ? undefined : map[pseudo];
}

function setRecord(element: object, pseudo: string, record: CssAnimationRecord): void {
  if (pseudo === '') {
    CSS_RECORDS.set(element, record);
    return;
  }
  var map = CSS_RECORDS_PSEUDO.get(element);
  if (map === undefined) {
    map = Object.create(null) as Record<string, CssAnimationRecord>;
    CSS_RECORDS_PSEUDO.set(element, map);
  }
  map[pseudo] = record;
}

function splitList(value: string | undefined): string[] {
  if (value === undefined || value === '') return [];
  return splitCommaFunctions(value);
}

function pick(list: string[], index: number, fallback: string): string {
  if (list.length === 0) return fallback;
  return list[index % list.length]!;
}

function parseTimeValue(text: string): number | string {
  var trimmed = text.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'auto' || trimmed.endsWith('%')) {
    return trimmed === '' ? 0 : trimmed;
  }
  var ms = parseTime(trimmed);
  return isFinite(ms) ? ms : 0;
}

function matchesName(list: string, name: string): boolean {
  var parts = list.split(',');
  for (var i = 0; i < parts.length; i++) {
    if (parts[i]!.trim() === name) return true;
  }
  return false;
}

function shorthandName(value: string | undefined, axisToken: string | undefined): string {
  if (!value) return '';
  var tokens = value.trim().split(/\s+/);
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (token === 'block' || token === 'inline' || token === 'x' || token === 'y') continue;
    if (token === 'auto' || token === 'none') continue;
    if (/^[+-]?[0-9.]/.test(token)) continue;
    if (token.indexOf('--') === 0 || /^-?[a-z_][a-z0-9_-]*$/i.test(token)) {
      if (axisToken !== undefined && token === axisToken) continue;
      return token;
    }
  }
  return '';
}

function mapFor(element: Element, pseudo?: string): Record<string, string> {
  if (pseudo !== undefined && pseudo !== '') {
    return animMap(
      element as never,
      function () {
        return {};
      } as never,
      function (target: unknown) {
        return stylesheetAnimationMap(target as never, pseudo);
      } as never,
      expandAnimationShorthand,
    );
  }
  return animMap(element as never, inlineMap as never, stylesheetAnimationMap as never, expandAnimationShorthand);
}

function nearestScroller(element: Element): Element | null {
  var doc = element.ownerDocument || (globalThis as unknown as { document?: Document }).document;
  var root = doc ? doc.scrollingElement || doc.documentElement : null;
  var current: Element | null = element.parentElement || null;
  while (current !== null && current !== undefined) {
    if (current === root) return root;
    var map = mapFor(current);
    var overflow = (map['overflow'] || '') + ' ' + (map['overflow-x'] || '') + ' ' + (map['overflow-y'] || '');
    if (/(scroll|auto|hidden|overlay)/.test(overflow)) return current;
    current = current.parentElement || null;
  }
  return root;
}

function sourceForKeyword(element: Element, keyword: string): Element | null {
  if (keyword === 'root') {
    var doc = element.ownerDocument || (globalThis as unknown as { document?: Document }).document;
    return doc ? doc.scrollingElement || doc.documentElement : null;
  }
  if (keyword === 'self') return element;
  if (keyword === 'nearest') return nearestScroller(element);
  return null;
}

function timelineForNamed(element: Element, name: string, exclude?: Element): unknown {
  var doc = element.ownerDocument || (globalThis as unknown as { document?: Document }).document;
  if (!doc || typeof doc.querySelectorAll !== 'function') return null;
  var nodes = doc.querySelectorAll('*');
  var candidates: Element[] = [];
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i] as Element;
    if (node === exclude && candidates.length === 0) {
      // Still search the rest of the tree.
    }
    var map = mapFor(node);
    var scrollName = map['scroll-timeline-name'] || shorthandName(map['scroll-timeline'], map['scroll-timeline-axis']);
    var viewName = map['view-timeline-name'] || shorthandName(map['view-timeline'], map['view-timeline-axis']);
    if (matchesName(scrollName, name) || matchesName(viewName, name)) {
      candidates.push(node);
    }
  }
  for (var c = 0; c < candidates.length; c++) {
    var candidate = candidates[c]!;
    var candidateMap = mapFor(candidate);
    var candidateScrollName = candidateMap['scroll-timeline-name'] || shorthandName(candidateMap['scroll-timeline'], candidateMap['scroll-timeline-axis']);
    var candidateViewName = candidateMap['view-timeline-name'] || shorthandName(candidateMap['view-timeline'], candidateMap['view-timeline-axis']);
    if (matchesName(candidateScrollName, name)) {
      var scrollAxis = (candidateMap['scroll-timeline-axis'] || 'block').split(',')[0]!.trim();
      return new (ScrollTimeline as unknown as new (options: unknown) => unknown)({
        source: candidate,
        axis: scrollAxis,
      });
    }
    if (matchesName(candidateViewName, name)) {
      var viewAxis = (candidateMap['view-timeline-axis'] || 'block').split(',')[0]!.trim();
      var inset = (candidateMap['view-timeline-inset'] || 'auto').trim();
      return new (ViewTimeline as unknown as new (options: unknown) => unknown)({
        subject: candidate,
        axis: viewAxis,
        inset: inset,
      });
    }
  }
  return null;
}

function parseFunctionalArgs(inner: string): string[] {
  return inner
    .trim()
    .split(/\s+/)
    .filter(function (token) {
      return token !== '';
    });
}

function resolveTimeline(element: Element, text: string | undefined): unknown {
  var value = (text || 'auto').trim();
  if (value === '' || value === 'auto') {
    return timelineForDocument(element.ownerDocument || (globalThis as unknown as { document?: Document }).document);
  }
  if (value === 'none') return null;
  if (value.indexOf('scroll(') === 0 && value.slice(-1) === ')') {
    var scrollArgs = parseFunctionalArgs(value.slice(7, -1));
    var source: Element | null = null;
    var scrollAxis = 'block';
    for (var s = 0; s < scrollArgs.length; s++) {
      var token = scrollArgs[s]!;
      if (token === 'block' || token === 'inline' || token === 'x' || token === 'y') {
        scrollAxis = token;
      } else if (token === 'root' || token === 'nearest' || token === 'self') {
        source = sourceForKeyword(element, token);
      } else {
        var namedSource = timelineForNamed(element, token);
        if (isScrollTimeline(namedSource)) {
          return namedSource;
        }
      }
    }
    return new (ScrollTimeline as unknown as new (options: unknown) => unknown)({
      source: source === null ? nearestScroller(element) : source,
      axis: scrollAxis,
    });
  }
  if (value.indexOf('view(') === 0 && value.slice(-1) === ')') {
    var viewArgs = parseFunctionalArgs(value.slice(5, -1));
    var viewAxis = 'block';
    var insetTokens: string[] = [];
    for (var v = 0; v < viewArgs.length; v++) {
      var viewToken = viewArgs[v]!;
      if (
        insetTokens.length === 0 &&
        (viewToken === 'block' || viewToken === 'inline' || viewToken === 'x' || viewToken === 'y')
      ) {
        viewAxis = viewToken;
      } else {
        insetTokens.push(viewToken);
      }
    }
    var insetText = insetTokens.length === 0 ? 'auto' : insetTokens.join(' ');
    return new (ViewTimeline as unknown as new (options: unknown) => unknown)({
      subject: element,
      axis: viewAxis,
      inset: insetText,
    });
  }
  return timelineForNamed(element, value);
}

function framesToKeyframes(frames: KeyframeFrame[]): Record<string, unknown>[] {
  var result: Record<string, unknown>[] = [];
  for (var i = 0; i < frames.length; i++) {
    var frame = frames[i]!;
    var entry: Record<string, unknown> = { offset: frame.offset };
    for (var name in frame.props) entry[name] = frame.props[name];
    result.push(entry);
  }
  return result;
}

function pxNumber(text: string | undefined, fallback: number): number {
  if (!text) return fallback;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))px$/.exec(text.trim().toLowerCase());
  if (match) {
    var value = Number(match[1]);
    if (isFinite(value)) return value;
  }
  return fallback;
}

function expandRangeUnits(element: Element, map: Record<string, string>, text: string): string {
  if (!/[0-9](em|rem|vh|vw|vmin|vmax)\b/i.test(text)) return text;
  var fontSize = pxNumber(map['font-size'], 16);
  var doc = element.ownerDocument || (globalThis as unknown as { document?: Document }).document;
  var rootFont = 16;
  var viewportWidth = 800;
  var viewportHeight = 600;
  try {
    if (doc && doc.documentElement) rootFont = pxNumber(mapFor(doc.documentElement)['font-size'], 16);
    var view = doc ? doc.defaultView : null;
    if (view && typeof view.innerWidth === 'number') viewportWidth = view.innerWidth;
    if (view && typeof view.innerHeight === 'number') viewportHeight = view.innerHeight;
  } catch (error) {}
  return text.replace(
    /([+-]?(?:\d+(?:\.\d+)?|\.\d+))(em|rem|vh|vw|vmin|vmax)\b/gi,
    function (_match: string, numberText: string, unitText: string) {
      var amount = Number(numberText);
      var unit = unitText.toLowerCase();
      var base = fontSize;
      if (unit === 'rem') base = rootFont;
      else if (unit === 'vh') base = viewportHeight / 100;
      else if (unit === 'vw') base = viewportWidth / 100;
      else if (unit === 'vmin') base = Math.min(viewportWidth, viewportHeight) / 100;
      else if (unit === 'vmax') base = Math.max(viewportWidth, viewportHeight) / 100;
      return String(amount * base) + 'px';
    },
  );
}

function needsWebAnimation(map: Record<string, string>): boolean {
  var timeline = (map['animation-timeline'] || '').trim();
  if (timeline !== '' && timeline !== 'auto') return true;
  var rangeStart = (map['animation-range-start'] || '').trim();
  var rangeEnd = (map['animation-range-end'] || '').trim();
  if (
    (rangeStart !== '' && rangeStart !== 'normal') ||
    (rangeEnd !== '' && rangeEnd !== 'normal')
  ) {
    return true;
  }
  var duration = (map['animation-duration'] || '').trim();
  if (duration.toLowerCase() === 'auto' || duration.endsWith('%')) return true;
  var playState = (map['animation-play-state'] || '').trim().toLowerCase();
  if (playState.indexOf('paused') !== -1) return true;
  return false;
}

function cancelRecord(record: CssAnimationRecord): void {
  for (var i = 0; i < record.animations.length; i++) {
    try {
      record.animations[i]!.cancel();
    } catch (error) {}
  }
}

var CSS_SYNCING = new WeakSet<object>();

export function syncCssAnimations(rawElement: unknown, pseudo?: string, force?: boolean): void {
  if (rawElement === null || rawElement === undefined || typeof rawElement !== 'object') return;
  var key = rawElement as object;
  if (CSS_SYNCING.has(key)) return;
  CSS_SYNCING.add(key);
  try {
    if (pseudo === undefined) {
      syncCssAnimationsInner(rawElement, '', force === true);
      syncCssAnimationsInner(rawElement, '::before');
      syncCssAnimationsInner(rawElement, '::after');
    } else {
      syncCssAnimationsInner(rawElement, pseudo);
    }
  } finally {
    CSS_SYNCING.delete(key);
  }
}

function syncCssAnimationsInner(rawElement: unknown, pseudo: string, force?: boolean): void {
  if (rawElement === null || rawElement === undefined || typeof rawElement !== 'object') return;
  var element = rawElement as Element;
  if ((element as unknown as { nodeType?: number }).nodeType !== 1) return;
  var map = mapFor(element, pseudo);
  var names = animNames(map);
  if (names.length === 0) {
    var oldEmpty = recordFor(element as object, pseudo);
    if (oldEmpty !== undefined) {
      cancelRecord(oldEmpty);
      setRecord(element as object, pseudo, { signature: '', animations: [] });
    }
    return;
  }
  if (!needsWebAnimation(map) && force !== true) return;

  var durations = splitList(map['animation-duration']);
  var delays = splitList(map['animation-delay']);
  var easings = splitList(map['animation-timing-function']);
  var iterationsList = splitList(map['animation-iteration-count']);
  var directions = splitList(map['animation-direction']);
  var fills = splitList(map['animation-fill-mode']);
  var playStates = splitList(map['animation-play-state']);
  var compositions = splitList(map['animation-composition']);
  var timelineText = (map['animation-timeline'] || 'auto').trim();
  var rawRangeStartText = (map['animation-range-start'] || 'normal').trim();
  var rawRangeEndText = (map['animation-range-end'] || 'normal').trim();
  var rangeStartText =
    rawRangeStartText === '' || rawRangeStartText === 'normal'
      ? 'normal'
      : expandRangeUnits(element, map, rawRangeStartText);
  var rangeEndText =
    rawRangeEndText === '' || rawRangeEndText === 'normal'
      ? 'normal'
      : expandRangeUnits(element, map, rawRangeEndText);

  var parsedFrames: Array<KeyframeFrame[] | null> = [];
  var signatureParts: string[] = [];
  for (var n = 0; n < names.length; n++) {
    var frames = cssKeyframesFor(element as never, names[n]!);
    parsedFrames.push(frames);
    signatureParts.push(names[n]!);
  }
  signatureParts.push(
    durations.join(','),
    delays.join(','),
    easings.join(','),
    iterationsList.join(','),
    directions.join(','),
    fills.join(','),
    playStates.join(','),
    compositions.join(','),
    timelineText,
    JSON.stringify(parsedFrames),
  );
  var baseSignature = signatureParts.join('\u0001');
  var signature = baseSignature + '\u0001' + rangeStartText + '\u0001' + rangeEndText;
  var existing = recordFor(element as object, pseudo);
  if (existing !== undefined && existing.signature === signature) return;
  if (
    existing !== undefined &&
    existing.baseSignature === baseSignature &&
    existing.animations.length > 0
  ) {
    for (var updIndex = 0; updIndex < existing.animations.length; updIndex++) {
      var updAnim = existing.animations[updIndex]!;
      var oldStart = updAnim._rangeStart === undefined ? 0 : updAnim._rangeStart;
      var oldEnd = updAnim._rangeEnd === undefined ? 100 : updAnim._rangeEnd;
      var newStart = 0;
      var newEnd = 100;
      try {
        if (rangeStartText !== 'normal') {
          newStart = animationRangeValue(updAnim._timeline, 'start', rangeStartText).percent;
        }
        if (rangeEndText !== 'normal') {
          newEnd = animationRangeValue(updAnim._timeline, 'end', rangeEndText).percent;
        }
      } catch (error) {}
      updAnim._rangeStart = newStart;
      updAnim._rangeEnd = newEnd;
      if (updAnim._startTime !== null && updAnim._holdTime === null) {
        updAnim._startTime += newStart - oldStart;
      }
      void oldEnd;
    }
    existing.signature = signature;
    existing.baseSignature = baseSignature;
    return;
  }
  if (existing !== undefined) cancelRecord(existing);

  var created: AnimationInternal[] = [];
  for (var index = 0; index < names.length; index++) {
    var keyframeFrames = parsedFrames[index];
    if (keyframeFrames === null || keyframeFrames === undefined || keyframeFrames.length === 0) continue;
    var durationValue = parseTimeValue(pick(durations, index, '0s'));
    var delayValue = parseTimeValue(pick(delays, index, '0s'));
    var iterationsText = pick(iterationsList, index, '1').trim().toLowerCase();
    var iterations = iterationsText === 'infinite' ? Infinity : Number(iterationsText);
    if (!isFinite(iterations) && iterations !== Infinity) iterations = 1;
    var timing = {
      duration: durationValue,
      delay: typeof delayValue === 'number' ? delayValue : 0,
      endDelay: 0,
      easing: pick(easings, index, 'ease'),
      iterations: iterations,
      direction: pick(directions, index, 'normal'),
      fill: pick(fills, index, 'none'),
      playState: pick(playStates, index, 'running'),
    };
    var keyframes = framesToKeyframes(keyframeFrames);
    var effect = new (KeyframeEffect as unknown as new (
      target: unknown,
      keyframes: unknown,
      options: unknown,
    ) => unknown)(element, keyframes, timing);
    try {
      (effect as { _composite?: string })._composite = pick(compositions, index, 'replace');
      (effect as { _pseudoElement?: string | null })._pseudoElement =
        pseudo === '' ? null : pseudo;
      (effect as { _cssReflection?: boolean })._cssReflection = true;
    } catch (error) {}
    var timeline = resolveTimeline(element, timelineText);
    var animation = new (Animation as unknown as new (
      effect: unknown,
      timeline: unknown,
    ) => AnimationInternal)(effect, timeline);
    var record = animation as unknown as Record<string, unknown>;
    record['_isCSSAnimation'] = true;
    record['_cssAnimationName'] = names[index]!;
    if (rangeStartText !== '' && rangeStartText !== 'normal') {
      try {
        var startValue = animationRangeValue(timeline, 'start', rangeStartText);
        animation._rangeStart = startValue.percent;
        record['_rangeStartSpec'] = rangeStartText;
        record['_rangeStartStored'] = startValue.stored;
      } catch (error) {}
    }
    if (rangeEndText !== '' && rangeEndText !== 'normal') {
      try {
        var endValue = animationRangeValue(timeline, 'end', rangeEndText);
        animation._rangeEnd = endValue.percent;
        record['_rangeEndSpec'] = rangeEndText;
        record['_rangeEndStored'] = endValue.stored;
      } catch (error) {}
    }
    if (typeof (animation as unknown as { play?: () => void }).play === 'function') {
      try {
        (animation as unknown as { play: () => void }).play();
        if (timing.playState === 'paused') {
          (animation as unknown as { pause: () => void }).pause();
        }
      } catch (error) {}
    }
    created.push(animation);
  }
  setRecord(element as object, pseudo, {
    signature: signature,
    baseSignature: baseSignature,
    animations: created,
  });
}

export function hasCssAnimations(rawElement: unknown): boolean {
  if (rawElement === null || rawElement === undefined || typeof rawElement !== 'object') return false;
  var record = CSS_RECORDS.get(rawElement as object);
  return record !== undefined && record.animations.length > 0;
}

export function syncCssAnimationsInTree(root: unknown): void {
  if (root === null || root === undefined || typeof root !== 'object') return;
  var query = (root as { querySelectorAll?: (selector: string) => NodeListOf<Element> }).querySelectorAll;
  if (typeof query !== 'function') return;
  try {
    var nodes = query.call(root, '*');
    for (var i = 0; i < nodes.length; i++) syncCssAnimations(nodes[i]);
  } catch (error) {}
}
