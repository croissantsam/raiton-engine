import type { TransitionRecord } from './types';

export interface CssElement {
  nodeType: number;
  localName?: string;
  isConnected?: boolean;
  dispatchEvent?: (event: unknown) => boolean;
  ownerDocument?: Document | null;
  getAttribute?: (name: string) => string | null;
}

export interface TransitionSpec {
  property: string;
  duration: number;
  delay: number;
  easing: string;
  allowDiscrete: boolean;
}

export interface AnimationSpec {
  name: string;
  duration: number;
  delay: number;
  easing: string;
  iterations: number;
  direction: string;
  fill: string;
  playState: string;
}

export interface TransitionState extends TransitionRecord {
  element: CssElement;
  firedRun: boolean;
  firedStart: boolean;
  firedEnd: boolean;
  cancelled: boolean;
  removed: boolean;
  allowDiscrete: boolean;
}

export interface AnimationState {
  element: CssElement;
  name: string;
  slot: number;
  duration: number;
  delay: number;
  easing: string;
  iterations: number;
  direction: string;
  start: number;
  started: boolean;
  nextIteration: number;
  finished: boolean;
  cancelled: boolean;
  removed: boolean;
  startKey: string;
}

export interface ElementAnimations {
  records: AnimationState[];
}
