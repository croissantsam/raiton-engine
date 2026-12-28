import { SHEETS, S } from './state';
import { LIST_RULES, MEDIA_TEXT } from './cssom-state';
import { parseRules } from './counter-rules';
import { makeRule } from './cssom-rules';
import { toUnsignedLong } from './properties';
import { CSSStyleDeclaration } from './declaration';
import { listingItemsOf } from './computed-items';
import {
  CSSRuleList,
  MediaList,
  makeRuleList,
  mediaList,
  mediaTextOf,
  splitMedia,
} from './cssom-constructors';
import { defineAccessor } from './cssom-rule-helpers';
import { CSSStyleSheet } from './stylesheets';

export function installListsAndSheets(): void {
  Object.defineProperty(CSSStyleDeclaration.prototype, Symbol.iterator, {
    value: function (this: CSSStyleDeclaration): Iterator<string> {
      var items = listingItemsOf(this);
      var names: string[] = [];
      for (var index = 0; index < items.length; index++) names.push(items[index]!.name);
      return names[Symbol.iterator]();
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CSSRuleList.prototype, 'item', {
    value: function (this: object, index: unknown): object | null {
      var rules = LIST_RULES.get(this);
      if (rules === undefined) throw new TypeError('Illegal invocation');
      var position = toUnsignedLong(index);
      return position < rules.length ? rules[position]! : null;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSRuleList.prototype, Symbol.iterator, {
    value: function (this: object): Iterator<object> {
      var rules = LIST_RULES.get(this);
      if (rules === undefined) throw new TypeError('Illegal invocation');
      return rules[Symbol.iterator]();
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(MediaList.prototype, 'item', {
    value: function (this: object, index: unknown): string | null {
      var state = MEDIA_TEXT.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var parts = splitMedia(state.text);
      var position = toUnsignedLong(index);
      return position < parts.length ? parts[position]! : null;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(MediaList.prototype, Symbol.iterator, {
    value: function (this: object): Iterator<string> {
      var state = MEDIA_TEXT.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return splitMedia(state.text)[Symbol.iterator]();
    },
    writable: true,
    configurable: true,
  });
  defineAccessor(
    MediaList.prototype,
    'mediaText',
    function () {
      return mediaTextOf(this);
    },
    function (value) {
      var state = MEDIA_TEXT.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      state.text = String(value).trim();
    },
  );

  Object.defineProperty(CSSStyleSheet.prototype, 'media', {
    get: function (this: object) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var value = state.mediaValue === undefined ? '' : String(state.mediaValue);
      if (state.mediaListText !== value || state.mediaList === undefined) {
        state.mediaListText = value;
        state.mediaList = mediaList(value);
      }
      return state.mediaList;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'replaceSync', {
    value: function (this: object, text: unknown): object {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var source = String(text);
      if (state.constructed !== true) {
        throw new DOMException('Not a constructed stylesheet', 'NotAllowedError');
      }
      var parsed = parseRules(source);
      var rules: object[] = [];
      for (var index = 0; index < parsed.length; index++) {
        if (parsed[index]!.importPrelude !== undefined) {
          throw new DOMException('@import is not allowed in replaceSync', 'NotAllowedError');
        }
        rules.push(makeRule(parsed[index]!, null, this));
      }
      state.rules = rules;
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
      return this;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'replace', {
    value: function (this: object, text: unknown): Promise<object> {
      var sheet = this;
      try {
        (
          CSSStyleSheet.prototype as unknown as { replaceSync: (t: unknown) => object }
        ).replaceSync.call(sheet, text);
        return Promise.resolve(sheet);
      } catch (error) {
        return Promise.reject(error as Error);
      }
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(CSSStyleSheet.prototype, 'cssRules', {
    get: function (this: object) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      if (state.list === undefined) state.list = makeRuleList(state.rules);
      return state.list;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'insertRule', {
    value: function (this: object, ruleText: unknown, index?: unknown): number {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      if (ruleText === undefined) throw new TypeError('1 argument required, but only 0 present.');
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position > state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      var parsed = parseRules(String(ruleText));
      if (parsed.length === 0) {
        throw new DOMException('The rule is not valid.', 'SyntaxError');
      }
      var inserted: object[] = [];
      for (var ri = 0; ri < parsed.length; ri++) {
        inserted.push(makeRule(parsed[ri]!, null, this));
      }
      Array.prototype.splice.apply(
        state.rules,
        ([position, 0] as unknown[]).concat(inserted) as unknown as [number, number, ...object[]],
      );
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
      return position;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(CSSStyleSheet.prototype, 'removeRule', {
    value: function (this: object, index?: unknown): void {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position >= state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      state.rules.splice(position, 1);
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'addRule', {
    value: function (this: object, selector?: unknown, style?: unknown, index?: unknown): number {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var selectorText = selector === undefined ? 'undefined' : String(selector);
      var styleText = style === undefined ? '' : String(style);
      var position = index === undefined ? state.rules.length : toUnsignedLong(index);
      if (position > state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      var parsed = parseRules(selectorText + ' { ' + styleText + ' }');
      if (parsed.length === 0) return -1;
      var inserted: object[] = [];
      for (var ri = 0; ri < parsed.length; ri++) {
        inserted.push(makeRule(parsed[ri]!, null, this));
      }
      Array.prototype.splice.apply(
        state.rules,
        ([position, 0] as unknown[]).concat(inserted) as unknown as [number, number, ...object[]],
      );
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
      return -1;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'rules', {
    get: function (this: object) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      if (state.list === undefined) state.list = makeRuleList(state.rules);
      return state.list;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'deleteRule', {
    value: function (this: object, index?: unknown): void {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      if (index === undefined) throw new TypeError('1 argument required, but only 0 present.');
      var position = toUnsignedLong(index);
      if (position >= state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      state.rules.splice(position, 1);
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
