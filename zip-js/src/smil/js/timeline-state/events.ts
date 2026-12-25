import type { IntervalInfo, SmilElement } from './types';

var TICKER_SCHEDULED = false;
import {
  ROOT_STATE,
  WATCHED,
  bumpTimeline,
  currentTime,
  isElement,
  runtimeOf,
  stateKey,
  stateOf,
} from './state';
import { allAnimations } from './values';
import { beginTimes, endTimes, intervalAt } from './timeline-graph';
import { parseDuration, parseRepeat } from './time';
import { relativeEnd } from './timeline';

// ----- Event dispatch and timeline ticks -------------------------------

export function dispatchAnimationEvent(
  animation: SmilElement,
  type: string,
  detail?: unknown,
): void {
  if (!isElement(animation) || typeof animation.dispatchEvent !== 'function') return;
  try {
    var event = new Event(type);
    if (detail !== undefined) {
      try {
        Object.defineProperty(event, 'detail', { value: detail, configurable: true });
      } catch (error) {}
    }
    animation.dispatchEvent(event);
  } catch (error) {}
}

export function deferEvent(animation: SmilElement, type: string, detail?: unknown): void {
  var fire = function (): void {
    dispatchAnimationEvent(animation, type, detail);
  };
  if (typeof globalThis.setTimeout === 'function') {
    globalThis.setTimeout(fire, 0);
  } else {
    void Promise.resolve().then(fire);
  }
}

export function intervalKey(info: IntervalInfo | null): string {
  return info === null ? '' : String(info.start) + ':' + String(info.end);
}

export function seekEvents(root: Element, oldTime: number, newTime: number): void {
  if (newTime === oldTime) return;
  var animations = allAnimations(root);
  for (var i = 0; i < animations.length; i++) {
    var animation = animations[i]!;
    var runtime = runtimeOf(animation);
    if (newTime < oldTime) {
      var keptBegins: number[] = [];
      for (var rb = 0; rb < runtime.begins.length; rb++) {
        if (runtime.begins[rb]! <= newTime) keptBegins.push(runtime.begins[rb]!);
      }
      runtime.begins = keptBegins;
      bumpTimeline();
      var keptEnds: number[] = [];
      for (var re = 0; re < runtime.ends.length; re++) {
        if (runtime.ends[re]! <= newTime) keptEnds.push(runtime.ends[re]!);
      }
      runtime.ends = keptEnds;
    }
    var oldInfo = intervalAt(animation, root, oldTime, 0, false);
    var newInfo = intervalAt(animation, root, newTime, 0, false);
    var oldActive = oldInfo !== null && oldTime >= oldInfo.start && oldTime < oldInfo.end;
    var newActive = newInfo !== null && newTime >= newInfo.start && newTime < newInfo.end;
    if (newTime > oldTime) {
      var seekDur = parseDuration(animation);
      if (newActive && isFinite(seekDur) && seekDur > 0) {
        var seekRepeat = parseRepeat(animation);
        var crossed = 0;
        var firstIteration = 0;
        var lastIteration = 0;
        for (var boundaryIteration = 1; boundaryIteration <= 10000; boundaryIteration++) {
          if (isFinite(seekRepeat.count) && boundaryIteration >= seekRepeat.count) break;
          var boundaryTime = newInfo!.start + seekDur * boundaryIteration;
          if (boundaryTime >= newInfo!.end) break;
          if (boundaryTime > oldTime && boundaryTime <= newTime) {
            if (crossed === 0) firstIteration = boundaryIteration;
            lastIteration = boundaryIteration;
            crossed++;
          }
        }
        if (crossed > 1) {
          var repeatSeekKey = 'seek-repeat:' + String(newInfo!.start) + ':' + String(lastIteration);
          if (runtime.states[repeatSeekKey] !== true) {
            runtime.states[repeatSeekKey] = true;
            void firstIteration;
            deferEvent(animation, 'repeatEvent', lastIteration);
          }
        }
      }
      if (newActive) {
        if (!oldActive) {
          var key = 'begin:' + intervalKey(newInfo);
          if (runtime.states[key] !== true) {
            runtime.states[key] = true;
            deferEvent(animation, 'beginEvent');
          }
        } else if (oldInfo!.start !== newInfo!.start) {
          deferEvent(animation, 'endEvent');
          deferEvent(animation, 'beginEvent');
        }
      } else if (oldActive) {
        deferEvent(animation, 'endEvent');
      }
    } else {
      if (oldActive && !newActive) {
        deferEvent(animation, 'endEvent');
      }
      if (newActive) {
        if (oldActive && oldInfo!.start !== newInfo!.start) {
          deferEvent(animation, 'endEvent');
          deferEvent(animation, 'beginEvent');
        } else if (!oldActive) {
          deferEvent(animation, 'beginEvent');
        }
      }
    }
  }
}

