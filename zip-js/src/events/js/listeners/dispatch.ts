import { host as zipHost } from 'zip:host';
import { Event } from './event';
import { FileReader } from './file-reader';
import {
  states,
  STATE,
  eventAccessor,
  invalidState,
  isNode,
  treeRoot,
  isShadowRoot,
  assignedSlotOf,
  eventParent,
  isClosedRoot,
  retarget,
  shadowIncludingInside,
  realmGlobalOf,
  isActiveGlobal,
  isActiveTarget,
  keyOf,
  listFor,
  removeListener,
  PASSIVE_INPUT_TYPES,
  addEventListener,
  removeEventListener,
  callListener,
  realmError,
  reportException,
  windowEventIsOurs,
  setEventForRealm,
} from './state';
import type {
  HandlerFn,
  EventLike,
  NodeLike,
  EventState,
  EventInitDict,
  EventPathItem,
} from './types';

export function EventTarget() {}

// `Window` inherits `EventTarget`, so WebIDL makes `EventTarget.prototype` an
// immutable prototype exotic object that stays extensible.
var immutableProtoObject = (zipHost as unknown as { __zipImmutablePrototypeObject?: () => object })
  .__zipImmutablePrototypeObject;
if (typeof immutableProtoObject === 'function') {
  (EventTarget as unknown as { prototype: object }).prototype = immutableProtoObject();
}

EventTarget.prototype.addEventListener = addEventListener;
EventTarget.prototype.removeEventListener = removeEventListener;
EventTarget.prototype.dispatchEvent = dispatchEvent;
Object.defineProperty(EventTarget.prototype, 'constructor', {
  value: EventTarget,
  writable: true,
  configurable: true,
});

// A FileReader with the state constants of the interface and the basic
// Blob read methods.

// Trusted animation and transition events also reach listeners registered
// under the legacy WebKit prefixed event type, unless the same target has an
// unprefixed listener for the event.
var LEGACY_EVENT_TYPES: Record<string, string> = {
  animationstart: 'webkitAnimationStart',
  animationiteration: 'webkitAnimationIteration',
  animationend: 'webkitAnimationEnd',
  transitionrun: 'webkitTransitionRun',
  transitionstart: 'webkitTransitionStart',
  transitionend: 'webkitTransitionEnd',
  transitioncancel: 'webkitTransitionCancel',
};

type LegacyEventCtor = new (type: string, eventInitDict?: Record<string, unknown>) => EventLike;
type LegacyScope = {
  AnimationEvent?: LegacyEventCtor;
  TransitionEvent?: LegacyEventCtor;
};

function legacyEventFor(
  event: EventLike,
  state: EventState,
  legacyType: string,
  currentTarget: unknown,
): EventLike | null {
  var scope = globalThis as unknown as LegacyScope;
  var isAnimation = legacyType.indexOf('animation') !== -1;
  var Ctor = isAnimation ? scope.AnimationEvent : scope.TransitionEvent;
  if (typeof Ctor !== 'function') return null;
  var fields = state as unknown as Record<string, unknown>;
  var init: Record<string, unknown> = {
    bubbles: state.bubbles,
    cancelable: state.cancelable,
    composed: state.composed,
    elapsedTime: fields['elapsedTime'] === undefined ? 0 : fields['elapsedTime'],
    pseudoElement: fields['pseudoElement'] === undefined ? '' : fields['pseudoElement'],
  };
  if (isAnimation) {
    init['animationName'] = fields['animationName'] === undefined ? '' : fields['animationName'];
  } else {
    init['propertyName'] = fields['propertyName'] === undefined ? '' : fields['propertyName'];
  }
  var legacy = new Ctor(legacyType, init);
  var legacyState = states.get(legacy as unknown as object);
  if (legacyState !== undefined) {
    legacyState.target = state.target;
    legacyState.currentTarget = currentTarget;
    legacyState.phase = state.phase;
    legacyState.path = state.path;
    legacyState.trusted = true;
  }
  return legacy;
}

