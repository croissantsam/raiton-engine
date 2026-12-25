import type { IntervalInfo, SmilElement, TimelineMap } from './types';
import { TIMELINE_CACHE, TIMELINE_VERSION, isElement, runtimeOf, stateKey } from './state';
import { allAnimations, isAnimationElement } from './values';
import { findById, relativeEnd, resolveReferenceTime, splitReference } from './timeline';
import { parseBeginList, parseClock, parseDuration, parseEndList, parseRepeat } from './time';

export function timelineStartsFor(animation: SmilElement, map: TimelineMap): number[] {
  var entry = map.get(stateKey(animation));
  return entry === undefined ? [] : entry.slice();
}
export function buildSyncTimeline(root: Element, time: number): TimelineMap {
  var animations = allAnimations(root);
  var map: TimelineMap = new Map();
  var horizon = time + 10;
  if (horizon < 10) horizon = 10;
  function ensure(animation: SmilElement): number[] {
    var key = stateKey(animation);
    var entry = map.get(key);
    if (entry === undefined) {
      entry = [];
      map.set(key, entry);
    }
    return entry;
  }
  function addTime(animation: SmilElement, value: number, limitOnly: boolean): boolean {
    if (!isFinite(value) || value < 0) return false;
    if (limitOnly && value > horizon) return false;
    var list = ensure(animation);
    for (var i = 0; i < list.length; i++) {
      if (Math.abs(list[i]! - value) < 1e-9) return false;
    }
    if (list.length >= 10000) return false;
    list.push(value);
    list.sort(function (a: number, b: number) {
      return a - b;
    });
    return true;
  }
  // Static clock begin times and runtime-created begins.
  for (var ai = 0; ai < animations.length; ai++) {
    var animation = animations[ai]!;
    var parts = parseBeginList(animation.getAttribute('begin'));
    for (var pi = 0; pi < parts.length; pi++) {
      var part = parts[pi]!.trim();
      if (part === '' || part === 'indefinite') continue;
      if (splitReference(part) !== null) continue;
      var clock = parseClock(part);
      if (clock !== null && isFinite(clock) && clock >= 0) {
        addTime(animation, clock, false);
      }
    }
    var runtime = runtimeOf(animation);
    for (var rb = 0; rb < runtime.begins.length; rb++) {
      addTime(animation, runtime.begins[rb]!, false);
    }
  }
  // Propagate syncbase references to a fixed point.
  var changed = true;
  var passes = 0;
  while (changed && passes < 4000) {
    changed = false;
    passes++;
    for (var ci = 0; ci < animations.length; ci++) {
      var current = animations[ci]!;
      var currentParts = parseBeginList(current.getAttribute('begin'));
      for (var cpi = 0; cpi < currentParts.length; cpi++) {
        var spec = currentParts[cpi]!.trim();
        if (spec === '' || spec === 'indefinite') continue;
        var ref = splitReference(spec);
        if (ref === null) continue;
        var target = findById(current, ref.id);
        if (!isElement(target) || !isAnimationElement(target)) continue;
        var targetStarts = timelineStartsFor(target, map);
        if (targetStarts.length === 0) continue;
        var dur = parseDuration(target);
        var repeat = parseRepeat(target);
        var total = relativeEnd(target);
        var staticEnds: number[] = [];
        var endParts = parseEndList(target);
        for (var ep = 0; ep < endParts.length; ep++) {
          var endClock = parseClock(endParts[ep]!.trim());
          if (endClock !== null && isFinite(endClock)) staticEnds.push(endClock);
        }
        var targetRuntime = runtimeOf(target);
        for (var re = 0; re < targetRuntime.ends.length; re++) {
          if (isFinite(targetRuntime.ends[re]!)) staticEnds.push(targetRuntime.ends[re]!);
        }
        for (var ti = 0; ti < targetStarts.length; ti++) {
          var start = targetStarts[ti]!;
          var end = dur < 0 ? start : isFinite(total) ? start + total : Infinity;
          for (var se = 0; se < staticEnds.length; se++) {
            if (staticEnds[se]! >= start && staticEnds[se]! < end) end = staticEnds[se]!;
          }
          var candidate: number | null = null;
          if (ref.event === 'repeat') {
            if (!isFinite(dur) || dur <= 0 || ref.repeat === null || ref.repeat <= 0) continue;
            if (isFinite(repeat.count) && ref.repeat >= repeat.count) continue;
            candidate = start + ref.repeat * dur;
          } else if (ref.event === 'end' || ref.event === 'endEvent') {
            if (!isFinite(end)) continue;
            candidate = end;
          } else if (ref.event === 'repeatEvent') {
            if (!isFinite(dur) || dur <= 0) continue;
            candidate = start + dur;
          } else if (ref.event === 'begin' || ref.event === 'beginEvent') {
            candidate = start;
          } else {
            continue;
          }
          if (candidate === null) continue;
          candidate += ref.offset || 0;
          if (addTime(current, candidate, true)) changed = true;
        }
      }
    }
  }
  return map;
}
export function syncTimelineFor(root: Element, time: number): TimelineMap {
  var rootKey = stateKey(root);
  var cached = TIMELINE_CACHE.get(rootKey);
  if (cached !== undefined && cached.time === time && cached.version === TIMELINE_VERSION) {
    return cached.map;
  }
  var map = buildSyncTimeline(root, time);
  TIMELINE_CACHE.set(rootKey, { time: time, version: TIMELINE_VERSION, map: map });
  return map;
}
export function hasSyncbaseBegin(animation: SmilElement): boolean {
  var parts = parseBeginList(animation.getAttribute('begin'));
  for (var i = 0; i < parts.length; i++) {
    var ref = splitReference(parts[i]!.trim());
    if (ref !== null && ref.event !== 'click' && ref.event !== 'accesskey') return true;
  }
  return false;
}
export function beginTimes(
  animation: SmilElement,
  root: Element,
  t: number,
  depth: number,
): number[] {
  if ((depth || 0) === 0) {
    var timelineMap = syncTimelineFor(root, t);
    var timelineKey = stateKey(animation);
    if (timelineMap.has(timelineKey)) return timelineMap.get(timelineKey)!.slice();
  }
  var times: number[] = [];
  var parts = parseBeginList(animation.getAttribute('begin'));
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!.trim();
    if (part === '') continue;
    if (part === 'indefinite') continue;
    var reference = splitReference(part);
    if (reference !== null) {
      var resolved = resolveReferenceTime(animation, reference, root, t, depth);
      if (resolved !== null && resolved !== Infinity) {
        var adjusted = resolved + reference.offset;
        if (adjusted >= 0) times.push(adjusted);
      }
      continue;
    }
    var clock = parseClock(part);
    if (clock !== null && isFinite(clock)) {
      if (clock >= 0) times.push(clock);
    }
  }
  var runtime = runtimeOf(animation);
  for (var b = 0; b < runtime.begins.length; b++) {
    if (isFinite(runtime.begins[b]!)) times.push(runtime.begins[b]!);
  }
  times.sort(function (a, b) {
    return a - b;
  });
  return times;
}