export function intervalList(
  animation: SmilElement,
  root: Element,
  starts: number[],
  atTime: number,
): { start: number; end: number }[] {
  var list: { start: number; end: number }[] = [];
  var dur = parseDuration(animation);
  var total = relativeEnd(animation);
  for (var i = 0; i < starts.length; i++) {
    var start = starts[i]!;
    var end = dur < 0 ? start : isFinite(total) ? start + total : Infinity;
    var ends = endTimes(animation, root, atTime, start, 0);
    for (var e = 0; e < ends.length; e++) {
      if (ends[e]! >= start && ends[e]! < end) end = ends[e]!;
    }
    if (i + 1 < starts.length && starts[i + 1]! > start && starts[i + 1]! < end) {
      end = starts[i + 1]!;
    }
    list.push({ start: start, end: end });
  }
  return list;
}

export function tickEvents(root: Element, oldTime: number, newTime: number): void {
  if (newTime <= oldTime) return;
  var animations = allAnimations(root);
  for (var i = 0; i < animations.length; i++) {
    var animation = animations[i]!;
    var starts = beginTimes(animation, root, newTime, 0);
    var dur = parseDuration(animation);
    var tickRuntime = runtimeOf(animation);
    for (var s = 0; s < starts.length; s++) {
      var start = starts[s]!;
      if (isFinite(dur) && dur > 0) {
        var total = relativeEnd(animation);
        var repeat = parseRepeat(animation);
        var iteration = 1;
        var boundary = start + dur;
        var limit = Math.min(start + total, newTime);
        while (boundary <= limit && (isFinite(repeat.count) ? iteration < repeat.count : true)) {
          if (boundary > oldTime && boundary <= newTime) {
            var repeatKey = 'tick-repeat:' + String(start) + ':' + String(iteration);
            if (tickRuntime.states[repeatKey] !== true) {
              tickRuntime.states[repeatKey] = true;
              dispatchAnimationEvent(animation, 'repeatEvent', iteration);
            }
          }
          iteration++;
          boundary = start + dur * iteration;
          if (iteration > 10000) break;
        }
      }
    }
    var intervals = intervalList(animation, root, starts, newTime);
    var events: { time: number; kind: string; key: string }[] = [];
    for (var v = 0; v < intervals.length; v++) {
      var iv = intervals[v]!;
      if (iv.start >= oldTime && iv.start <= newTime) {
        events.push({ time: iv.start, kind: 'begin', key: 'tick-begin:' + String(iv.start) });
      }
      if (isFinite(iv.end) && iv.end > oldTime && iv.end <= newTime) {
        events.push({ time: iv.end, kind: 'end', key: 'tick-end:' + String(iv.start) });
      }
    }
    events.sort(function (a, b) {
      if (a.time !== b.time) return a.time - b.time;
      return a.kind === 'end' ? -1 : 1;
    });
    for (var ev = 0; ev < events.length; ev++) {
      var item = events[ev]!;
      if (tickRuntime.states[item.key] === true) continue;
      tickRuntime.states[item.key] = true;
      dispatchAnimationEvent(animation, item.kind === 'end' ? 'endEvent' : 'beginEvent');
    }
  }
}