function invokeLegacy(
  event: EventLike,
  state: EventState,
  currentTarget: unknown,
  key: string,
  phase: unknown,
  shows: unknown,
) {
  var legacyType = LEGACY_EVENT_TYPES[state.type];
  if (legacyType === undefined) return;
  if (!isActiveTarget(currentTarget)) return;
  var legacyList = listFor(key, legacyType, false);
  var inline = phase === 3 ? dynamicContentHandler(currentTarget, legacyType) : null;
  if (
    inline !== null &&
    (!isActiveTarget(currentTarget) || !isActiveGlobal(realmGlobalOf(inline)))
  ) {
    inline = null;
  }
  if (inline === null && (legacyList === null || legacyList.length === 0)) return;
  var legacy = legacyEventFor(event, state, legacyType, currentTarget);
  if (legacy === null) return;
  var legacyState = states.get(legacy as unknown as object)!;
  if (inline !== null) {
    legacyState.currentTarget = currentTarget;
    try {
      if (typeof zipHost.__zipPushRealmGlobal === 'function') {
        zipHost.__zipPushRealmGlobal(realmGlobalOf(inline), true);
      }
      try {
        inline.call(currentTarget, legacy);
      } finally {
        if (typeof zipHost.__zipPopRealmGlobal === 'function') {
          zipHost.__zipPopRealmGlobal();
        }
      }
    } catch (error) {
      legacyState.errors += 1;
      var inlineRealm = realmGlobalOf(inline);
      reportException(realmError(error, inlineRealm), inlineRealm);
    }
    if (legacyState.stopImmediate) return;
  }
  if (legacyList === null || legacyList.length === 0) return;
  var snapshot = legacyList.slice();
  for (var i = 0; i < snapshot.length; i += 1) {
    var listener = snapshot[i]!;
    if (listener.removed) continue;
    if (phase === 1 && !listener.capture) continue;
    if (phase === 3 && listener.capture) continue;
    if (!isActiveTarget(currentTarget)) return;
    if (!isActiveGlobal(listener.realm)) continue;
    if (listener.once) removeListener(key, legacyType, listener);
    legacyState.currentTarget = currentTarget;
    legacyState.passive = listener.passive;
    try {
      try {
        if (typeof zipHost.__zipPushRealmGlobal === 'function') {
          var incumbentRealm =
            listener.incumbent !== undefined && listener.incumbent !== null
              ? listener.incumbent
              : listener.realm;
          zipHost.__zipPushRealmGlobal(
            incumbentRealm === undefined ? globalThis : incumbentRealm,
            true,
          );
        }
        try {
          callListener(listener, currentTarget, legacy);
        } finally {
          if (typeof zipHost.__zipPopRealmGlobal === 'function') {
            zipHost.__zipPopRealmGlobal();
          }
        }
      } catch (error) {
        legacyState.errors += 1;
        reportException(realmError(error, listener.realm), listener.realm);
      }
    } finally {
      legacyState.passive = false;
    }
    if (legacyState.stopImmediate) return;
  }
}

