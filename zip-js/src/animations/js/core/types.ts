export interface BasicElement {
  nodeType?: number;
  namespaceURI?: string | null;
  getAttribute(name: string): string | null;
}
export interface TransitionRecord {
  property: string;
  from: string;
  to: string;
  start: number;
  duration: number;
  delay: number;
  easing: string;
}
export interface KeyframeRecord {
  offset: number;
  value: unknown;
  composite: string;
  easing?: string;
}
export interface EvalFrame {
  offset: number;
  value: unknown;
  composite?: string | null;
  easing?: string | null;
}
export interface KeyframeFrame {
  offset: number;
  props: Record<string, string>;
  composite: string | null;
}
export interface AnimationInstance {
  _records: unknown[];
  _time: number;
  _playState: string;
  _cancelled: boolean;
  _duration?: number;
  _delay?: number;
  _easing?: string;
  _fill?: string;
  _byProperty?: Record<string, KeyframeRecord[]>;
  _target?: object;
}

export interface ColorValue {
  r: number;
  g: number;
  b: number;
  a: number;
}
export interface NumericToken {
  value: number;
  unit: string;
}

export interface KeyframeOwner extends BasicElement {
  ownerDocument?: Document | null;
  matches?: (selector: string) => boolean;
}

export interface AttributeSetBridge {
  (this: unknown, ...args: unknown[]): unknown;
  __zipAnimationHook?: boolean;
}
