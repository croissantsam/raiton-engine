import { DISCRETE_PROPERTIES } from './transitions';
import type {
  AnimationState,
  CssElement,
  TransitionSpec,
  TransitionState,
} from './css-events-types';
import {
  ACTIVE_ANIMATIONS,
  ACTIVE_TRANSITIONS,
  CSS_ANIMATIONS,
  CSS_EVENTS_CLOCK,
  CSS_TRANSITIONS,
  PREVIOUS,
  TRANSITION_CANDIDATES,
} from './css-events-state';
import { cancelAnimation, cancelTransition } from './css-events-events';
import {
  clearStartKey,
  readAnimationSpecs,
  readBase,
  readTransitionSpecs,
  setStartKey,
  transitionSpecFor,
} from './css-events-specs';
import { now } from './state';

function currentTransitionSpec(specs: TransitionSpec[], property: string): TransitionSpec | null {
  return transitionSpecFor(specs, property);
}

export function initializePrevious(element: CssElement): Record<string, string> {
  var previous = PREVIOUS.get(element);
  if (previous !== undefined) return previous;
  previous = Object.create(null) as Record<string, string>;
  PREVIOUS.set(element, previous);
  for (var pref = 0; pref < TRANSITION_CANDIDATES.length; pref++) {
    var prefName = TRANSITION_CANDIDATES[pref]!;
    previous[prefName] = readBase(element, prefName);
  }
  return previous;
}

export function updateElement(rawElement: CssElement): void {
  if (CSS_EVENTS_CLOCK.flushing === false) return;
  var element = rawElement;
  var display = readBase(element, 'display');
  var hidden = display === 'none';
  var transitionSpecs = readTransitionSpecs(element);
  var animationSpecs = readAnimationSpecs(element);

  // Transitions: compare the new underlying values with the values of the
  // previous flush.
  var previous = initializePrevious(element);
  var candidates: string[] = [];
  var seen: Record<string, boolean> = Object.create(null);
  for (var s = 0; s < transitionSpecs.length; s++) {
    var specEntry = transitionSpecs[s]!;
    if (specEntry.property === 'all') {
      for (var c = 0; c < TRANSITION_CANDIDATES.length; c++) {
        var candidate = TRANSITION_CANDIDATES[c]!;
        if (seen[candidate] !== true) {
          seen[candidate] = true;
          candidates.push(candidate);
        }
      }
    } else if (seen[specEntry.property] !== true) {
      seen[specEntry.property] = true;
      candidates.push(specEntry.property);
    }
  }
  if (hidden) {
    var activeTransitions = ACTIVE_TRANSITIONS.values();
    var toCancel: TransitionState[] = [];
    var nextTransition = activeTransitions.next();
    while (nextTransition.done !== true) {
      if (nextTransition.value.element === element) toCancel.push(nextTransition.value);
      nextTransition = activeTransitions.next();
    }
    for (var tc = 0; tc < toCancel.length; tc++) cancelTransition(element, toCancel[tc]!);
  } else {
    for (var ci = 0; ci < candidates.length; ci++) {
      var property = candidates[ci]!;
      var current = readBase(element, property);
      var before = previous[property];
      previous[property] = current;
      if (before === undefined || before === '' || current === '' || before === current) continue;
      var spec = currentTransitionSpec(transitionSpecs, property);
      if (spec === null || spec.duration <= 0) continue;
      if (spec.property !== 'all' && spec.property !== property) continue;
      if (property === 'display' && spec.allowDiscrete !== true) continue;
      if (DISCRETE_PROPERTIES[property] === true && spec.allowDiscrete !== true) continue;
      // A new transition on a property cancels the one still running.
      var existing = CSS_TRANSITIONS.get(element);
      if (existing !== undefined) {
        for (var ei = existing.length - 1; ei >= 0; ei--) {
          if (existing[ei]!.property === property) cancelTransition(element, existing[ei]!);
        }
      }
      var start = now();
      var record: TransitionState = {
        property: property,
        element: element,
        from: before,
        to: current,
        start: start,
        duration: spec.duration,
        delay: spec.delay,
        easing: spec.easing,
        firedRun: false,
        firedStart: false,
        firedEnd: false,
        cancelled: false,
        removed: false,
        allowDiscrete: spec.allowDiscrete,
      };
      var list = CSS_TRANSITIONS.get(element);
      if (list === undefined) {
        list = [];
        CSS_TRANSITIONS.set(element, list);
      }
      list.push(record);
      ACTIVE_TRANSITIONS.add(record);
    }
  }
  // Cancel transitions whose property is no longer listed.
  var stillActive = CSS_TRANSITIONS.get(element);
  if (stillActive !== undefined) {
    var copy = stillActive.slice();
    for (var ai = 0; ai < copy.length; ai++) {
      var activeRecord = copy[ai]!;
      if (activeRecord.removed || activeRecord.cancelled) continue;
      if (hidden) {
        cancelTransition(element, activeRecord);
        continue;
      }
      var activeSpec = currentTransitionSpec(transitionSpecs, activeRecord.property);
      if (
        activeSpec === null ||
        (activeSpec.property !== 'all' && activeSpec.property !== activeRecord.property) ||
        activeSpec.duration !== activeRecord.duration ||
        activeSpec.delay !== activeRecord.delay ||
        activeSpec.easing !== activeRecord.easing
      ) {
        cancelTransition(element, activeRecord);
      }
    }
  }

  // Animations: keep the records that match the current animation list.
  var holder = CSS_ANIMATIONS.get(element);
  if (holder === undefined) {
    holder = { records: [] };
    CSS_ANIMATIONS.set(element, holder);
  }
  var used: AnimationState[] = [];
  if (!hidden) {
    for (var asi = 0; asi < animationSpecs.length; asi++) {
      var animation = animationSpecs[asi]!;
      if (animation.playState === 'paused') continue;
      var found: AnimationState | null = null;
      for (var ri = 0; ri < holder.records.length; ri++) {
        var existingRecord = holder.records[ri]!;
        if (
          existingRecord.removed ||
          existingRecord.cancelled ||
          existingRecord.slot !== asi ||
          existingRecord.name !== animation.name ||
          existingRecord.duration !== animation.duration ||
          existingRecord.easing !== animation.easing ||
          existingRecord.iterations !== animation.iterations ||
          existingRecord.direction !== animation.direction
        ) {
          continue;
        }
        found = existingRecord;
        break;
      }
      if (found === null) {
        var created: AnimationState = {
          element: element,
          name: animation.name,
          slot: asi,
          duration: animation.duration,
          delay: animation.delay,
          easing: animation.easing,
          iterations: animation.iterations,
          direction: animation.direction,
          start: now(),
          started: false,
          nextIteration: 1,
          finished: false,
          cancelled: false,
          removed: false,
          startKey: '',
        };
        holder.records.push(created);
        ACTIVE_ANIMATIONS.add(created);
        setStartKey(element, created, created.start);
        found = created;
      } else if (found.delay !== animation.delay) {
        clearStartKey(element, found);
        found.delay = animation.delay;
        setStartKey(element, found, found.start);
      }
      used.push(found);
    }
  }
  var oldRecords = holder.records.slice();
  for (var oi = 0; oi < oldRecords.length; oi++) {
    var old = oldRecords[oi]!;
    if (old.removed || old.cancelled) continue;
    if (used.indexOf(old) !== -1) continue;
    if (old.finished) {
      var finishedIndex = holder.records.indexOf(old);
      if (finishedIndex !== -1) holder.records.splice(finishedIndex, 1);
      clearStartKey(element, old);
      old.removed = true;
      continue;
    }
    cancelAnimation(old);
  }
}