export function invoke(
  event: EventLike,
  state: EventState,
  currentTarget: unknown,
  phase: unknown,
  shows: unknown,
) {
  if (state.stop) return;
  var key = keyOf(currentTarget);
  if (key === null) return;
  var list = listFor(key, state.type, false);
  if (state.trusted === true && LEGACY_EVENT_TYPES[state.type] !== undefined) {
    var unprefixedInline = dynamicContentHandler(currentTarget, state.type);
    var hasUnprefixed = unprefixedInline !== null;
    if (!hasUnprefixed && list !== null) {
      for (var ui = 0; ui < list.length; ui += 1) {
        if (!list[ui]!.removed) {
          hasUnprefixed = true;
          break;
        }
      }
    }
    if (!hasUnprefixed) invokeLegacy(event, state, currentTarget, key, phase, shows);
  }
  // A content attribute handler is a listener that does not capture, so it
  // runs with the bubble listeners, in the place of its first write.
  var inline = phase === 3 ? dynamicContentHandler(currentTarget, state.type) : null;
  if (
    inline !== null &&
    (!isActiveTarget(currentTarget) || !isActiveGlobal(realmGlobalOf(inline)))
  ) {
    inline = null;
  }
  if (inline === null && (list === null || list.length === 0)) return;
  if (inline !== null) {
    state.currentTarget = currentTarget;
    var inlineRestore = null;
    if (shows) {
      var hidden =
        state.shadowHidden !== undefined && state.shadowHidden.has(currentTarget as object);
      inlineRestore = setEventForRealm(realmGlobalOf(inline), hidden ? undefined : event);
    }
    try {
      try {
        if (typeof zipHost.__zipPushRealmGlobal === 'function') {
          zipHost.__zipPushRealmGlobal(realmGlobalOf(inline), true);
        }
        try {
          inline.call(currentTarget, event);
        } finally {
          if (typeof zipHost.__zipPopRealmGlobal === 'function') {
            zipHost.__zipPopRealmGlobal();
          }
        }
      } catch (error) {
        state.errors += 1;
        var inlineRealm = realmGlobalOf(inline);
        reportException(realmError(error, inlineRealm), inlineRealm);
      }
    } finally {
      if (inlineRestore !== null) inlineRestore();
    }
    if (state.stopImmediate) return;
  }
  if (list === null || list.length === 0) return;
  var snapshot = list.slice();
  for (var i = 0; i < snapshot.length; i += 1) {
    var listener = snapshot[i]!;
    if (listener.removed) continue;
    if (phase === 1 && !listener.capture) continue;
    if (phase === 3 && listener.capture) continue;
    if (!isActiveTarget(currentTarget)) return;
    if (!isActiveGlobal(listener.realm)) continue;
    if (listener.once) removeListener(key, state.type, listener);
    state.currentTarget = currentTarget;
    state.passive = listener.passive;
    var listenerRestore = null;
    if (shows) {
      var hiddenTarget =
        state.shadowHidden !== undefined && state.shadowHidden.has(currentTarget as object);
      listenerRestore = setEventForRealm(listener.realm, hiddenTarget ? undefined : event);
    }
    try {
      try {
        if (typeof zipHost.__zipPushRealmGlobal === 'function') {
          var incumbentRealm =
            listener.incumbent !== undefined && listener.incumbent !== null
              ? listener.incumbent
              : listener.realm;
          zipHost.__zipPushRealmGlobal(
            incumbentRealm === undefined ? globalThis : incumbentRealm,
            true,
          );
        }
        try {
          callListener(listener, currentTarget, event);
        } finally {
          if (typeof zipHost.__zipPopRealmGlobal === 'function') {
            zipHost.__zipPopRealmGlobal();
          }
        }
      } catch (error) {
        state.errors += 1;
        reportException(realmError(error, listener.realm), listener.realm);
      }
      // A script's `click()` runs its dispatch with the calling script still
      // on the stack, so a microtask does not run yet: it waits for the outer
      // callback to finish. Without this guard a microtask queued during the
      // click would call `click()` again on the same button and be refused.
      var clickInProgress =
        zipHost.__zipClickInProgress !== null && zipHost.__zipClickInProgress !== undefined;
      // A click finishes its activation behavior after the dispatch, so its
      // microtasks wait until the checkedness of the control is final.
      var nestedAbort = typeof zipHost.__zipAbortDepth === 'number' && zipHost.__zipAbortDepth > 1;
      var reportingError =
        typeof zipHost.__zipReportInProgress === 'number' && zipHost.__zipReportInProgress > 0;
      if (
        !clickInProgress &&
        !nestedAbort &&
        !reportingError &&
        state.type !== 'click' &&
        typeof zipHost.__zipPerformMicrotaskCheckpoint === 'function'
      ) {
        try {
          zipHost.__zipPerformMicrotaskCheckpoint();
        } catch (ignored) {}
      }
      // A browser runs the microtask checkpoint after a callback and before
      // it clears the current event, so a promise that an `error` listener
      // resolves still sees `window.event`.
    } finally {
      if (listenerRestore !== null) {
        // A promise that an `error` listener resolves runs its microtasks
        // before the dispatch clears the current event, as a browser does.
        if (state.type === 'error' && listener.realm !== globalThis) {
          // A cross-realm listener may resolve a promise that reads
          // `window.event` of its own realm. Keep that value until the
          // microtasks run, then clear it in the next task.
          var restoreRealm = listener.realm === undefined ? globalThis : listener.realm;
          if (typeof (restoreRealm as { setTimeout?: unknown }).setTimeout === 'function') {
            (
              restoreRealm as { setTimeout: (callback: () => void, ms: number) => unknown }
            ).setTimeout(listenerRestore, 0);
          }
        } else {
          listenerRestore();
        }
      }
    }
    state.passive = false;
    if (state.stopImmediate) return;
  }
}