export function hasWatchers(root: Element): boolean {
  var animations = allAnimations(root);
  for (var i = 0; i < animations.length; i++) {
    var animation = animations[i]!;
    if (WATCHED.has(stateKey(animation))) return true;
    if (
      animation.getAttribute('onbegin') ||
      animation.getAttribute('onend') ||
      animation.getAttribute('onrepeat')
    )
      return true;
    if (
      typeof animation.onbegin === 'function' ||
      typeof animation.onend === 'function' ||
      typeof animation.onrepeat === 'function'
    )
      return true;
  }
  return false;
}

export function nextEventTime(root: Element, time: number): number {
  var animations = allAnimations(root);
  var next = Infinity;
  for (var i = 0; i < animations.length; i++) {
    var animation = animations[i]!;
    var starts = beginTimes(animation, root, time, 0);
    var intervals = intervalList(animation, root, starts, time);
    var dur = parseDuration(animation);
    var repeat = parseRepeat(animation);
    for (var v = 0; v < intervals.length; v++) {
      var iv = intervals[v]!;
      if (iv.start > time && iv.start < next) next = iv.start;
      if (isFinite(iv.end) && iv.end > time && iv.end < next) next = iv.end;
      if (isFinite(dur) && dur > 0 && (repeat.count === Infinity || repeat.count > 1)) {
        var maxIter = isFinite(repeat.count) ? Math.min(repeat.count - 1, 10000) : 10000;
        for (var it = 1; it <= maxIter; it++) {
          var boundary = iv.start + dur * it;
          if (boundary >= iv.end) break;
          if (boundary > time && boundary < next) {
            next = boundary;
            break;
          }
        }
      }
    }
  }
  return next;
}

export function tickAll(): void {
  TICKER_SCHEDULED = false;
  var roots: Element[] = [];
  if (globalThis.document) {
    if (typeof globalThis.document.querySelectorAll === 'function') {
      var svgs = globalThis.document.querySelectorAll('svg');
      for (var i = 0; i < svgs.length; i++) roots.push(svgs[i]!);
    }
    var documentElement: Element | null = globalThis.document.documentElement;
    if (
      documentElement &&
      documentElement.localName === 'svg' &&
      roots.indexOf(documentElement) === -1
    ) {
      roots.push(documentElement);
    }
  }
  var earliestDelay = Infinity;
  for (var r = 0; r < roots.length; r++) {
    var root = roots[r]!;
    var state = ROOT_STATE.get(stateKey(root));
    if (state === undefined) state = stateOf(root);
    if (!hasWatchers(root)) continue;
    if (state.paused) {
      var pausedTime = currentTime(root);
      var pausedAnimations = allAnimations(root);
      for (var pa = 0; pa < pausedAnimations.length; pa++) {
        var pausedAnimation = pausedAnimations[pa]!;
        var pausedInfo = intervalAt(pausedAnimation, root, pausedTime, 0, false);
        if (pausedInfo === null || pausedTime < pausedInfo.start || pausedTime >= pausedInfo.end)
          continue;
        var pausedKey = 'begin:' + intervalKey(pausedInfo);
        var pausedRuntime = runtimeOf(pausedAnimation);
        if (pausedRuntime.states[pausedKey] !== true) {
          pausedRuntime.states[pausedKey] = true;
          deferEvent(pausedAnimation, 'beginEvent');
        }
      }
      continue;
    }
    var time = currentTime(root);
    var old = state.lastCheck;
    if (time > old) {
      tickEvents(root, old, time);
      state.lastCheck = time;
    }
    var next = nextEventTime(root, time);
    if (isFinite(next)) {
      var delay = Math.max(0, Math.ceil((next - time) * 1000));
      if (delay < earliestDelay) earliestDelay = delay;
    }
  }
  if (isFinite(earliestDelay)) {
    TICKER_SCHEDULED = true;
    var capped = earliestDelay > 100 ? 100 : earliestDelay;
    if (capped < 1) capped = 1;
    globalThis.setTimeout(tickAll, capped);
  }
}

export function scheduleTicker(): void {
  if (TICKER_SCHEDULED) return;
  TICKER_SCHEDULED = true;
  if (typeof globalThis.setTimeout === 'function') {
    globalThis.setTimeout(tickAll, 0);
  }
}
