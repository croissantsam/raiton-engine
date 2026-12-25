import { RULE_DECLS, S } from './state';
import { parse, serialize } from './properties';
import type { StyleItem } from './computed-values-types';
import { parseRules } from './counter-rules';
import { makeRule } from './cssom-rules';
import { ruleState } from './cssom-state';
import type { RuleState } from './cssom-state';
import { CSSStyleDeclaration, ruleDeclaration } from './declaration';

function declItemsFor(rule: object, state: RuleState, body: string): StyleItem[] {
  if (state.items === undefined) {
    state.items = parse(body);
  }
  return state.items;
}

function styleForRule(rule: object, state: RuleState, body: string): CSSStyleDeclaration {
  if (state.decl === undefined) {
    state.decl = ruleDeclaration(rule, declItemsFor(rule, state, body));
  }
  return state.decl;
}

export function ruleCssText(rule: object): string {
  var state = ruleState(rule);
  if (state.kind === 'style') {
    if (state.items === undefined) state.items = parse('');
    var bodyText = serialize(state.items);
    if (bodyText === '') return (state.selectorText || '') + ' { }';
    return (state.selectorText || '') + ' { ' + bodyText + ' }';
  }
  if (state.kind === 'nested-declarations') {
    var nestedText = serialize(declItemsFor(rule, state, state.body));
    return nestedText === ''
      ? ''
      : nestedText + (nestedText.charAt(nestedText.length - 1) === ';' ? '' : ';');
  }
  if (state.kind === 'keyframe') {
    var items = declItemsFor(rule, state, state.body);
    var keyBody = serialize(items);
    if (keyBody === '') return (state.selectorText || '') + ' { }';
    return (state.selectorText || '') + ' { ' + keyBody + ' }';
  }
  if (state.dirty === true) {
    if (state.kind === 'page') {
      return (
        '@page' +
        (state.selectorText ? ' ' + state.selectorText : '') +
        ' { ' +
        serialize(declItemsFor(rule, state, state.body)) +
        ' }'
      );
    }
    if (state.kind === 'font-face') {
      return '@font-face { ' + serialize(declItemsFor(rule, state, state.body)) + ' }';
    }
    if (state.kind === 'media') {
      return (
        '@media ' +
        (ruleState(rule).extra!.condition as string) +
        ' { ' +
        childrenCssText(rule) +
        ' }'
      );
    }
    if (state.kind === 'supports') {
      return (
        '@supports ' +
        (ruleState(rule).extra!.condition as string) +
        ' { ' +
        childrenCssText(rule) +
        ' }'
      );
    }
  }
  return state.rawCss;
}

function childrenCssText(rule: object): string {
  var children = ruleState(rule).children || [];
  var parts: string[] = [];
  for (var index = 0; index < children.length; index++) parts.push(ruleCssText(children[index]!));
  return parts.join('');
}

export function setRuleCssText(rule: object, value: unknown): void {
  var state = ruleState(rule);
  var parsed = parseRules(String(value));
  if (parsed.length === 0) return;
  var replacement = makeRule(parsed[0]!, state.parentRule, state.parentStyleSheet);
  var incoming = ruleState(replacement);
  state.rawCss = parsed[0]!.cssText || String(value);
  state.prelude = incoming.prelude;
  state.body = incoming.body;
  state.selectorText = incoming.selectorText || '';
  state.items = incoming.items || parse('');
  if (incoming.extra) state.extra = incoming.extra;
  if (state.decl !== undefined && state.items !== undefined) {
    var stored = RULE_DECLS.get(state.decl);
    if (stored !== undefined) {
      stored.splice(0, stored.length);
      for (var index = 0; index < state.items.length; index++) stored.push(state.items[index]!);
    }
  }
  state.dirty = false;
  S.CSSOM_EPOCH += 1;
}

export function defineAccessor(
  proto: object,
  name: string,
  getter: (this: object) => unknown,
  setter?: (this: object, value: unknown) => void,
): void {
  var descriptor: PropertyDescriptor = {
    get: getter,
    enumerable: true,
    configurable: true,
  };
  if (setter !== undefined) descriptor.set = setter;
  Object.defineProperty(proto, name, descriptor);
}

export function childRules(thisRule: object): object[] {
  var state = ruleState(thisRule);
  if (state.children === undefined) state.children = [];
  return state.children;
}

export function ownDeclaration(thisRule: object): { state: RuleState; decl: CSSStyleDeclaration } {
  var state = ruleState(thisRule);
  var decl = styleForRule(thisRule, state, state.body);
  if (state.kind === 'font-face' && state.decl !== undefined) {
    var existing = Object.getOwnPropertyDescriptor(decl, Symbol.toStringTag);
    if (existing === undefined) {
      Object.defineProperty(decl, Symbol.toStringTag, {
        value: 'CSSFontFaceDescriptors',
        configurable: true,
      });
    }
  }
  return { state: state, decl: decl };
}
