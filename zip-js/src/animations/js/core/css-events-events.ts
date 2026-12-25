import { windowState } from '../../../shared/window-state';
import type { AnimationState, CssElement, TransitionState } from './css-events-types';
import {
  ACTIVE_ANIMATIONS,
  ACTIVE_TRANSITIONS,
  CSS_ANIMATIONS,
  CSS_TRANSITIONS,
} from './css-events-state';
import { clearStartKey } from './css-events-specs';

function trustEvent(event: unknown): void {
  var trust = windowState(globalThis)['trustEvent'];
  if (typeof trust === 'function') {
    try {
      (trust as (event: unknown) => unknown)(event);
    } catch (error) {}
  }
}

function dispatch(event: unknown, element: CssElement): void {
  if (typeof element.dispatchEvent !== 'function') return;
  try {
    element.dispatchEvent(event);
  } catch (error) {}
}

interface EventScope {
  AnimationEvent?: new (type: string, init?: Record<string, unknown>) => unknown;
  TransitionEvent?: new (type: string, init?: Record<string, unknown>) => unknown;
  Event?: new (type: string, init?: Record<string, unknown>) => unknown;
}

function makeAnimationEvent(type: string, name: string, elapsedSeconds: number): unknown {
  var scope = globalThis as unknown as EventScope;
  var init = {
    bubbles: true,
    cancelable: false,
    composed: false,
    animationName: name,
    elapsedTime: elapsedSeconds,
    pseudoElement: '',
  };
  var event =
    typeof scope.AnimationEvent === 'function'
      ? new scope.AnimationEvent(type, init)
      : typeof scope.Event === 'function'
        ? new scope.Event(type, init)
        : null;
  if (event !== null) trustEvent(event);
  return event;
}

function makeTransitionEvent(type: string, property: string, elapsedSeconds: number): unknown {
  var scope = globalThis as unknown as EventScope;
  var init = {
    bubbles: true,
    cancelable: false,
    composed: false,
    propertyName: property,
    elapsedTime: elapsedSeconds,
    pseudoElement: '',
  };
  var event =
    typeof scope.TransitionEvent === 'function'
      ? new scope.TransitionEvent(type, init)
      : typeof scope.Event === 'function'
        ? new scope.Event(type, init)
        : null;
  if (event !== null) trustEvent(event);
  return event;
}

export function fireAnimation(record: AnimationState, type: string, elapsedSeconds: number): void {
  dispatch(makeAnimationEvent(type, record.name, elapsedSeconds), record.element);
}

export function fireTransition(
  element: CssElement,
  record: TransitionState,
  type: string,
  elapsedSeconds: number,
): void {
  dispatch(makeTransitionEvent(type, record.property, elapsedSeconds), element);
}

export function removeTransition(element: CssElement, record: TransitionState): void {
  record.removed = true;
  ACTIVE_TRANSITIONS.delete(record);
  var list = CSS_TRANSITIONS.get(element);
  if (list !== undefined) {
    var index = list.indexOf(record);
    if (index !== -1) list.splice(index, 1);
  }
}

export function cancelTransition(element: CssElement, record: TransitionState): void {
  if (record.cancelled || record.removed) return;
  record.cancelled = true;
  var seconds = Math.max(0, Date.now() - record.start) / 1000;
  removeTransition(element, record);
  fireTransition(element, record, 'transitioncancel', seconds);
}

export function removeAnimation(record: AnimationState): void {
  record.removed = true;
  ACTIVE_ANIMATIONS.delete(record);
  clearStartKey(record.element, record);
  var holder = CSS_ANIMATIONS.get(record.element);
  if (holder !== undefined) {
    var index = holder.records.indexOf(record);
    if (index !== -1) holder.records.splice(index, 1);
  }
}

export function finishAnimation(record: AnimationState): void {
  record.finished = true;
  ACTIVE_ANIMATIONS.delete(record);
  clearStartKey(record.element, record);
}

export function cancelAnimation(record: AnimationState): void {
  if (record.cancelled || record.removed) return;
  record.cancelled = true;
  var elapsed = Math.max(0, Date.now() - record.start);
  removeAnimation(record);
  fireAnimation(record, 'animationcancel', elapsed / 1000);
}
