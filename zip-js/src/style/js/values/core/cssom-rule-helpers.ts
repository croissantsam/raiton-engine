import { RULE_DECLS, S } from './state';
import { parse, serialize } from './properties';
import type { StyleItem } from './computed-values-types';
import { parseRules } from './counter-rules';
import { makeRule } from './cssom-rules';
import { ruleState } from './cssom-state';
import type { RuleState } from './cssom-state';
import { CSSStyleDeclaration, ruleDeclaration } from './declaration';
import { encodeCssIdentifier } from './font-props';

function declItemsFor(rule: object, state: RuleState, body: string): StyleItem[] {
  if (state.items === undefined) {
    state.items = parse(body);
  }
  return state.items;
}

function styleForRule(rule: object, state: RuleState, body: string): CSSStyleDeclaration {
  if (state.decl === undefined) {
    state.decl = ruleDeclaration(rule, declItemsFor(rule, state, body));
    if (state.kind === 'page' || state.kind === 'margin-rule') {
      Object.defineProperty(state.decl, 'cssText', {
        configurable: true,
        enumerable: true,
        get: function () {
          return serializePageDeclarations(declItemsFor(rule, state, body));
        },
        set: function (value: unknown) {
          var descriptor = Object.getOwnPropertyDescriptor(
            CSSStyleDeclaration.prototype,
            'cssText',
          );
          if (descriptor !== undefined && descriptor.set !== undefined) {
            descriptor.set.call(state.decl, value);
          }
        },
      });
    }
  }
  return state.decl;
}

function serializePageDeclarations(items: StyleItem[]): string {
  var marginNames = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'];
  var values: string[] = [];
  var firstIndex = -1;
  for (var marginIndex = 0; marginIndex < marginNames.length; marginIndex++) {
    var marginPosition = -1;
    for (var itemIndex = 0; itemIndex < items.length; itemIndex++) {
      if (items[itemIndex]!.name === marginNames[marginIndex]) {
        marginPosition = itemIndex;
        break;
      }
    }
    if (marginPosition === -1) return serialize(items);
    values.push(String(items[marginPosition]!.value));
    if (firstIndex === -1 || marginPosition < firstIndex) firstIndex = marginPosition;
  }
  var top = values[0]!;
  var right = values[1]!;
  var bottom = values[2]!;
  var left = values[3]!;
  var shorthand: string;
  if (top === right && right === bottom && bottom === left) {
    shorthand = top;
  } else if (top === bottom && right === left) {
    shorthand = top + ' ' + right;
  } else if (right === left) {
    shorthand = top + ' ' + right + ' ' + bottom;
  } else {
    shorthand = top + ' ' + right + ' ' + bottom + ' ' + left;
  }
  var filtered: StyleItem[] = [];
  var inserted = false;
  for (var copyIndex = 0; copyIndex < items.length; copyIndex++) {
    var copyItem = items[copyIndex]!;
    if (!inserted && copyIndex > firstIndex) {
      filtered.push({ name: 'margin', value: shorthand, important: false });
      inserted = true;
    }
    if (marginNames.indexOf(copyItem.name) !== -1) continue;
    filtered.push(copyItem);
  }
  if (!inserted) filtered.push({ name: 'margin', value: shorthand, important: false });
  return serialize(filtered);
}

function childCssTexts(rule: object): string[] {
  var children = ruleState(rule).children || [];
  var texts: string[] = [];
  for (var index = 0; index < children.length; index++) {
    var text = ruleCssText(children[index]!);
    if (text !== '') texts.push(text);
  }
  return texts;
}

function isGroupingKind(kind: string): boolean {
  return (
    kind === 'media' ||
    kind === 'supports' ||
    kind === 'container' ||
    kind === 'layer-block' ||
    kind === 'scope' ||
    kind === 'starting-style'
  );
}

function groupPrelude(rule: object, state: RuleState): string {
  var extra = state.extra || {};
  if (state.kind === 'starting-style') return '@starting-style';
  if (state.kind === 'scope') {
    var scopeText = '@scope';
    if (extra.start) scopeText += ' ' + extra.start;
    if (extra.end) scopeText += ' to ' + extra.end;
    return scopeText;
  }
  var prelude = (state.prelude || '').trim();
  if (prelude !== '') return prelude;
  if (state.kind === 'media') return '@media ' + (extra.condition || '');
  if (state.kind === 'supports') return '@supports ' + (extra.condition || '');
  if (state.kind === 'container') {
    return '@container' + (extra.condition ? ' ' + extra.condition : '');
  }
  if (state.kind === 'layer-block') return '@layer ' + (extra.name || '');
  return ruleState(rule).prelude || '';
}

