// The CSSPseudoElement interface and the pseudo-element hit helper used by
// pointer events. The engine has no layout, so a generated pseudo-element is
// present when a matching rule gives it a content value other than none.

import { windowState } from '../../../../shared/window-state';
import { matchesStyleSelector, styleRuleSources } from './trees';

interface StyleDeclarationItem {
  name: string;
  value: string;
  important?: boolean;
}

interface StyleRuleRecord {
  selectorText?: string;
  declarations?: StyleDeclarationItem[];
  style?: { getPropertyValue?: (name: string) => string };
}

interface PseudoRecord {
  type: string;
  element: Element;
  parent: Element | object;
}

var PSEUDO_RECORDS = new WeakMap<object, PseudoRecord>();
var PSEUDO_CACHE = new WeakMap<object, Map<string, object>>();

function normalizeType(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  var text = String(value).trim().toLowerCase();
  if (text === '') return null;
  if (text.indexOf('::') !== 0) {
    if (text.indexOf(':') === 0) text = ':' + text;
    else return null;
  }
  if (text.indexOf('::') !== 0) text = ':' + text;
  var name = text.slice(text.indexOf('::') + 2);
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return null;
  return '::' + name;
}

export function CSSPseudoElement(this: object) {
  throw new TypeError('Illegal constructor');
}

Object.defineProperty(CSSPseudoElement.prototype, Symbol.toStringTag, {
  value: 'CSSPseudoElement',
  configurable: true,
});
Object.defineProperty(CSSPseudoElement.prototype, 'type', {
  get: function (this: object) {
    var record = PSEUDO_RECORDS.get(this);
    if (record === undefined) throw new TypeError('Illegal invocation');
    return record.type;
  },
  configurable: true,
});
Object.defineProperty(CSSPseudoElement.prototype, 'element', {
  get: function (this: object) {
    var record = PSEUDO_RECORDS.get(this);
    if (record === undefined) throw new TypeError('Illegal invocation');
    return record.element;
  },
  configurable: true,
});
Object.defineProperty(CSSPseudoElement.prototype, 'parent', {
  get: function (this: object) {
    var record = PSEUDO_RECORDS.get(this);
    if (record === undefined) throw new TypeError('Illegal invocation');
    return record.parent;
  },
  configurable: true,
});
Object.defineProperty(CSSPseudoElement.prototype, 'selectorText', {
  get: function (this: object) {
    var record = PSEUDO_RECORDS.get(this);
    if (record === undefined) throw new TypeError('Illegal invocation');
    return record.type;
  },
  configurable: true,
});
Object.defineProperty(CSSPseudoElement.prototype, 'pseudo', {
  value: function (this: object, type: unknown) {
    var record = PSEUDO_RECORDS.get(this);
    if (record === undefined) throw new TypeError('Illegal invocation');
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'pseudo' on 'CSSPseudoElement': 1 argument required, but only 0 present.",
      );
    }
    var normalized = normalizeType(type);
    if (normalized === null) return null;
    return pseudoFor(this, record.element, normalized);
  },
  writable: true,
  configurable: true,
});

function pseudoFor(parent: Element | object, element: Element, type: string): object {
  var byType = PSEUDO_CACHE.get(parent);
  if (byType === undefined) {
    byType = new Map<string, object>();
    PSEUDO_CACHE.set(parent, byType);
  }
  var existing = byType.get(type);
  if (existing !== undefined) return existing;
  var pseudo = Object.create(CSSPseudoElement.prototype) as object;
  PSEUDO_RECORDS.set(pseudo, { type: type, element: element, parent: parent });
  byType.set(type, pseudo);
  return pseudo;
}

function pseudoContent(element: Element, type: string): string | null {
  var result: string | null = null;
  try {
    var sources = styleRuleSources(element);
    var suffix = type;
    for (var sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
      var source = sources[sourceIndex]!;
      var rules = source.rules as StyleRuleRecord[];
      for (var index = 0; index < rules.length; index++) {
        var rule = rules[index]!;
        var selectorText = typeof rule.selectorText === 'string' ? rule.selectorText : '';
        if (selectorText === '') continue;
        var selectors = selectorText.split(',');
        var matched = false;
        for (var s = 0; s < selectors.length; s++) {
          var selector = selectors[s]!.trim();
          var lower = selector.toLowerCase();
          var at = lower.lastIndexOf(suffix);
          if (at === -1) continue;
          var after = lower.slice(at + suffix.length);
          if (after !== '') continue;
          var base = selector.slice(0, at).trim();
          if (base === '') {
            matched = true;
            break;
          }
          try {
            if (matchesStyleSelector(element, base, source, false)) {
              matched = true;
              break;
            }
          } catch (error) {}
        }
        if (!matched) continue;
        var declarations = rule.declarations;
        if (declarations !== undefined) {
          for (var d = 0; d < declarations.length; d++) {
            if (declarations[d]!.name === 'content') result = String(declarations[d]!.value);
          }
        } else if (rule.style !== undefined && typeof rule.style.getPropertyValue === 'function') {
          var value = rule.style.getPropertyValue('content');
          if (value !== '') result = String(value);
        }
      }
    }
  } catch (error) {}
  if (result === null) return null;
  var trimmed = result.trim().toLowerCase();
  if (trimmed === 'none' || trimmed === 'normal') return null;
  return result;
}

export function hasPseudoContent(element: Element, type: string): boolean {
  return pseudoContent(element, type) !== null;
}

function pseudoAtPoint(element: Element): object | null {
  if (pseudoContent(element, '::after') !== null) return pseudoFor(element, element, '::after');
  if (pseudoContent(element, '::before') !== null) return pseudoFor(element, element, '::before');
  return null;
}

export function installPseudo(): void {
  var scope = globalThis as unknown as {
    CSSPseudoElement?: unknown;
    Element?: { prototype: Record<string, unknown> };
  };
  scope.CSSPseudoElement = CSSPseudoElement;
  if (
    scope.Element !== undefined &&
    scope.Element !== null &&
    typeof scope.Element.prototype === 'object'
  ) {
    Object.defineProperty(scope.Element.prototype, 'pseudo', {
      value: function (this: Element, type: unknown) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        if (arguments.length < 1) {
          throw new TypeError(
            "Failed to execute 'pseudo' on 'Element': 1 argument required, but only 0 present.",
          );
        }
        var normalized = normalizeType(type);
        if (normalized === null) return null;
        return pseudoFor(this, this, normalized);
      },
      writable: true,
      configurable: true,
    });
  }
  var state = windowState(globalThis);
  state['pseudoAtPoint'] = function (element: unknown): object | null {
    if (
      element === null ||
      element === undefined ||
      typeof element !== 'object' ||
      (element as Element).nodeType !== 1
    ) {
      return null;
    }
    return pseudoAtPoint(element as Element);
  };
  state['pseudoFor'] = function (element: unknown, type: unknown): object | null {
    if (
      element === null ||
      element === undefined ||
      typeof element !== 'object' ||
      (element as Element).nodeType !== 1
    ) {
      return null;
    }
    var normalized = normalizeType(type);
    if (normalized === null) return null;
    return pseudoFor(element as Element, element as Element, normalized);
  };
}
