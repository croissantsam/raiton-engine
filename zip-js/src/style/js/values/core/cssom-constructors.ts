import { S } from './state';
import { LIST_RULES, MEDIA_TEXT, ruleState } from './cssom-state';

export function CSSRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSStyleRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSNestedDeclarations(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSGroupingRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSConditionRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSMediaRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSSupportsRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSContainerRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSNamespaceRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSFontFaceRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSFontPaletteValuesRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSPageRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSMarginRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSKeyframesRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSKeyframeRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSLayerBlockRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSLayerStatementRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSScopeRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSPropertyRule(): void {
  throw new TypeError('Illegal constructor');
}

export function CSSRuleList(): void {
  throw new TypeError('Illegal constructor');
}

export function MediaList(): void {
  throw new TypeError('Illegal constructor');
}

export function makeRuleList(rules: object[]): object {
  var target = Object.create(CSSRuleList.prototype);
  var proxy = new Proxy(target, {
    get: function (t, key, receiver) {
      if (key === 'length') return rules.length;
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var position = Number(key);
        return position < rules.length ? rules[position] : undefined;
      }
      return Reflect.get(t, key, receiver);
    },
    has: function (t, key) {
      if (key === 'length') return true;
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        return Number(key) < rules.length;
      }
      return Reflect.has(t, key);
    },
    ownKeys: function () {
      var keys: (string | symbol)[] = [];
      for (var index = 0; index < rules.length; index++) keys.push(String(index));
      keys.push('length');
      return keys;
    },
    getOwnPropertyDescriptor: function (t, key) {
      if (key === 'length') {
        return { value: rules.length, writable: false, enumerable: false, configurable: true };
      }
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var position = Number(key);
        if (position < rules.length) {
          return { value: rules[position], writable: false, enumerable: true, configurable: true };
        }
      }
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  LIST_RULES.set(target, rules);
  LIST_RULES.set(proxy, rules);
  return proxy;
}

export function refreshList(rule: object): void {
  var state = ruleState(rule);
  delete state.childList;
  state.dirty = true;
  S.CSSOM_EPOCH += 1;
}

export function mediaList(text: string): object {
  var target = Object.create(MediaList.prototype);
  var proxy = new Proxy(target, {
    get: function (t, key, receiver) {
      var state = MEDIA_TEXT.get(target)!;
      var parts = splitMedia(state.text);
      if (key === 'length') return parts.length;
      if (key === 'mediaText') return state.text;
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
        var position = Number(key);
        return position < parts.length ? parts[position] : undefined;
      }
      return Reflect.get(t, key, receiver);
    },
    set: function (t, key, value, receiver) {
      if (key === 'mediaText') {
        var state = MEDIA_TEXT.get(target)!;
        state.text = String(value).trim();
        return true;
      }
      return Reflect.set(t, key, value, receiver);
    },
  });
  MEDIA_TEXT.set(target, { text: text });
  MEDIA_TEXT.set(proxy, { text: text });
  return proxy;
}

export function splitMedia(text: string): string[] {
  if (String(text).trim() === '') return [];
  return String(text)
    .split(',')
    .map(function (part) {
      return part.trim();
    });
}

export function mediaTextOf(list: object): string {
  var state = MEDIA_TEXT.get(list);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state.text;
}