// A `submit` or `reset` event that a form fires stays out of a form around it:
// an inner form submits or resets on its own (HTML standard). Nested forms are
// invalid markup, but the tree can hold them.
export function stopsAtAncestorForm(currentTarget: unknown, state: EventState) {
  if (state.type !== 'submit' && state.type !== 'reset') return false;
  if (currentTarget === null || currentTarget === undefined) return false;
  if (currentTarget === state.target) return false;
  var currentRecord = currentTarget as NodeLike;
  if (currentRecord.nodeType !== 1) return false;
  return currentRecord.localName === 'form';
}

export var SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
export var USE_POINTER_OVER = new WeakMap();

export function useTargetForEvent(use: unknown) {
  var useRecord = use as NodeLike;
  if (
    use === null ||
    use === undefined ||
    useRecord.nodeType !== 1 ||
    useRecord.namespaceURI !== SVG_NAMESPACE ||
    useRecord.localName !== 'use'
  ) {
    return null;
  }
  var href = typeof useRecord.getAttribute === 'function' ? useRecord.getAttribute('href') : null;
  if (
    (href === null || href === undefined || href === '') &&
    typeof useRecord.getAttributeNS === 'function'
  ) {
    href = useRecord.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
  }
  if (typeof href !== 'string' || href.charAt(0) !== '#') return null;
  var document_ = useRecord.ownerDocument as NodeLike | null | undefined;
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.getElementById !== 'function'
  ) {
    return null;
  }
  return document_.getElementById(href.slice(1));
}

export function useHandlesEvent(use: unknown, type: string) {
  if (dynamicContentHandler(use, type) !== null) return true;
  var key = keyOf(use);
  if (key === null) return false;
  var list = listFor(key, type, false);
  return list !== null && list.length > 0;
}

export function forwardUsePointerEvent(target: unknown, state: EventState) {
  if (state.type !== 'click' && state.type !== 'mouseover') return;
  if (useHandlesEvent(target, state.type)) return;
  var referenced = useTargetForEvent(target);
  if (referenced === null) return;
  try {
    function dispatchCopy(type: string) {
      var copy = new (Event as unknown as new (type: string, init?: EventInitDict) => object)(
        type,
        {
          bubbles: false,
          cancelable: state.cancelable,
        },
      );
      var copyState = states.get(copy);
      if (copyState !== undefined) copyState.trusted = state.trusted;
      (referenced as { dispatchEvent: (event: unknown) => boolean }).dispatchEvent(copy);
    }
    if (state.type === 'click' && USE_POINTER_OVER.get(target as object) !== true) {
      dispatchCopy('mouseover');
    }
    if (state.type === 'mouseover') USE_POINTER_OVER.set(target as object, true);
    dispatchCopy(state.type);
    if (state.type === 'click') USE_POINTER_OVER.delete(target as object);
  } catch (error) {}
}

function appendEventPathItem(
  items: EventPathItem[],
  invocationTarget: unknown,
  shadowAdjustedTarget: unknown,
  relatedTarget: unknown,
  touchTargets: unknown[],
  slotInClosedTree: boolean,
) {
  items.push({
    invocationTarget: invocationTarget,
    invocationTargetInShadowTree:
      isNode(invocationTarget) && isShadowRoot(treeRoot(invocationTarget)),
    shadowAdjustedTarget: shadowAdjustedTarget,
    relatedTarget: relatedTarget,
    touchTargets: touchTargets,
    rootOfClosedTree: isClosedRoot(invocationTarget),
    slotInClosedTree: slotInClosedTree,
  });
}

function retargetTouchTargets(touchTargets: unknown[], against: unknown) {
  var out: unknown[] = [];
  for (var index = 0; index < touchTargets.length; index += 1) {
    out.push(retarget(touchTargets[index], against));
  }
  return out;
}

function prepareInvoke(state: EventState, items: EventPathItem[], index: number) {
  var targetIndex = index;
  while (targetIndex > 0 && items[targetIndex]!.shadowAdjustedTarget === null) {
    targetIndex -= 1;
  }
  state.target = items[targetIndex]!.shadowAdjustedTarget;
  // A ToggleEvent or CommandEvent keeps its source off `relatedTarget`: the
  // property stays undefined, while the path still stops at the source's
  // shadow-including tree (HTML standard).
  if (state.sourceRetargets !== true) state.relatedTarget = items[index]!.relatedTarget;
  state.touchTargetList = items[index]!.touchTargets;
}

