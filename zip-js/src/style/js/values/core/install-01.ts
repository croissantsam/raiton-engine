import { host as zipHost } from 'zip:host';
import { CSS_COLOR_KEYWORDS, CSS_COLOR_SET, LINK_SHEETS, S, SHEETS } from './state';
import { toUnsignedLong } from './properties';
import {
  COUNTER_DESCRIPTORS,
  CSSCounterStyleRule,
  counterData,
  counterGetter,
  counterStyleRuleName,
  counterStyleSystemName,
  makeCounterStyleRule,
  parseCounterAdditive,
  parseCounterFallback,
  parseCounterNegative,
  parseCounterPad,
  parseCounterRange,
  parseCounterSpeakAs,
  parseCounterSymbols,
  parseCounterSystem,
  parseRules,
  ruleList,
  syncCounterRule,
} from './counter-rules';
import type { MediaListLike, StyleSheetListLike } from './counter-rules';
import { CSSImportRule, CSSStyleSheet, StyleSheet, linkActive, styleSheetFor } from './stylesheets';
import type { StylePendingElement, StyleSheetDocument } from './stylesheets';

function namedAccessor<T>(fn: T, name: string): T {
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  return fn;
}

export function installPart1(): void {
  for (var keywordIndex = 0; keywordIndex < CSS_COLOR_KEYWORDS.length; keywordIndex++) {
    CSS_COLOR_SET[CSS_COLOR_KEYWORDS[keywordIndex]!] = true;
  }
  Object.defineProperty(CSSCounterStyleRule.prototype, Symbol.toStringTag, {
    value: 'CSSCounterStyleRule',
    configurable: true,
  });
  Object.defineProperty(CSSCounterStyleRule.prototype, 'name', {
    get: counterGetter('name'),
    set: namedAccessor(function (this: Record<string, string>, value: unknown) {
      var data = counterData(this);
      var text = String(value).trim();
      var normalized = counterStyleRuleName(text);
      if (normalized === null) return;
      (data as { name: string }).name = normalized;
      syncCounterRule(this);
    }, 'set name'),
    enumerable: true,
    configurable: true,
  });
  for (var counterIndex = 0; counterIndex < COUNTER_DESCRIPTORS.length; counterIndex++) {
    (function (key, cssName) {
      var parseValue: (value: string, data: Record<string, string>) => string | null;
      if (key === 'system') {
        parseValue = function (value: string, data: Record<string, string>): string | null {
          var parsed = parseCounterSystem(value);
          if (parsed === null) return null;
          if (
            (data as { system?: string }).system !== '' &&
            counterStyleSystemName(parsed) !==
              counterStyleSystemName((data as { system?: string }).system)
          )
            return null;
          return parsed;
        };
      } else if (key === 'symbols') {
        parseValue = function (value: string, data: Record<string, string>): string | null {
          var symbols = parseCounterSymbols(value);
          if (symbols === null) return null;
          var system = counterStyleSystemName((data as { system?: string }).system);
          if (
            (system === 'alphabetic' || system === 'numeric' || system === 'symbolic') &&
            symbols.length < 2
          )
            return null;
          return symbols.join(' ');
        };
      } else if (key === 'additiveSymbols') {
        parseValue = parseCounterAdditive;
      } else if (key === 'negative') {
        parseValue = parseCounterNegative;
      } else if (key === 'range') {
        parseValue = parseCounterRange;
      } else if (key === 'pad') {
        parseValue = parseCounterPad;
      } else if (key === 'fallback') {
        parseValue = parseCounterFallback;
      } else if (key === 'speakAs') {
        parseValue = function (value: string) {
          return parseCounterSpeakAs(value);
        };
      } else {
        parseValue = function (value: string) {
          var symbols = parseCounterSymbols(value);
          if (symbols === null || symbols.length !== 1) return null;
          return symbols[0]!;
        };
      }
      function getter(this: Record<string, string>): string {
        return counterData(this)[key!]!;
      }
      function setter(this: Record<string, string>, value: unknown) {
        var data = counterData(this);
        var parsed = parseValue(String(value), data);
        if (parsed === null || parsed === undefined) return;
        data[key!] = parsed;
        syncCounterRule(this);
      }
      Object.defineProperty(CSSCounterStyleRule.prototype, key!, {
        get: namedAccessor(getter, 'get ' + key),
        set: namedAccessor(setter, 'set ' + key),
        enumerable: true,
        configurable: true,
      });
      void cssName;
    })(COUNTER_DESCRIPTORS[counterIndex]![0], COUNTER_DESCRIPTORS[counterIndex]![1]);
  }
  Object.defineProperty(CSSCounterStyleRule.prototype, 'cssText', {
    get: function () {
      var data = counterData(this);
      var parts = [];
      for (var index = 0; index < COUNTER_DESCRIPTORS.length; index++) {
        var key = COUNTER_DESCRIPTORS[index]![0];
        var cssName = COUNTER_DESCRIPTORS[index]![1];
        if (data[key!] !== '' && data[key!] !== undefined) {
          parts.push(cssName + ': ' + data[key!] + ';');
        }
      }
      return '@counter-style ' + (data as { name?: string }).name + ' { ' + parts.join(' ') + ' }';
    },
    set: function (value) {
      var data = counterData(this);
      var text = String(value);
      var match = /^@counter-style\s+([\s\S]+?)\s*\{([\s\S]*)\}\s*$/.exec(text.trim());
      if (match === null) return;
      var replacementName = counterStyleRuleName(match[1]!.trim());
      if (replacementName === null) return;
      var replacement = makeCounterStyleRule(replacementName, match[2]);
      var parsed = (replacement as { __zipCounter?: Record<string, string> }).__zipCounter!;
      for (var key in parsed) data[key] = parsed[key]!;
      syncCounterRule(this);
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSCounterStyleRule.prototype, 'type', {
    value: 11,
    enumerable: true,
    configurable: true,
  });
  (globalThis as unknown as { CSSCounterStyleRule: unknown }).CSSCounterStyleRule =
    CSSCounterStyleRule;
  Object.defineProperty(CSSCounterStyleRule, 'prototype', { writable: false });

  // Splits a stylesheet into top-level rules. Nested blocks of an at-rule are
  // kept in the text of that rule; the selectors and declarations of plain
  // rules are parsed on demand.
  Object.defineProperty(CSSImportRule.prototype, Symbol.toStringTag, {
    value: 'CSSImportRule',
    configurable: true,
  });
  Object.defineProperty(CSSImportRule.prototype, 'styleSheet', {
    get: function () {
      if (this.__zipImportSheet === undefined) throw new TypeError('Illegal invocation');
      return this.__zipImportSheet;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSImportRule.prototype, 'href', {
    get: function () {
      if (this.__zipImportHref === undefined) throw new TypeError('Illegal invocation');
      return this.__zipImportHref;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSImportRule.prototype, 'media', {
    get: function () {
      if (this.__zipImportSheet === undefined) throw new TypeError('Illegal invocation');
      var parts = ['all'];
      var list: MediaListLike = {
        length: 1,
        item: function (index) {
          var position = toUnsignedLong(index);
          return position < parts.length ? parts[position]! : '';
        },
      };
      list.mediaText = 'all';
      return list;
    },
    enumerable: true,
    configurable: true,
  });
  (globalThis as unknown as { CSSImportRule: unknown }).CSSImportRule = CSSImportRule;
  (globalThis as unknown as { StyleSheet: unknown }).StyleSheet = StyleSheet;
  Object.setPrototypeOf(CSSStyleSheet.prototype, StyleSheet.prototype);
  Object.defineProperty(CSSStyleSheet.prototype, Symbol.toStringTag, {
    value: 'CSSStyleSheet',
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'cssRules', {
    get: function () {
      var rules = SHEETS.get(this);
      if (rules === undefined) {
        throw new TypeError('Illegal invocation');
      }
      if (rules.list === undefined) {
        rules.list = ruleList(rules.rules);
      }
      return rules.list;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'ownerRule', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.ownerRule === undefined ? null : state.ownerRule;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'insertRule', {
    value: function (ruleText: unknown, index: number) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var parsed = parseRules(String(ruleText));
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position > state.rules.length) {
        throw new DOMException('The index is larger than the rule count.', 'IndexSizeError');
      }
      var inserted: unknown[] = [];
      for (var ri = 0; ri < parsed.length; ri++) {
        if (parsed[ri]!.__zipCounter !== undefined) {
          Object.defineProperty(parsed[ri], '__zipSheet', {
            value: this,
            configurable: true,
          });
        } else {
          Object.defineProperty(parsed[ri], 'type', {
            value: 1,
            enumerable: true,
            configurable: true,
          });
        }
        inserted.push(parsed[ri]);
      }
      if (inserted.length === 0) return position;
      var args = ([position, 0] as unknown[]).concat(inserted);
      Array.prototype.splice.apply(state.rules, args as unknown as [number, number, ...unknown[]]);
      state.list = undefined;
      S.CSSOM_EPOCH += 1;
      return position;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'deleteRule', {
    value: function (index: number) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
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
  Object.defineProperty(CSSStyleSheet.prototype, 'type', {
    get: function () {
      if (SHEETS.get(this) === undefined) throw new TypeError('Illegal invocation');
      return 'text/css';
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'disabled', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.disabled === true;
    },
    set: function (value) {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      state.disabled = Boolean(value);
      S.CSSOM_EPOCH += 1;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'ownerNode', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.ownerNode === undefined ? null : state.ownerNode;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'parentStyleSheet', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.parentStyleSheet === undefined ? null : state.parentStyleSheet;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'href', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.href === undefined ? null : state.href;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'title', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      return state.title === undefined ? null : state.title;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'media', {
    get: function () {
      var state = SHEETS.get(this);
      if (state === undefined) throw new TypeError('Illegal invocation');
      var value = state.mediaValue === undefined ? 'all' : state.mediaValue;
      var parts = String(value)
        .split(',')
        .map(function (part) {
          return part.trim();
        });
      var list: MediaListLike = {
        length: parts.length,
        item: function (index) {
          var position = toUnsignedLong(index);
          return position < parts.length ? parts[position]! : '';
        },
      };
      for (var mi = 0; mi < parts.length; mi++) {
        Object.defineProperty(list, mi, { value: parts[mi], enumerable: true, configurable: true });
      }
      list.mediaText = value;
      return list;
    },
    enumerable: true,
    configurable: true,
  });
  (globalThis as unknown as { CSSStyleSheet: unknown }).CSSStyleSheet = CSSStyleSheet;
  (zipHost as unknown as { __zipStyleEpoch: () => number }).__zipStyleEpoch = function () {
    return S.CSSOM_EPOCH;
  };
  function styleSheetsOf(root: StyleSheetDocument) {
    var nodes =
      root && typeof root.querySelectorAll === 'function'
        ? root.querySelectorAll('style,link')
        : [];
    var sheets: StyleSheetListLike = [];
    for (var si = 0; si < nodes.length; si++) {
      var node = nodes[si];
      var sheet = null;
      if (node!.localName === 'style') {
        sheet = styleSheetFor(node!);
      } else if (node!.localName === 'link' && linkActive(node!)) {
        sheet = LINK_SHEETS.get(node!);
        if (sheet === undefined) sheet = null;
      }
      if (sheet !== null) sheets.push(sheet);
    }
    sheets.item = function (index) {
      var position = toUnsignedLong(index);
      return position < sheets.length ? sheets[position] : null;
    };
    return sheets;
  }
  zipHost.__zipDocumentStyleSheets = styleSheetsOf as unknown as (...args: unknown[]) => unknown;
  // A shadow root lists the sheets of its own style elements, as its
  // `styleSheets` collection.
  (zipHost as unknown as { __zipStyleSheetsOf: unknown }).__zipStyleSheetsOf =
    styleSheetsOf as unknown as (...args: unknown[]) => unknown;

  zipHost.__zipSetStylePending = function (element: StylePendingElement, pending: unknown) {
    if (element === null || typeof element !== 'object' || element.localName !== 'style') {
      return;
    }
    if (pending) {
      element.__zipStylePending = true;
    } else if (element.__zipStylePending === true) {
      delete element.__zipStylePending;
    }
  } as unknown as (...args: unknown[]) => unknown;
}
