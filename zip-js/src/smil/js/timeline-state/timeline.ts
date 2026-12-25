import type { IntervalInfo, SmilElement, TimelineReference } from './types';
import { allAnimations, isAnimationElement, targetOf } from './values';
import { bumpTimeline, currentTime, isElement, runtimeOf, unescapeId } from './state';
import { intervalAt } from './timeline-graph';
import { parseBeginList, parseClock, parseDuration, parseEndList, parseRepeat } from './time';
import { scheduleTicker } from './events';

// ----- Begin/end resolution --------------------------------------------

export interface EventBasePart {
  id: string | null;
  event: string;
  offset: number;
}

export function findById(animation: SmilElement, id: unknown): Element | null {
  var document_ = animation.ownerDocument || globalThis.document;
  if (document_ && typeof document_.getElementById === 'function') {
    var found = document_.getElementById(id as string);
    if (found !== null) return found;
  }
  return null;
}

export function splitReference(part: unknown): TimelineReference | null {
  // Returns {id, event, offset} for a syncbase or eventbase value.
  var source = String(part).trim();
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(h|min|s|ms)?$/.test(source)) return null;
  var offset = 0;
  var offsetMatch = /([+-])\s*([^+\-]+)$/.exec(source);
  if (offsetMatch !== null && source.indexOf('.') < offsetMatch.index) {
    var offsetValue = parseClock(offsetMatch[2] as unknown as string | null);
    if (offsetValue !== null && isFinite(offsetValue)) {
      offset = offsetMatch[1] === '-' ? -offsetValue : offsetValue;
      source = source.slice(0, offsetMatch.index).trim();
    }
  }
  var dot = -1;
  var escaped = false;
  for (var i = 0; i < source.length; i++) {
    var ch = source.charAt(i);
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '.') {
      dot = i;
      break;
    }
  }
  if (dot === -1) return null;
  var id: string = unescapeId(source.slice(0, dot));
  var rest = source.slice(dot + 1);
  var repeat = /^repeat\(([0-9]+)\)$/.exec(rest);
  return {
    id: id,
    event: repeat !== null ? 'repeat' : rest,
    repeat: repeat !== null ? Number(repeat[1]) : null,
    offset: offset,
  };
}

export function relativeEnd(animation: SmilElement) {
  var dur = parseDuration(animation);
  if (dur < 0) return 0;
  if (!isFinite(dur)) return Infinity;
  var repeat = parseRepeat(animation);
  var total = dur * repeat.count;
  if (repeat.repeatDur < total) total = repeat.repeatDur;
  return total;
}

export function resolveReferenceTime(
  animation: SmilElement,
  reference: TimelineReference,
  root: Element,
  t: number,
  depth: number,
): number | null {
  if (depth > 32) return null;
  var target = findById(animation, reference.id);
  if (!isElement(target)) return null;
  if (!isAnimationElement(target)) return null;
  var info: IntervalInfo | null = intervalAt(target, root, t, depth + 1, true);
  if (info === null) return null;
  if (reference.event === 'repeat') {
    var dur = parseDuration(target);
    if (!isFinite(dur) || info.start === Infinity) return null;
    var targetRepeat = parseRepeat(target);
    if (reference.repeat === null || reference.repeat <= 0) return null;
    if (isFinite(targetRepeat.count) && reference.repeat >= targetRepeat.count) return null;
    return info.start + reference.repeat * dur;
  }
  if (reference.event === 'end' || reference.event === 'endEvent') {
    if (info.end === Infinity) return null;
    return info.end;
  }
  if (
    reference.event === 'begin' ||
    reference.event === 'beginEvent' ||
    reference.event === 'repeatEvent'
  ) {
    if (reference.event === 'repeatEvent') {
      var simple = parseDuration(target);
      if (isFinite(simple) && info.end > info.start + simple) {
        return info.start + simple;
      }
      return null;
    }
    return info.start;
  }
  if (reference.event === 'click' || reference.event === 'accesskey') return null;
  return info.start;
}

