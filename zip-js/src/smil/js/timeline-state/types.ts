export interface SmilElement extends Element {
  __node?: number;
  onbegin?: unknown;
  onend?: unknown;
  onrepeat?: unknown;
}
export interface AnimationHelpers {
  inlineMap(element: Element): Record<string, string>;
  formatNumber(value: number): string;
  splitList(text: string): string[];
  parseColorValue(text: string): { r: number; g: number; b: number; a: number } | null;
  parseEasing(text: string): (value: number) => number;
}
export interface RootState {
  paused: boolean;
  time: number;
  baseTime: number;
  baseReal: number;
  lastCheck: number;
}
export interface AnimationRuntime {
  begins: number[];
  ends: number[];
  states: Record<string, boolean | undefined>;
}
export interface RepeatInfo {
  count: number;
  indefiniteCount: boolean;
  repeatDur: number;
}
export interface IntervalInfo {
  start: number;
  end: number;
  dur: number;
  repeat: RepeatInfo;
  fill: string;
  nextStart?: number;
  future?: boolean;
}
export interface TimelineReference {
  id: string;
  event: string;
  repeat: number | null;
  offset: number;
}
export type TimelineMap = Map<string, number[]>;
