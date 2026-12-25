import type { AnimationState, CssElement, TransitionState } from './css-events-types';
import { ACTIVE_ANIMATIONS, ACTIVE_TRANSITIONS, CSS_EVENTS_CLOCK, DIRTY } from './css-events-state';
import {
  fireAnimation,
  fireTransition,
  finishAnimation,
  removeTransition,
} from './css-events-events';
import { updateElement } from './css-events-update';
import { now } from './state';

function evaluateTransitions(at: number): void {
  var snapshot: TransitionState[] = [];
  ACTIVE_TRANSITIONS.forEach(function (record) {
    snapshot.push(record);
  });
  for (var i = 0; i < snapshot.length; i++) {
    var record = snapshot[i]!;
    if (record.cancelled || record.removed) continue;
    var element = record.element as CssElement;
    var elapsed = at - record.start;
    if (!record.firedRun) {
      record.firedRun = true;
      fireTransition(element, record, 'transitionrun', Math.max(0, elapsed) / 1000);
      if (record.cancelled || record.removed) continue;
    }
    if (!record.firedStart && elapsed >= record.delay) {
      record.firedStart = true;
      fireTransition(element, record, 'transitionstart', Math.max(0, record.delay) / 1000);
      if (record.cancelled || record.removed) continue;
    }
    var endTime = record.delay + record.duration;
    if (!record.firedEnd && elapsed >= endTime) {
      record.firedEnd = true;
      var seconds = Math.max(0, endTime) / 1000;
      removeTransition(element, record);
      fireTransition(element, record, 'transitionend', seconds);
    }
  }
}

function evaluateAnimations(at: number): void {
  var snapshot: AnimationState[] = [];
  ACTIVE_ANIMATIONS.forEach(function (record) {
    snapshot.push(record);
  });
  for (var i = 0; i < snapshot.length; i++) {
    var record = snapshot[i]!;
    if (record.cancelled || record.removed || record.finished) continue;
    var element = record.element;
    var elapsed = at - record.start;
    var activeTime = elapsed - record.delay;
    if (!record.started) {
      if (activeTime < 0) continue;
      record.started = true;
      fireAnimation(record, 'animationstart', 0);
      if (record.cancelled || record.removed) continue;
      elapsed = at - record.start;
      activeTime = elapsed - record.delay;
    }
    var total = record.duration * record.iterations;
    while (
      record.iterations !== Infinity &&
      record.nextIteration < record.iterations &&
      record.duration > 0 &&
      activeTime >= record.nextIteration * record.duration
    ) {
      var iterationIndex = record.nextIteration;
      record.nextIteration += 1;
      fireAnimation(record, 'animationiteration', (iterationIndex * record.duration) / 1000);
      if (record.cancelled || record.removed) break;
    }
    if (record.cancelled || record.removed) continue;
    if (record.iterations !== Infinity && activeTime >= total) {
      finishAnimation(record);
      fireAnimation(record, 'animationend', Math.max(0, total) / 1000);
    }
  }
}

function scheduleWake(): void {
  var earliest = Infinity;
  ACTIVE_TRANSITIONS.forEach(function (record) {
    if (record.cancelled || record.removed) return;
    var end = record.start + record.delay + record.duration;
    if (!record.firedRun) {
      if (record.start < earliest) earliest = record.start;
    }
    if (!record.firedStart) {
      var startAt = record.start + record.delay;
      if (startAt < earliest) earliest = startAt;
    }
    if (!record.firedEnd && end < earliest) earliest = end;
  });
  ACTIVE_ANIMATIONS.forEach(function (record) {
    if (record.cancelled || record.removed || record.finished) return;
    if (!record.started) {
      var startAt = record.start + record.delay;
      if (startAt < earliest) earliest = startAt;
      return;
    }
    if (record.iterations === Infinity) return;
    var nextAt: number;
    if (record.nextIteration < record.iterations) {
      nextAt = record.start + record.delay + record.nextIteration * record.duration;
    } else {
      nextAt = record.start + record.delay + record.duration * record.iterations;
    }
    if (nextAt < earliest) earliest = nextAt;
  });
  if (earliest === Infinity) return;
  if (CSS_EVENTS_CLOCK.wakeTimer !== null && CSS_EVENTS_CLOCK.wakeAt <= earliest) return;
  if (CSS_EVENTS_CLOCK.wakeTimer !== null) clearTimeout(CSS_EVENTS_CLOCK.wakeTimer);
  CSS_EVENTS_CLOCK.wakeAt = earliest;
  var delay = Math.max(0, earliest - Date.now());
  CSS_EVENTS_CLOCK.wakeTimer = setTimeout(function () {
    CSS_EVENTS_CLOCK.wakeTimer = null;
    CSS_EVENTS_CLOCK.wakeAt = Infinity;
    flush();
  }, delay);
}

export function flush(extra?: CssElement): void {
  if (CSS_EVENTS_CLOCK.flushing) return;
  CSS_EVENTS_CLOCK.flushing = true;
  try {
    var at = now();
    if (DIRTY.size > 0) {
      var dirtyList: CssElement[] = [];
      DIRTY.forEach(function (element) {
        dirtyList.push(element);
      });
      DIRTY.clear();
      for (var i = 0; i < dirtyList.length; i++) updateElement(dirtyList[i]!);
    }
    if (extra !== undefined && extra !== null) updateElement(extra);
    evaluateTransitions(at);
    evaluateAnimations(at);
    scheduleWake();
  } finally {
    CSS_EVENTS_CLOCK.flushing = false;
  }
}