export function ruleCssText(rule: object): string {
  var state = ruleState(rule);
  if (state.kind === 'font-palette-values') {
    var paletteItems = declItemsFor(rule, state, state.body);
    var paletteName = String((state.extra && state.extra.name) || '');
    return (
      '@font-palette-values ' +
      encodeCssIdentifier(paletteName) +
      ' { ' +
      serialize(paletteItems) +
      ' }'
    );
  }
  if (state.kind === 'style') {
    if (state.items === undefined) state.items = parse('');
    var bodyText = serialize(state.items);
    var children = childCssTexts(rule);
    var nested = state.parentRule !== null || children.length > 0;
    if (!nested && state.dirty !== true && state.rawCss !== '') return state.rawCss;
    var selector = state.selectorText || '';
    if (children.length === 0) {
      if (bodyText === '') return selector + ' { }';
      return selector + ' { ' + bodyText + ' }';
    }
    var lines: string[] = [];
    if (bodyText !== '') lines.push('  ' + bodyText);
    for (var childIndex = 0; childIndex < children.length; childIndex++) {
      lines.push('  ' + children[childIndex]!);
    }
    return selector + ' {\n' + lines.join('\n') + '\n}';
  }
  if (state.kind === 'nested-declarations') {
    var nestedText = serialize(declItemsFor(rule, state, state.body));
    return nestedText === ''
      ? ''
      : nestedText + (nestedText.charAt(nestedText.length - 1) === ';' ? '' : ';');
  }
  if (state.kind === 'property') {
    var propertyExtra = state.extra || {};
    var propertyName = String(propertyExtra.name || state.prelude || '')
      .replace(/^@property\b/i, '')
      .trim();
    var propertySyntax = String(propertyExtra.syntax || '*');
    var quotedSyntax = JSON.stringify(propertySyntax);
    var propertyText =
      '@property ' +
      propertyName +
      ' { syntax: ' +
      quotedSyntax +
      '; inherits: ' +
      (propertyExtra.inherits === false ? 'false' : 'true');
    if (propertyExtra.initialValue !== null && propertyExtra.initialValue !== undefined) {
      propertyText += '; initial-value: ' + String(propertyExtra.initialValue);
    }
    return propertyText + '; }';
  }
  if (state.kind === 'keyframe') {
    var items = declItemsFor(rule, state, state.body);
    var keyBody = serialize(items);
    if (keyBody === '') return (state.selectorText || '') + ' { }';
    return (state.selectorText || '') + ' { ' + keyBody + ' }';
  }
  if (state.kind === 'margin-rule') {
    var marginItems = serializePageDeclarations(declItemsFor(rule, state, state.body));
    var marginHeader = state.prelude || '@top-left';
    if (marginItems === '') return marginHeader + ' { }';
    return marginHeader + ' { ' + marginItems + ' }';
  }
  if (state.kind === 'page') {
    var pageItemText = serializePageDeclarations(declItemsFor(rule, state, state.body));
    var pageChildren = childCssTexts(rule);
    if (pageItemText === '' && pageChildren.length === 0) {
      return '@page' + (state.selectorText ? ' ' + state.selectorText : '') + ' { }';
    }
    var pagePieces: string[] = [];
    if (pageItemText !== '') pagePieces.push(pageItemText);
    for (var pageChildIndex = 0; pageChildIndex < pageChildren.length; pageChildIndex++) {
      pagePieces.push(pageChildren[pageChildIndex]!);
    }
    return (
      '@page' +
      (state.selectorText ? ' ' + state.selectorText : '') +
      ' { ' +
      pagePieces.join(' ') +
      ' }'
    );
  }
  if (
    isGroupingKind(state.kind) &&
    (state.dirty === true ||
      state.parentRule !== null ||
      state.kind === 'scope' ||
      state.kind === 'container' ||
      state.kind === 'starting-style')
  ) {
    var header = groupPrelude(rule, state);
    var groupChildren = childCssTexts(rule);
    if (groupChildren.length === 0) return header + ' {\n}';
    var groupLines: string[] = [];
    for (var groupIndex = 0; groupIndex < groupChildren.length; groupIndex++) {
      groupLines.push('  ' + groupChildren[groupIndex]!);
    }
    return header + ' {\n' + groupLines.join('\n') + '\n}';
  }
  if (state.dirty === true) {
    if (state.kind === 'font-face') {
      return '@font-face { ' + serialize(declItemsFor(rule, state, state.body)) + ' }';
    }
  }
  return state.rawCss;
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
  state.children = incoming.children;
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
