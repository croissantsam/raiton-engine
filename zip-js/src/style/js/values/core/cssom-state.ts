import type { StyleItem } from './computed-values-types';
export interface RuleExtra {
  condition?: string;
  mediaList?: object;
  media?: string;
  containerName?: string;
  containerQuery?: string;
  conditions?: Array<{ name: string; query: string }>;
  uri?: string;
  prefix?: string;
  name?: string;
  names?: string[];
  start?: string;
  end?: string;
  syntax?: string;
  inherits?: string;
  initialValue?: string;
  importRule?: object;
  layer?: string | null;
  supports?: string | null;
}

export interface RuleState {
  kind: string;
  type: number;
  rawCss: string;
  prelude: string;
  body: string;
  selectorText?: string | undefined;
  items?: StyleItem[] | undefined;
  decl?: CSSStyleDeclaration | undefined;
  dirty?: boolean | undefined;
  parentRule: object | null;
  parentStyleSheet: object | null;
  children?: object[] | undefined;
  childList?: object | undefined;
  extra?: RuleExtra;
}

export var RULE_STATE = new WeakMap<object, RuleState>();
export var LIST_RULES = new WeakMap<object, object[]>();
export var MEDIA_TEXT = new WeakMap<object, { text: string }>();

export function ruleState(rule: object): RuleState {
  var state = RULE_STATE.get(rule);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state;
}
