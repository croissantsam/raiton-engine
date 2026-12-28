import { CSSOM_NAMES, makeMarginRule, makeNestedDeclarationsRule, makeRule } from './cssom-rules';
import { canonicalPageSelectorText, splitPageBody, validPageSelectorText } from './page';
import { parseRules } from './counter-rules';
import { CSSCounterStyleRule } from './counter-rules';
import { canonicalNestedSelector, canonicalSelector } from './selector-text';
import { PROPERTIES, parse, toUnsignedLong } from './properties';
import { S, SVG_DEFS } from './state';
import { RULE_STATE, ruleState } from './cssom-state';
import { CSSImportRule, mediaQueryMatches } from './stylesheets';
import { styleMapForDeclaration } from './computed-style';
import { cssSupports } from '../../../../shared/css-supports';
import { supportsCondition } from '../../../../shared/supports-condition';
import {
  CSSContainerRule,
  CSSConditionRule,
  CSSFontFaceRule,
  CSSFontPaletteValuesRule,
  CSSGroupingRule,
  CSSKeyframeRule,
  CSSKeyframesRule,
  CSSLayerBlockRule,
  CSSLayerStatementRule,
  CSSMarginRule,
  CSSMediaRule,
  CSSNestedDeclarations,
  CSSNamespaceRule,
  CSSPageRule,
  CSSPropertyRule,
  CSSRule,
  CSSScopeRule,
  CSSStyleRule,
  CSSSupportsRule,
  makeRuleList,
  mediaList,
  refreshList,
} from './cssom-constructors';
import {
  childRules,
  defineAccessor,
  ownDeclaration,
  ruleCssText,
  setRuleCssText,
} from './cssom-rule-helpers';