export function endTimes(
  animation: SmilElement,
  root: Element,
  t: number,
  start: number,
  depth: number,
): number[] {
  var times: number[] = [];
  var parts = parseEndList(animation);
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!.trim();
    if (part === '') continue;
    if (part === 'indefinite') continue;
    var reference = splitReference(part);
    if (reference !== null) {
      var resolved = resolveReferenceTime(animation, reference, root, t, depth);
      if (resolved !== null && resolved !== Infinity) {
        var adjusted = resolved + reference.offset;
        if (adjusted > start) times.push(adjusted);
      }
      continue;
    }
    var clock = parseClock(part);
    if (clock !== null && isFinite(clock) && clock >= start) {
      times.push(clock);
    }
  }
  var runtime = runtimeOf(animation);
  for (var e = 0; e < runtime.ends.length; e++) {
    if (isFinite(runtime.ends[e]!) && runtime.ends[e]! >= start) {
      times.push(runtime.ends[e]!);
    }
  }
  return times;
}

export function intervalAt(
  animation: SmilElement,
  root: Element,
  t: number,
  depth: number,
  allowNext: boolean,
): IntervalInfo | null {
  if (depth === undefined) depth = 0;
  var runtime = runtimeOf(animation);
  var starts = beginTimes(animation, root, t, depth);
  if (starts.length === 0) {
    if (allowNext === true) return null;
    return null;
  }
  var dur = parseDuration(animation);
  if (dur < 0) return null;
  var repeat = parseRepeat(animation);
  var fill = (animation.getAttribute('fill') || 'remove').toLowerCase();
  var chosen: IntervalInfo | null = null;
  var nextStart = Infinity;
  for (var i = 0; i < starts.length; i++) {
    var start = starts[i]!;
    var total = relativeEnd(animation);
    var ends = endTimes(animation, root, t, start, depth);
    var end = start + total;
    if (!isFinite(total)) end = Infinity;
    for (var e = 0; e < ends.length; e++) {
      if (ends[e]! < end) end = ends[e]!;
    }
    if (start <= t) {
      chosen = { start: start, end: end, dur: dur, repeat: repeat, fill: fill };
    } else if (start < nextStart) {
      nextStart = start;
    }
  }
  if (chosen === null) {
    if (allowNext === true && isFinite(nextStart)) {
      return {
        start: nextStart,
        end: nextStart + relativeEnd(animation),
        dur: dur,
        repeat: repeat,
        fill: fill,
        future: true,
      };
    }
    return null;
  }
  chosen.nextStart = nextStart;
  return chosen;
}

export function animationPhase(
  animation: SmilElement,
  root: Element,
  time: number,
): { info: IntervalInfo; active: boolean; frozen: boolean } | null {
  var info = intervalAt(animation, root, time, 0, false);
  if (info === null) return null;
  if (time < info.start) return null;
  if (time < info.end) {
    return { info: info, active: true, frozen: false };
  }
  if (time === info.end && info.fill === 'freeze') {
    return { info: info, active: true, frozen: false };
  }
  if (info.fill === 'freeze') {
    if (isFinite(info.nextStart!) && time >= info.nextStart!) {
      // A new interval starts: the previous frozen value is replaced.
      var newer = intervalAt(animation, root, time, 0, false);
      if (newer !== null && newer.start > info.start) info = newer;
    }
    return { info: info, active: false, frozen: true };
  }
  return { info: info, active: false, frozen: false };
}