export function parseEventBasePart(part: unknown): EventBasePart | null {
  var source = String(part).trim();
  if (source === '' || source === 'indefinite') return null;
  if (parseClock(source) !== null) return null;
  if (/^accesskey\s*\(/i.test(source)) return null;
  var reference = splitReference(source);
  if (reference !== null) {
    var revent = reference.event;
    if (
      revent === 'begin' ||
      revent === 'end' ||
      revent === 'beginEvent' ||
      revent === 'endEvent' ||
      revent === 'repeat' ||
      revent === 'repeatEvent'
    ) {
      return null;
    }
    return { id: reference.id, event: revent, offset: reference.offset };
  }
  var match = /^([A-Za-z_][A-Za-z0-9_-]*)(?:\s*([+-])\s*(.+))?$/.exec(source);
  if (match === null) return null;
  var eventName = match[1]!;
  if (/^accesskey$/i.test(eventName)) return null;
  var offset = 0;
  if (match[2] !== undefined) {
    var parsedOffset = parseClock(match[3] as unknown as string | null);
    if (parsedOffset === null || !isFinite(parsedOffset)) return null;
    offset = match[2] === '-' ? -parsedOffset : parsedOffset;
  }
  return { id: null, event: eventName, offset: offset };
}
export function recordEventTime(target: unknown, eventType: unknown) {
  if (!globalThis.document || !eventType) return;
  var roots: Element[] = [];
  if (typeof globalThis.document.querySelectorAll === 'function') {
    var svgs = globalThis.document.querySelectorAll('svg');
    for (var i = 0; i < svgs.length; i++) roots.push(svgs[i]!);
  }
  var documentElement: Element | null = globalThis.document.documentElement;
  if (
    documentElement &&
    documentElement.localName === 'svg' &&
    roots.indexOf(documentElement) === -1
  )
    roots.push(documentElement);
  for (var r = 0; r < roots.length; r++) {
    var root = roots[r]!;
    var animations = allAnimations(root);
    var rootTime: number | null = null;
    for (var a = 0; a < animations.length; a++) {
      var animation = animations[a]!;
      var lists: { kind: string; part: string }[] = [];
      var beginList = parseBeginList(animation.getAttribute('begin'));
      for (var b = 0; b < beginList.length; b++) {
        lists.push({ kind: 'begin', part: beginList[b]! });
      }
      var endList = parseEndList(animation);
      for (var e = 0; e < endList.length; e++) {
        lists.push({ kind: 'end', part: endList[e]! });
      }
      for (var l = 0; l < lists.length; l++) {
        var entry = parseEventBasePart(lists[l]!.part);
        if (entry === null || entry.event !== eventType) continue;
        var eventTarget: Element | null = null;
        if (entry.id !== null) {
          eventTarget = findById(animation, entry.id);
        } else {
          eventTarget = targetOf(animation);
        }
        if (eventTarget !== target) continue;
        if (rootTime === null) rootTime = currentTime(root);
        var stamp = rootTime + entry.offset;
        var runtime = runtimeOf(animation);
        if (lists[l]!.kind === 'begin') {
          if (isFinite(stamp) && stamp >= 0) {
            var restartMode = (animation.getAttribute('restart') || 'always').toLowerCase();
            var accept = true;
            if (restartMode === 'never' && runtime.begins.length > 0) accept = false;
            if (restartMode === 'whennotactive') {
              var currentInfo = intervalAt(animation, root, rootTime, 0, false);
              if (
                currentInfo !== null &&
                rootTime >= currentInfo.start &&
                rootTime < currentInfo.end
              ) {
                accept = false;
              }
            }
            if (accept) {
              runtime.begins.push(stamp);
              bumpTimeline();
            }
          }
        } else {
          if (isFinite(stamp)) {
            runtime.ends.push(stamp);
            bumpTimeline();
          }
        }
        scheduleTicker();
      }
    }
  }
}