export function installRulePrototypesAndAccessors(): void {
  (
    globalThis as unknown as { __zipRuleDeclarationChanged?: (rule: object) => void }
  ).__zipRuleDeclarationChanged = function (rule: object) {
    var state = RULE_STATE.get(rule);
    if (state === undefined) return;
    state.dirty = true;
    S.CSSOM_EPOCH += 1;
  };

  Object.setPrototypeOf(CSSStyleRule.prototype, CSSGroupingRule.prototype);
  Object.setPrototypeOf(CSSNestedDeclarations.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSGroupingRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSConditionRule.prototype, CSSGroupingRule.prototype);
  Object.setPrototypeOf(CSSMediaRule.prototype, CSSConditionRule.prototype);
  Object.setPrototypeOf(CSSSupportsRule.prototype, CSSConditionRule.prototype);
  Object.setPrototypeOf(CSSContainerRule.prototype, CSSConditionRule.prototype);
  Object.setPrototypeOf(CSSNamespaceRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSFontFaceRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSFontPaletteValuesRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSPageRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSMarginRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSKeyframesRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSKeyframeRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSLayerBlockRule.prototype, CSSGroupingRule.prototype);
  Object.setPrototypeOf(CSSLayerStatementRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSScopeRule.prototype, CSSGroupingRule.prototype);
  Object.setPrototypeOf(CSSPropertyRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSCounterStyleRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSImportRule.prototype, CSSRule.prototype);
  Object.setPrototypeOf(CSSRule.prototype, Object.prototype);
  var constructorParents: [object, object][] = [
    [CSSStyleRule, CSSGroupingRule],
    [CSSGroupingRule, CSSRule],
    [CSSConditionRule, CSSGroupingRule],
    [CSSMediaRule, CSSConditionRule],
    [CSSSupportsRule, CSSConditionRule],
    [CSSContainerRule, CSSConditionRule],
    [CSSNestedDeclarations, CSSRule],
    [CSSNamespaceRule, CSSRule],
    [CSSFontFaceRule, CSSRule],
    [CSSFontPaletteValuesRule, CSSRule],
    [CSSPageRule, CSSRule],
    [CSSMarginRule, CSSRule],
    [CSSKeyframesRule, CSSRule],
    [CSSKeyframeRule, CSSRule],
    [CSSLayerBlockRule, CSSGroupingRule],
    [CSSLayerStatementRule, CSSRule],
    [CSSScopeRule, CSSGroupingRule],
    [CSSPropertyRule, CSSRule],
    [CSSCounterStyleRule, CSSRule],
    [CSSImportRule, CSSRule],
  ];
  for (var parentIndex = 0; parentIndex < constructorParents.length; parentIndex++) {
    try {
      Object.setPrototypeOf(
        constructorParents[parentIndex]![0],
        constructorParents[parentIndex]![1],
      );
    } catch (error) {}
  }

  for (var nameIndex = 0; nameIndex < CSSOM_NAMES.length; nameIndex++) {
    var entry = CSSOM_NAMES[nameIndex]!;
    var ctor = entry.ctor as { prototype: object };
    Object.defineProperty(ctor.prototype, Symbol.toStringTag, {
      value: entry.name,
      configurable: true,
    });
    (globalThis as unknown as Record<string, unknown>)[entry.name] = ctor;
  }

  var constants: Record<string, number> = {
    STYLE_RULE: 1,
    CHARSET_RULE: 2,
    IMPORT_RULE: 3,
    MEDIA_RULE: 4,
    FONT_FACE_RULE: 5,
    PAGE_RULE: 6,
    KEYFRAMES_RULE: 7,
    KEYFRAME_RULE: 8,
    MARGIN_RULE: 9,
    NAMESPACE_RULE: 10,
    COUNTER_STYLE_RULE: 11,
    SUPPORTS_RULE: 12,
    FONT_FEATURE_VALUES_RULE: 14,
    VIEW_TRANSITION_RULE: 15,
  };
  var constantNames = Object.keys(constants);
  for (var side = 0; side < 2; side++) {
    var target = side === 0 ? CSSRule : CSSRule.prototype;
    for (var ci = 0; ci < constantNames.length; ci++) {
      var key = constantNames[ci]!;
      Object.defineProperty(target, key, {
        value: constants[key],
        enumerable: true,
        writable: false,
        configurable: false,
      });
    }
  }

  defineAccessor(CSSRule.prototype, 'type', function () {
    return ruleState(this).type;
  });
  defineAccessor(CSSRule.prototype, 'parentRule', function () {
    return ruleState(this).parentRule;
  });
  defineAccessor(CSSRule.prototype, 'parentStyleSheet', function () {
    return ruleState(this).parentStyleSheet;
  });
  defineAccessor(
    CSSRule.prototype,
    'cssText',
    function () {
      var state = ruleState(this);
      if (state.kind === 'counter-style')
        return (this as { __zipCounter?: unknown }).__zipCounter !== undefined
          ? String(
              Object.getOwnPropertyDescriptor(CSSCounterStyleRule.prototype, 'cssText')?.get?.call(
                this,
              ),
            )
          : '';
      return ruleCssText(this);
    },
    function (value) {
      setRuleCssText(this, value);
    },
  );

  defineAccessor(
    CSSStyleRule.prototype,
    'selectorText',
    function () {
      return ruleState(this).selectorText || '';
    },
    function (value) {
      var state = ruleState(this);
      var nestedContext =
        state.parentRule !== null &&
        state.parentRule !== undefined &&
        inNestingContext(state.parentRule as object);
      var canonical = nestedContext
        ? canonicalNestedSelector(String(value), true)
        : canonicalSelector(String(value));
      // An invalid selector leaves the rule unchanged.
      if (canonical === null) return;
      state.selectorText = canonical;
      state.dirty = true;
      S.CSSOM_EPOCH += 1;
    },
  );
  defineAccessor(
    CSSStyleRule.prototype,
    'style',
    function () {
      return ownDeclaration(this).decl;
    },
    function (value) {
      ownDeclaration(this).decl.cssText = value as string;
    },
  );
  defineAccessor(CSSStyleRule.prototype, 'declarations', function () {
    var parts = ownDeclaration(this);
    return parts.state.items!;
  });
  defineAccessor(CSSStyleRule.prototype, 'styleMap', function () {
    return styleMapForDeclaration(ownDeclaration(this).decl);
  });
  defineAccessor(CSSStyleRule.prototype, 'cssRules', function () {
    var state = ruleState(this);
    if (state.childList === undefined) state.childList = makeRuleList(childRules(this));
    return state.childList;
  });
  defineAccessor(
    CSSNestedDeclarations.prototype,
    'style',
    function () {
      return ownDeclaration(this).decl;
    },
    function (value) {
      ownDeclaration(this).decl.cssText = value as string;
    },
  );

  defineAccessor(CSSGroupingRule.prototype, 'cssRules', function () {
    var state = ruleState(this);
    if (state.childList === undefined) state.childList = makeRuleList(childRules(this));
    return state.childList;
  });
  Object.defineProperty(CSSGroupingRule.prototype, 'insertRule', {
    value: function (this: object, ruleText: unknown, index?: unknown): number {
      var rules = childRules(this);
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position > rules.length) throw new DOMException('Index size error', 'IndexSizeError');
      var context = ruleInsertionContext(this);
      var parsed = parseRules(String(ruleText), false);
      for (var pi = 0; pi < parsed.length; pi++) {
        var rawEntry = parsed[pi]!;
        if (rawEntry.selectorText === undefined) continue;
        var canonicalEntry =
          context === 'nest'
            ? canonicalNestedSelector(rawEntry.selectorText, true)
            : context === 'scope'
              ? canonicalNestedSelector(rawEntry.selectorText, false)
              : canonicalSelector(rawEntry.selectorText);
        if (canonicalEntry === null) {
          throw new DOMException('Invalid rule', 'SyntaxError');
        }
        rawEntry.selectorText = canonicalEntry;
        rawEntry.cssText =
          canonicalEntry +
          ' {' +
          (rawEntry.cssText || '').slice((rawEntry.cssText || '').indexOf('{') + 1);
      }
      var state = ruleState(this);
      var inserted: object[] = [];
      if (parsed.length === 0) {
        var declarationItems = parse(String(ruleText)).filter(function (item) {
          return (
            item.name.slice(0, 2) === '--' ||
            PROPERTIES.indexOf(item.name) !== -1 ||
            SVG_DEFS[item.name] !== undefined
          );
        });
        if (declarationItems.length === 0) throw new DOMException('Invalid rule', 'SyntaxError');
        if (!inNestingContext(this)) throw new DOMException('Invalid rule', 'SyntaxError');
        inserted.push(makeNestedDeclarationsRule(declarationItems, this, state.parentStyleSheet));
      } else {
        var nesting = inNestingContext(this);
        for (var ri = 0; ri < parsed.length; ri++) {
          var created = makeRule(parsed[ri]!, this, state.parentStyleSheet);
          var createdState = RULE_STATE.get(created);
          if (nesting && createdState !== undefined && !nestedAllowedKind(createdState.kind)) {
            throw new DOMException('Invalid nested rule', 'HierarchyRequestError');
          }
          inserted.push(created);
        }
      }
      Array.prototype.splice.apply(
        rules,
        ([position, 0] as unknown[]).concat(inserted) as unknown as [number, number, ...object[]],
      );
      refreshList(this);
      return position;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSGroupingRule.prototype, 'deleteRule', {
    value: function (this: object, index: unknown): void {
      var rules = childRules(this);
      var position = toUnsignedLong(index);
      if (position >= rules.length) throw new DOMException('Index size error', 'IndexSizeError');
      rules.splice(position, 1);
      refreshList(this);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  defineAccessor(CSSConditionRule.prototype, 'conditionText', function () {
    return (ruleState(this).extra!.condition as string) || '';
  });
  defineAccessor(CSSMediaRule.prototype, 'matches', function () {
    return mediaQueryMatches((ruleState(this).extra!.condition as string) || '');
  });
  defineAccessor(CSSSupportsRule.prototype, 'matches', function () {
    var condition = (ruleState(this).extra!.condition as string) || '';
    return supportsCondition(condition, function (name: string, value: string) {
      return cssSupports(name, value);
    });
  });
  defineAccessor(CSSMediaRule.prototype, 'media', function () {
    var extra = ruleState(this).extra!;
    if (extra.mediaList === undefined)
      extra.mediaList = mediaList((extra.condition as string) || '');
    return extra.mediaList;
  });
  defineAccessor(
    CSSMediaRule.prototype,
    'conditionText',
    function () {
      return (ruleState(this).extra!.condition as string) || '';
    },
    function (value) {
      ruleState(this).extra!.condition = String(value).trim();
    },
  );
  defineAccessor(CSSContainerRule.prototype, 'containerName', function () {
    return (ruleState(this).extra!.containerName as string) || '';
  });
  defineAccessor(CSSContainerRule.prototype, 'containerQuery', function () {
    return (ruleState(this).extra!.containerQuery as string) || '';
  });
  defineAccessor(CSSContainerRule.prototype, 'conditions', function () {
    var extra = ruleState(this).extra!;
    var entries = extra.conditions || [
      { name: extra.containerName || '', query: extra.containerQuery || '' },
    ];
    return entries.map(function (entry) {
      return { name: entry.name, query: entry.query };
    });
  });

  defineAccessor(CSSNamespaceRule.prototype, 'namespaceURI', function () {
    return (ruleState(this).extra!.uri as string) || '';
  });
  defineAccessor(CSSNamespaceRule.prototype, 'prefix', function () {
    return (ruleState(this).extra!.prefix as string) || '';
  });

  defineAccessor(CSSFontFaceRule.prototype, 'style', function () {
    return ownDeclaration(this).decl;
  });
  defineAccessor(CSSFontPaletteValuesRule.prototype, 'name', function () {
    return String(ruleState(this).extra?.['name'] || '');
  });
  defineAccessor(
    CSSFontPaletteValuesRule.prototype,
    'fontFamily',
    function () {
      var items = ruleState(this).items || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i]!.name === 'font-family') return String(items[i]!.value);
      }
      return '';
    },
    function () {},
  );
  defineAccessor(
    CSSFontPaletteValuesRule.prototype,
    'basePalette',
    function () {
      var items = ruleState(this).items || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i]!.name === 'base-palette') return String(items[i]!.value);
      }
      return '';
    },
    function () {},
  );
  defineAccessor(
    CSSFontPaletteValuesRule.prototype,
    'overrideColors',
    function () {
      var items = ruleState(this).items || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i]!.name === 'override-colors') return String(items[i]!.value);
      }
      return '';
    },
    function () {},
  );
  defineAccessor(
    CSSPageRule.prototype,
    'selectorText',
    function () {
      return ruleState(this).selectorText || '';
    },
    function (value) {
      var state = ruleState(this);
      var text = String(value);
      if (!validPageSelectorText(text)) return;
      state.selectorText = canonicalPageSelectorText(text);
      state.dirty = true;
      S.CSSOM_EPOCH += 1;
    },
  );
  defineAccessor(CSSPageRule.prototype, 'style', function () {
    return ownDeclaration(this).decl;
  });
  defineAccessor(CSSPageRule.prototype, 'cssRules', function () {
    var state = ruleState(this);
    if (state.childList === undefined) state.childList = makeRuleList(childRules(this));
    return state.childList;
  });
  Object.defineProperty(CSSPageRule.prototype, 'insertRule', {
    value: function (this: object, ruleText: unknown, index?: unknown): number {
      var state = ruleState(this);
      var rules = childRules(this);
      var position = index === undefined ? 0 : toUnsignedLong(index);
      if (position > rules.length) throw new DOMException('Index size error', 'IndexSizeError');
      var parsed = splitPageBody(String(ruleText));
      if (parsed.declarations.trim() !== '' || parsed.margins.length !== 1) {
        throw new DOMException('Invalid rule', 'SyntaxError');
      }
      var marginPart = parsed.margins[0]!;
      rules.splice(
        position,
        0,
        makeMarginRule(marginPart.prelude, marginPart.body, this, state.parentStyleSheet),
      );
      refreshList(this);
      return position;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSPageRule.prototype, 'deleteRule', {
    value: function (this: object, index: unknown): void {
      var rules = childRules(this);
      var position = toUnsignedLong(index);
      if (position >= rules.length) throw new DOMException('Index size error', 'IndexSizeError');
      rules.splice(position, 1);
      refreshList(this);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  defineAccessor(CSSMarginRule.prototype, 'name', function () {
    return (ruleState(this).extra!.name as string) || '';
  });
  defineAccessor(CSSMarginRule.prototype, 'style', function () {
    return ownDeclaration(this).decl;
  });

  defineAccessor(
    CSSKeyframesRule.prototype,
    'name',
    function () {
      return (ruleState(this).extra!.name as string) || '';
    },
    function (value) {
      var text = String(value).trim();
      if (text === '' || text === 'none') return;
      ruleState(this).extra!.name = text;
      ruleState(this).dirty = true;
      S.CSSOM_EPOCH += 1;
    },
  );
  defineAccessor(CSSKeyframesRule.prototype, 'cssRules', function () {
    var state = ruleState(this);
    if (state.childList === undefined) state.childList = makeRuleList(childRules(this));
    return state.childList;
  });
  Object.defineProperty(CSSKeyframesRule.prototype, 'appendRule', {
    value: function (this: object, ruleText: unknown): void {
      var rules = childRules(this);
      var parsed = parseRules(String(ruleText), false);
      for (var index = 0; index < parsed.length; index++) {
        var item = parsed[index]!;
        if (item.selectorText === undefined) continue;
        var rule = Object.create(CSSKeyframeRule.prototype);
        RULE_STATE.set(rule, {
          kind: 'keyframe',
          type: 8,
          rawCss: item.cssText || '',
          prelude: item.selectorText,
          body: '',
          selectorText: item.selectorText,
          items: item.declarations ? item.declarations.slice() : parse(''),
          parentRule: this,
          parentStyleSheet: ruleState(this).parentStyleSheet,
        });
        rules.push(rule);
      }
      refreshList(this);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSKeyframesRule.prototype, 'deleteRule', {
    value: function (this: object, selector: unknown): void {
      var rules = childRules(this);
      var key = String(selector).trim();
      for (var index = 0; index < rules.length; index++) {
        if ((ruleState(rules[index]!).selectorText || '').trim() === key) {
          rules.splice(index, 1);
          refreshList(this);
          return;
        }
      }
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSKeyframesRule.prototype, 'findRule', {
    value: function (this: object, selector: unknown): object | null {
      var rules = childRules(this);
      var key = String(selector).trim();
      for (var index = 0; index < rules.length; index++) {
        if ((ruleState(rules[index]!).selectorText || '').trim() === key) return rules[index]!;
      }
      return null;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  defineAccessor(
    CSSKeyframeRule.prototype,
    'keyText',
    function () {
      return ruleState(this).selectorText || '';
    },
    function (value) {
      var state = ruleState(this);
      state.selectorText = String(value);
      state.dirty = true;
      S.CSSOM_EPOCH += 1;
    },
  );
  defineAccessor(CSSKeyframeRule.prototype, 'style', function () {
    return ownDeclaration(this).decl;
  });

  defineAccessor(CSSImportRule.prototype, 'media', function () {
    var extra = ruleState(this).extra!;
    if (extra.mediaList === undefined) {
      var text = (extra.media as string) || '';
      extra.mediaList = mediaList(text);
    }
    return extra.mediaList;
  });
  defineAccessor(CSSImportRule.prototype, 'layerName', function () {
    var state = ruleState(this);
    var match = /^@import[\s\S]*?\blayer(?:\(\s*([^)]*)\))?/i.exec(state.prelude);
    if (match === null) return null;
    return match[1] ? match[1].trim() : '';
  });
  defineAccessor(CSSImportRule.prototype, 'supportsText', function () {
    return null;
  });

  defineAccessor(CSSLayerBlockRule.prototype, 'name', function () {
    return (ruleState(this).extra!.name as string) || '';
  });
  defineAccessor(CSSLayerStatementRule.prototype, 'nameList', function () {
    var names = (ruleState(this).extra!.names as string[]) || [];
    return Object.freeze(names.slice());
  });
  function scopeSelectorText(raw: unknown): string | null {
    var text = typeof raw === 'string' ? raw.trim() : '';
    if (text === '') return null;
    if (text.charAt(0) === '(' && text.charAt(text.length - 1) === ')') {
      return text.slice(1, -1).trim();
    }
    return text;
  }
  defineAccessor(CSSScopeRule.prototype, 'start', function () {
    return scopeSelectorText(ruleState(this).extra!.start);
  });
  defineAccessor(CSSScopeRule.prototype, 'end', function () {
    return scopeSelectorText(ruleState(this).extra!.end);
  });
  defineAccessor(CSSPropertyRule.prototype, 'name', function () {
    return (ruleState(this).extra!.name as string) || '';
  });
  defineAccessor(CSSPropertyRule.prototype, 'syntax', function () {
    return (ruleState(this).extra!.syntax as string) || '';
  });
  defineAccessor(CSSPropertyRule.prototype, 'inherits', function () {
    return String(ruleState(this).extra!.inherits).toLowerCase() === 'true';
  });
  defineAccessor(CSSPropertyRule.prototype, 'initialValue', function () {
    var value = ruleState(this).extra!.initialValue;
    return value === undefined ? null : value;
  });
}

function ruleInsertionContext(rule: object): string {
  var state = RULE_STATE.get(rule);
  while (state !== undefined) {
    if (state.kind === 'scope') return 'scope';
    if (state.kind === 'style') return 'nest';
    if (state.parentRule === null || state.parentRule === undefined) return 'top';
    state = RULE_STATE.get(state.parentRule);
  }
  return 'top';
}

function inNestingContext(rule: object): boolean {
  var state = RULE_STATE.get(rule);
  while (state !== undefined) {
    if (state.kind === 'style') return true;
    if (state.parentRule === null || state.parentRule === undefined) return false;
    state = RULE_STATE.get(state.parentRule);
  }
  return false;
}

var NESTED_ALLOWED: Record<string, boolean> = {
  style: true,
  media: true,
  supports: true,
  container: true,
  'layer-block': true,
  'layer-statement': true,
  scope: true,
  'nested-declarations': true,
  'at-rule': true,
};

function nestedAllowedKind(kind: string): boolean {
  return NESTED_ALLOWED[kind] === true;
}
