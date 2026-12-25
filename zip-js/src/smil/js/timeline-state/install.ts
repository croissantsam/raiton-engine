import { host as zipHost } from 'zip:host';
import type { SmilElement } from './types';
import {
  H,
  PREVIOUS,
  ROOT_STATE,
  WATCHED,
  bumpTimeline,
  currentTime,
  isElement,
  stateKey,
  svgRootFor,
} from './state';
import { allAnimations, isAnimationElement } from './values';
import { installMethods } from './methods';
import { interpolatePathData } from './path-interpolate';
import { recordEventTime } from './timeline';
import { scheduleTicker } from './events';
import { smilValue } from './value';
import { windowState } from '../../../shared/window-state';

export function install(): void {
  if (!H) return;
  // Listen for SMIL event listeners so a running timeline only ticks when
  // something waits for an event.
  type MarkedFunction = Function & {
    __zipSmilListener?: boolean;
    __zipSmilEventHook?: boolean;
    __zipSmilHook?: boolean;
  };
  function trackListeners() {
    if (typeof EventTarget !== 'function') return;
    var prototypes = [EventTarget.prototype];
    if (
      typeof Node === 'function' &&
      Object.prototype.hasOwnProperty.call(Node.prototype, 'addEventListener')
    ) {
      prototypes.push(Node.prototype);
    }
    for (var p = 0; p < prototypes.length; p++) {
      var prototype = prototypes[p]!;
      var original: MarkedFunction = prototype.addEventListener as unknown as MarkedFunction;
      if (typeof original !== 'function' || original.__zipSmilListener === true) continue;
      var wrapped: MarkedFunction = (function (base: MarkedFunction) {
        return function (this: unknown, type: unknown) {
          if (type === 'beginEvent' || type === 'repeatEvent' || type === 'endEvent') {
            if (this && WATCHED && !WATCHED.has(stateKey(this))) {
              WATCHED.add(stateKey(this));
              scheduleTicker();
            }
          }
          return base.apply(this, arguments as unknown as unknown[]);
        };
      })(original);
      wrapped.__zipSmilListener = true;
      (prototype as unknown as { addEventListener: unknown }).addEventListener = wrapped;
      var originalDispatch: MarkedFunction = prototype.dispatchEvent as unknown as MarkedFunction;
      if (typeof originalDispatch === 'function' && originalDispatch.__zipSmilEventHook !== true) {
        var wrappedDispatch: MarkedFunction = (function (baseDispatch: MarkedFunction) {
          return function (this: unknown, event: unknown) {
            var type =
              event && (event as { type?: unknown }).type !== undefined
                ? String((event as { type?: unknown }).type)
                : '';
            if (type !== '') {
              try {
                recordEventTime(this, type);
              } catch (error) {}
            }
            return baseDispatch.apply(this, arguments as unknown as unknown[]);
          };
        })(originalDispatch);
        wrappedDispatch.__zipSmilEventHook = true;
        (prototype as unknown as { dispatchEvent: unknown }).dispatchEvent = wrappedDispatch;
      }
    }
  }

  function installAttributeHook(): void {
    var original: MarkedFunction = zipHost.__zipAttributeSet as unknown as MarkedFunction;
    if (typeof original !== 'function' || original.__zipSmilHook === true) return;
    var wrapped: MarkedFunction = function (
      this: unknown,
      element: SmilElement,
      name: unknown,
      value: string,
    ) {
      var result = original.apply(this, arguments as unknown as unknown[]);
      if (isElement(element)) {
        if (isAnimationElement(element) || element.localName === 'svg') {
          bumpTimeline();
          var root = svgRootFor(element);
          if (root !== null) {
            var state = ROOT_STATE.get(stateKey(root));
            if (state !== undefined && state.paused) {
              state.paused = state.paused;
            }
            scheduleTicker();
          }
        }
      }
      return result;
    };
    wrapped.__zipSmilHook = true;
    (zipHost as unknown as { __zipAttributeSet: unknown }).__zipAttributeSet = wrapped;
  }

  zipHost.__zipSvgAnimatedValue = function (this: unknown, element: unknown, name: unknown) {
    var value: unknown = null;
    try {
      value = smilValue(element as SmilElement, name);
    } catch (error) {
      value = null;
    }
    if (value !== null && value !== undefined) return value;
    return PREVIOUS.apply(this, arguments as unknown as unknown[]);
  };

  zipHost.__zipSvgInterpolatePathData = interpolatePathData as unknown as (
    ...args: unknown[]
  ) => unknown;
  zipHost.__zipSmilTrackListeners = trackListeners;
  windowState(globalThis)['smilScheduleTicker'] = scheduleTicker;
  zipHost.__zipSmilScheduleFor = function (target: unknown) {
    if (isAnimationElement(target as SmilElement)) scheduleTicker();
  };
  zipHost.__zipSmilListenerAdded = function (target: unknown) {
    if (!target || typeof target !== 'object' || !WATCHED) return;
    if (!WATCHED.has(stateKey(target))) {
      WATCHED.add(stateKey(target));
      scheduleTicker();
    }
  };
  zipHost.__zipSmilCacheKey = function (element: unknown) {
    var root = svgRootFor(element as Node | null);
    if (root === null) return '';
    var animations = allAnimations(root);
    if (animations.length === 0) return '';
    return 'smil:' + String(currentTime(root));
  };

  installMethods();
  trackListeners();
  installAttributeHook();
}