export function dispatchEvent(this: unknown, event: EventLike) {
  var state = states.get(event);
  if (state === undefined && event !== null && typeof event === 'object') {
    state = (event as unknown as Record<symbol, EventState>)[STATE];
  }
  if (state === undefined) {
    throw new TypeError(
      "Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'.",
    );
  }
  if (state.dispatching) {
    throw invalidState('The event is already being dispatched.');
  }
  if (!state.initialized) {
    throw invalidState('The event has not been initialized.');
  }
  // A trusted event is trusted on the dispatch the agent makes for it. A
  // script that dispatches it again makes it untrusted (DOM standard).
  if (state.trusted === true && state.freshTrust !== true) {
    state.trusted = false;
  }
  state.freshTrust = false;
  var target = this === null || this === undefined ? globalThis : this;
  if (keyOf(target) === null) return true;
  // A canceled event whose target is its own retargeted related target
  // returns false with no listener and clears its target state.
  var earlyRelated = state.relatedTarget;
  if (state.canceled && target === retarget(earlyRelated, target) && target !== earlyRelated) {
    state.target = null;
    if (earlyRelated !== undefined) state.relatedTarget = null;
    state.path = [];
    return false;
  }
  // The pointer motion sets the hover target of the page, which `:hover`
  // matches on the target and its flat-tree ancestors.
  if (state.type === 'mousemove' || state.type === 'pointermove' || state.type === 'mouseover') {
    try {
      var hoverRoot: object = globalThis;
      var hoverTop = (globalThis as unknown as { top?: object }).top;
      if (hoverTop !== null && hoverTop !== undefined && typeof hoverTop === 'object') {
        hoverRoot = hoverTop;
      }
      var hoverState = listenerWindowState(hoverRoot);
      if (hoverState['hoverTarget'] !== target) {
        hoverState['hoverTarget'] = target;
        hoverState['hoverGeneration'] = Number(hoverState['hoverGeneration'] || 0) + 1;
      }
      var interestHook = (zipHost as unknown as { __zipInterestInvoke?: unknown })
        .__zipInterestInvoke;
      if (
        typeof interestHook === 'function' &&
        isNode(target) &&
        (target as NodeLike & { nodeType?: number }).nodeType === 1
      ) {
        (interestHook as (element: unknown) => void)(target);
      }
    } catch (error) {}
  }
  if (state.type === 'focus' && isNode(target)) {
    try {
      var focusInterest = (zipHost as unknown as { __zipInterestFocus?: unknown })
        .__zipInterestFocus;
      if (typeof focusInterest === 'function') {
        (focusInterest as (element: unknown) => void)(target);
      }
    } catch (error) {}
  }
  forwardUsePointerEvent(target, state);
  // Build the event path as the DOM standard says: each item names its
  // invocation target, the shadow-adjusted target of the tree it belongs to
  // and the related target retargeted against it. A path stops at the shadow
  // root when the target and the related target retarget to the same object,
  // so a shadow tree does not leak spurious related events outside itself.
  var sourceRelated =
    state.sourceRetargets === true && state.source !== null && state.source !== undefined;
  var originalRelated = sourceRelated ? state.source : state.relatedTarget;
  var originalTouches = Array.isArray(state.touchTargetList) ? state.touchTargetList : [];
  var relatedAtTarget = retarget(originalRelated, target);
  var items: EventPathItem[] = [];
  var clearTargets = false;
  // A source-bearing event starts its path at the target even when the
  // source retargets to the target: a button in a shadow tree can target its
  // own host (commandfor, HTML standard). Only the walk outwards stops at the
  // source's tree.
  if (sourceRelated || target !== relatedAtTarget || target === originalRelated) {
    appendEventPathItem(
      items,
      target,
      target,
      relatedAtTarget,
      retargetTouchTargets(originalTouches, target),
      false,
    );
    var adjustedTarget = target;
    var slottable: unknown = assignedSlotOf(target) !== null ? target : null;
    var slotInClosedTree = false;
    var parent: unknown = eventParent(target, target, state.composed);
    while (parent !== null) {
      if (slottable !== null) {
        slottable = null;
        if (isClosedRoot(treeRoot(parent))) slotInClosedTree = true;
      }
      if (assignedSlotOf(parent) !== null) slottable = parent;
      var parentRelated = retarget(originalRelated, parent);
      var parentTouches = retargetTouchTargets(originalTouches, parent);
      if (!isNode(parent) || shadowIncludingInside(treeRoot(adjustedTarget), parent)) {
        appendEventPathItem(items, parent, null, parentRelated, parentTouches, slotInClosedTree);
      } else if (parent === parentRelated) {
        parent = null;
      } else {
        adjustedTarget = parent;
        appendEventPathItem(
          items,
          parent,
          adjustedTarget,
          parentRelated,
          parentTouches,
          slotInClosedTree,
        );
      }
      if (parent !== null) parent = eventParent(parent, target, state.composed);
      slotInClosedTree = false;
    }
    var clearItem: EventPathItem | null = null;
    for (var clearIndex = items.length - 1; clearIndex >= 0; clearIndex -= 1) {
      if (items[clearIndex]!.shadowAdjustedTarget !== null) {
        clearItem = items[clearIndex]!;
        break;
      }
    }
    if (clearItem !== null) {
      var clearCandidates = [clearItem.shadowAdjustedTarget, clearItem.relatedTarget].concat(
        clearItem.touchTargets,
      );
      for (var clearAt = 0; clearAt < clearCandidates.length; clearAt += 1) {
        var candidate = clearCandidates[clearAt];
        if (isNode(candidate) && isShadowRoot(treeRoot(candidate))) {
          clearTargets = true;
          break;
        }
      }
    }
  }
  var path = items.map(function (item) {
    return item.invocationTarget;
  });
  // A trusted mouse event or click does not reach a disabled form control
  // or its ancestors. A child below a disabled control still receives it.
  var clickFilterActive =
    state.trusted === true ||
    (state.type === 'click' &&
      zipHost.__zipClickInProgress !== null &&
      zipHost.__zipClickInProgress !== undefined);
  if (
    clickFilterActive &&
    (state.type === 'mousedown' ||
      state.type === 'mouseup' ||
      state.type === 'click' ||
      state.type === 'dblclick') &&
    typeof zipHost.__zipDisabledMouseTarget === 'function'
  ) {
    var disabledAt = -1;
    for (var disabledIndex = 0; disabledIndex < path.length; disabledIndex += 1) {
      if (zipHost.__zipDisabledMouseTarget(path[disabledIndex]) === true) {
        disabledAt = disabledIndex;
        break;
      }
    }
    if (disabledAt === 0) {
      state.target = null;
      state.path = [];
      return true;
    }
    if (disabledAt > 0) {
      path = path.slice(0, disabledAt);
      items = items.slice(0, disabledAt);
    }
  }
  // A wheel or touch event from the input pipeline is not cancelable when a
  // passive listener on its path handles it, because the browser cannot wait
  // for that listener to cancel. A script-made event keeps its own flag.
  if (
    state.trusted === true &&
    state.cancelable === true &&
    PASSIVE_INPUT_TYPES[state.type] === true
  ) {
    for (var scan = 0; scan < path.length; scan += 1) {
      var scanKey = keyOf(path[scan]);
      if (scanKey === null) continue;
      var scanList = listFor(scanKey, state.type, false);
      if (scanList === null) continue;
      for (var at = 0; at < scanList.length; at += 1) {
        if (scanList[at]!.passive && !scanList[at]!.removed) {
          state.cancelable = false;
          break;
        }
      }
      if (!state.cancelable) break;
    }
  }

  // The activation behavior of a click event runs with the dispatch: the
  // target or the nearest ancestor that has one takes its new state before
  // the listeners run, and the rest of the behavior runs after them.
  var activation = null;
  if (state.type === 'click' && typeof zipHost.__zipClickSetup === 'function') {
    try {
      activation = zipHost.__zipClickSetup(path, state.bubbles, event);
    } catch (error) {
      activation = null;
    }
  }
  // The stop flags keep the value they had before the dispatch: a listener
  // that called stopPropagation before it sent the event stops everything,
  // as a browser does.
  var showsDispatch = eventAccessor !== null && windowEventIsOurs();
  state.path = items.slice();
  state.shadowHidden = new WeakSet();
  for (var hiddenIndex = 0; hiddenIndex < items.length; hiddenIndex += 1) {
    var hiddenItem = items[hiddenIndex]!;
    if (
      hiddenItem.invocationTargetInShadowTree &&
      hiddenItem.invocationTarget !== null &&
      (typeof hiddenItem.invocationTarget === 'object' ||
        typeof hiddenItem.invocationTarget === 'function')
    ) {
      state.shadowHidden.add(hiddenItem.invocationTarget as object);
    }
  }
  state.phase = 0;
  var dispatchTarget = items.length > 0 ? items[0]!.invocationTarget : target;
  state.currentTarget = null;
  state.dispatching = true;
  try {
    var index;
    for (index = items.length - 1; index >= 0; index -= 1) {
      var captureItem = items[index]!;
      state.phase = captureItem.shadowAdjustedTarget !== null ? 2 : 1;
      prepareInvoke(state, items, index);
      invoke(event, state, captureItem.invocationTarget, 1, showsDispatch);
    }
    for (index = 0; index < items.length; index += 1) {
      var bubbleItem = items[index]!;
      if (bubbleItem.shadowAdjustedTarget !== null) {
        state.phase = 2;
      } else {
        if (!state.bubbles) continue;
        state.phase = 3;
      }
      if (stopsAtAncestorForm(bubbleItem.invocationTarget, state)) break;
      prepareInvoke(state, items, index);
      invoke(event, state, bubbleItem.invocationTarget, 3, showsDispatch);
    }
  } finally {
    if (clearTargets) {
      state.target = null;
      if (!sourceRelated) state.relatedTarget = null;
      state.touchTargetList = [];
    }
    // The source of a ToggleEvent or CommandEvent retargets against the
    // target's document once dispatch ends, as the HTML standard says.
    if (state.sourceRetargets === true && state.source !== null && state.source !== undefined) {
      var targetNode = dispatchTarget as unknown as { ownerDocument?: unknown } | null;
      var targetDocument =
        targetNode !== null && targetNode !== undefined
          ? targetNode.ownerDocument || targetNode
          : null;
      if (
        targetDocument !== null &&
        targetDocument !== undefined &&
        typeof targetDocument === 'object'
      ) {
        state.source = retarget(state.source, targetDocument);
      }
    }
    state.shadowHidden = undefined;
    state.dispatching = false;
    state.stop = false;
    state.stopImmediate = false;
    state.currentTarget = null;
    state.phase = 0;
    state.passive = false;
    state.path = [];
  }
  // The rest of the activation behavior runs after the dispatch, so a
  // listener sees the event in its finished state. A listener can give the
  // element an activation behavior it did not have before, as an input whose
  // type becomes submit, so read the behavior again when none was set up.
  if (
    activation === null &&
    state.type === 'click' &&
    typeof zipHost.__zipClickLate === 'function'
  ) {
    try {
      activation = zipHost.__zipClickLate(path, state.bubbles, event);
    } catch (error) {
      activation = null;
    }
  }
  if (activation !== null && typeof zipHost.__zipClickFinish === 'function') {
    try {
      zipHost.__zipClickFinish(activation, event, state.canceled, path);
    } catch (error) {
      state.errors += 1;
    }
  }
  return !state.canceled;
}

let contentHandlerImpl: ((target: unknown, type: string) => HandlerFn | null) | null = null;

// Registers the content attribute handler reader, which lives in the handler
// module; the dispatch reads it through this hook so the handler module loads
// after the event classes.
export function setContentHandler(read: (target: unknown, type: string) => HandlerFn | null): void {
  contentHandlerImpl = read;
}

function dynamicContentHandler(target: unknown, type: string): HandlerFn | null {
  return contentHandlerImpl === null ? null : contentHandlerImpl(target, type);
}

import { windowState as listenerWindowState } from '../../../shared/window-state';

listenerWindowState(globalThis)['performMicrotaskCheckpoint'] = function () {
  if (typeof zipHost.__zipPerformMicrotaskCheckpoint === 'function') {
    zipHost.__zipPerformMicrotaskCheckpoint();
  }
};
