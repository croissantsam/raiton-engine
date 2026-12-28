import type {
  AnimationState,
  CssElement,
  ElementAnimations,
  TransitionState,
} from './css-events-types';

export var CSS_TRANSITIONS = new WeakMap<object, TransitionState[]>();
export var CSS_ANIMATIONS = new WeakMap<object, ElementAnimations>();
export var PREVIOUS = new WeakMap<object, Record<string, string>>();
export var DIRTY = new Set<CssElement>();
export var ACTIVE_TRANSITIONS = new Set<TransitionState>();
export var ACTIVE_ANIMATIONS = new Set<AnimationState>();
export const CSS_EVENTS_CLOCK = {
  dirtyTimer: null as ReturnType<typeof setTimeout> | null,
  wakeTimer: null as ReturnType<typeof setTimeout> | null,
  wakeAt: Infinity,
  flushing: false,
};

export var TRANSITION_CANDIDATES = [
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'opacity',
  'color',
  'background-color',
  'transform',
  'left',
  'right',
  'top',
  'bottom',
  'margin-left',
  'margin-right',
  'margin-top',
  'margin-bottom',
  'padding-left',
  'padding-right',
  'padding-top',
  'padding-bottom',
  'border-radius',
  'border-color',
  'box-shadow',
  'font-size',
  'line-height',
  'link-parameters',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dashoffset',
  'fill-opacity',
  'stroke-opacity',
  'visibility',
  'display',
  'interactivity',
  'float',
  'caption-side',
];

export var ANIMATION_DEFAULTS: Record<string, string> = {
  'animation-name': 'none',
  'animation-duration': '0s',
  'animation-delay': '0s',
  'animation-timing-function': 'ease',
  'animation-iteration-count': '1',
  'animation-direction': 'normal',
  'animation-fill-mode': 'none',
  'animation-play-state': 'running',
};

export var TRANSITION_DEFAULTS: Record<string, string> = {
  'transition-property': 'all',
  'transition-duration': '0s',
  'transition-delay': '0s',
  'transition-timing-function': 'ease',
  'transition-behavior': 'normal',
};
