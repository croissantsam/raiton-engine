import { SHEETS } from './state';
import {
  parseLayerNamePath,
  parseRules,
  parseScopePrelude,
  parseStyleBlock,
} from './counter-rules';
import type { ParsedRule } from './counter-rules';
import { parseContainerAtPrelude } from './container-query';
import {
  expandPageMargin,
  pageRuleSelector,
  preparePageSizeDescriptor,
  splitPageBody,
} from './page';
import { atPropertyDefinition, syntaxStringForRule } from './registered-properties';
import { fontPaletteRuleName, parseFontFaceBody, parseFontPaletteBody } from './font-descriptors';
import { canonicalLocationRule, canonicalNavigationRule } from './navigation-rules';
import { parse } from './properties';
import type { StyleItem } from './computed-values';
import { CSSImportRule, CSSStyleSheet } from './stylesheets';
import {
  CSSConditionRule,
  CSSContainerRule,
  CSSFontFaceRule,
  CSSFontPaletteValuesRule,
  CSSGroupingRule,
  CSSMarginRule,
  CSSNestedDeclarations,
  CSSRuleList,
  MediaList,
  CSSKeyframeRule,
  CSSKeyframesRule,
  CSSLayerBlockRule,
  CSSLayerStatementRule,
  CSSMediaRule,
  CSSNamespaceRule,
  CSSPageRule,
  CSSPropertyRule,
  CSSRule,
  CSSScopeRule,
  CSSStyleRule,
  CSSSupportsRule,
  RULE_STATE,
  mediaList,
  ruleState,
} from './cssom';
import type { RuleState } from './cssom';

interface ParsedImportPrelude {
  href: string;
  media: string;
  rest: string;
  layer: string | null;
  supports: string | null;
}

function parseImportPrelude(prelude: string): ParsedImportPrelude | null {
  var match = /^@import\s+(?:url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3)\s*([\s\S]*)$/i.exec(
    prelude.trim(),
  );
  if (match === null) return null;
  var href = match[2] !== undefined ? match[2]! : match[4]!;
  var rest = (match[5] || '').trim();
  var layer: string | null = null;
  var supports: string | null = null;
  var media = rest;
  var layerMatch = /^layer(\s*\(([^)]*)\))?\s*/i.exec(media);
  if (layerMatch !== null) {
    if (layerMatch[2] !== undefined) {
      var layerName = layerMatch[2].trim();
      if (parseLayerNamePath(layerName) !== null) {
        layer = layerName;
        media = media.slice(layerMatch[0].length).trim();
      }
    } else {
      layer = '';
      media = media.slice(layerMatch[0].length).trim();
    }
  }
  if (/^supports\(/i.test(media)) {
    var depth = 0;
    var end = 0;
    for (var index = 8; index < media.length; index++) {
      if (media.charAt(index) === '(') depth++;
      else if (media.charAt(index) === ')') {
        depth--;
        if (depth === 0) {
          end = index + 1;
          break;
        }
      }
    }
    if (end > 0) {
      supports = media.slice(9, end - 1).trim();
      media = media.slice(end).trim();
    }
  }
  return { href: href, media: media, rest: rest, layer: layer, supports: supports };
}

function canonicalImportText(parsed: ParsedImportPrelude): string {
  var escapedHref = parsed.href.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  var text = '@import url("' + escapedHref + '")';
  if (parsed.layer !== null) {
    text += parsed.layer === '' ? ' layer' : ' layer(' + parsed.layer + ')';
  }
  if (parsed.supports !== null) text += ' supports(' + parsed.supports + ')';
  if (parsed.media !== '') text += ' ' + parsed.media;
  return text + ';';
}

function atNameOf(prelude: string): string {
  var match = /^@([a-z-]+)/i.exec(prelude.trim());
  return match === null ? '' : match[1]!.toLowerCase();
}

function parseNamespace(prelude: string): { prefix: string; uri: string } {
  var rest = prelude.replace(/^@namespace\b/i, '').trim();
  var match = /^([A-Za-z_][A-Za-z0-9_-]*)?\s*(?:url\(\s*)?(['"]?)([^'")\s]+)\2\s*\)?$/.exec(rest);
  if (match === null) return { prefix: '', uri: '' };
  return { prefix: match[1] || '', uri: match[3] || '' };
}

var KEYFRAME_RANGE_NAMES = [
  'cover',
  'contain',
  'entry',
  'exit',
  'entry-crossing',
  'exit-crossing',
  'scroll',
];

function validKeyframeOffsetToken(token: string): boolean {
  var lower = token.toLowerCase();
  if (
    lower.indexOf('calc(') === 0 ||
    lower.indexOf('min(') === 0 ||
    lower.indexOf('max(') === 0 ||
    lower.indexOf('clamp(') === 0
  ) {
    if (token.charAt(token.length - 1) !== ')') return false;
    var depth = 0;
    for (var i = 0; i < token.length; i++) {
      var ch = token.charAt(i);
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth < 0) return false;
      }
    }
    return depth === 0 && token.indexOf('%') !== -1;
  }
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))%$/.exec(token);
  if (match === null) return false;
  var number = Number(match[1]);
  return isFinite(number) && number >= 0 && number <= 100;
}

function validKeyframeSelector(selector: string): boolean {
  var parts = selector.split(',');
  for (var p = 0; p < parts.length; p++) {
    var part = parts[p]!.trim();
    if (part === '') return false;
    var lower = part.toLowerCase();
    if (lower === 'from' || lower === 'to') continue;
    var tokens: string[] = [];
    var token = '';
    var parenDepth = 0;
    for (var c = 0; c < part.length; c++) {
      var ch = part.charAt(c);
      if (ch === '(') parenDepth++;
      else if (ch === ')' && parenDepth > 0) parenDepth--;
      if (/\s/.test(ch) && parenDepth === 0) {
        if (token !== '') {
          tokens.push(token);
          token = '';
        }
        continue;
      }
      token += ch;
    }
    if (token !== '') tokens.push(token);
    if (tokens.length === 1) {
      if (!validKeyframeOffsetToken(tokens[0]!)) return false;
      continue;
    }
    if (tokens.length === 2) {
      if (KEYFRAME_RANGE_NAMES.indexOf(tokens[0]!.toLowerCase()) === -1) return false;
      if (!validKeyframeOffsetToken(tokens[1]!)) return false;
      continue;
    }
    return false;
  }
  return true;
}

var KEYFRAME_FORBIDDEN_PREFIX = 'animation-';

function keyframeDeclarations(declarations: unknown): unknown[] {
  if (!Array.isArray(declarations)) return [];
  var out: unknown[] = [];
  for (var i = 0; i < declarations.length; i++) {
    var item = declarations[i] as { name?: unknown };
    var name = String(item && item.name !== undefined ? item.name : '');
    if (name === 'animation') continue;
    if (name.indexOf(KEYFRAME_FORBIDDEN_PREFIX) === 0 && name !== 'animation-timing-function') {
      continue;
    }
    out.push(item);
  }
  return out;
}

function parseKeyframesBody(
  body: string,
  parentRule: object,
  parentSheet: object | null,
): object[] {
  var raw = parseRules(body, false);
  var result: object[] = [];
  for (var index = 0; index < raw.length; index++) {
    var entry = raw[index]!;
    if (entry.selectorText === undefined) continue;
    if (!validKeyframeSelector(entry.selectorText)) continue;
    var rule = Object.create(CSSKeyframeRule.prototype);
    RULE_STATE.set(rule, {
      kind: 'keyframe',
      type: 8,
      rawCss: entry.cssText || entry.selectorText + ' { }',
      prelude: entry.selectorText,
      body: '',
      selectorText: entry.selectorText,
      items: keyframeDeclarations(entry.declarations) as never,
      parentRule: parentRule,
      parentStyleSheet: parentSheet,
    });
    result.push(rule);
  }
  return result;
}

export function makeNestedDeclarationsRule(
  items: StyleItem[],
  parentRule: object | null,
  parentSheet: object | null,
): object {
  var nestedDeclarations = Object.create(CSSNestedDeclarations.prototype);
  RULE_STATE.set(nestedDeclarations, {
    kind: 'nested-declarations',
    type: 0,
    rawCss: '',
    prelude: '',
    body: '',
    items: items.slice(),
    parentRule: parentRule,
    parentStyleSheet: parentSheet,
  });
  return nestedDeclarations;
}

export function makeRule(
  raw: ParsedRule,
  parentRule: object | null,
  parentSheet: object | null,
): object {
  if (raw.__zipCounter !== undefined) {
    var counter = raw as unknown as object;
    RULE_STATE.set(counter, {
      kind: 'counter-style',
      type: 11,
      rawCss: '',
      prelude: '',
      body: '',
      parentRule: parentRule,
      parentStyleSheet: parentSheet,
    });
    Object.defineProperty(counter, '__zipSheet', {
      value: parentSheet,
      configurable: true,
    });
    return counter;
  }
  if (raw.importPrelude !== undefined) {
    var parsedImport = parseImportPrelude(raw.importPrelude)!;
    var importRule = Object.create(CSSImportRule.prototype);
    var innerSheet = Object.create(CSSStyleSheet.prototype);
    SHEETS.set(innerSheet, {
      rules: [],
      disabled: false,
      ownerNode: null,
      href: parsedImport.href,
      title: null,
      mediaValue: parsedImport.media === '' ? 'all' : parsedImport.media,
      parentStyleSheet: parentSheet,
      ownerRule: importRule,
    });
    Object.defineProperty(importRule, '__zipImportSheet', {
      value: innerSheet,
      configurable: true,
    });
    Object.defineProperty(importRule, '__zipImportHref', {
      value: parsedImport.href,
      configurable: true,
    });
    RULE_STATE.set(importRule, {
      kind: 'import',
      type: 3,
      rawCss: canonicalImportText(parsedImport),
      prelude: raw.importPrelude,
      body: '',
      parentRule: parentRule,
      parentStyleSheet: parentSheet,
      extra: {
        media: parsedImport.media,
        layer: parsedImport.layer,
        supports: parsedImport.supports,
        importRule: importRule,
      },
    });
    return importRule;
  }
  if (raw.__zipNestedDeclarations === true) {
    return makeNestedDeclarationsRule(
      raw.declarations ? raw.declarations : parse(''),
      parentRule,
      parentSheet,
    );
  }
  if (raw.atPrelude !== undefined) {
    var prelude = raw.atPrelude;
    var body = raw.atBody === undefined ? '' : raw.atBody;
    var name = atNameOf(prelude);
    if (name === 'media') {
      var mediaRule = Object.create(CSSMediaRule.prototype);
      var mediaCondition = prelude.replace(/^@media\b/i, '').trim();
      RULE_STATE.set(mediaRule, {
        kind: 'media',
        type: 4,
        rawCss: raw.cssText || prelude + ' { ' + body + ' }',
        prelude: prelude,
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        children: [],
        extra: { condition: mediaCondition, mediaList: mediaList(mediaCondition) },
      });
      fillGroupingChildren(mediaRule, raw, body, parseRules(body), parentSheet);
      return mediaRule;
    }
    if (name === 'supports') {
      var supportsRule = Object.create(CSSSupportsRule.prototype);
      var supportsCondition = prelude.replace(/^@supports\b/i, '').trim();
      RULE_STATE.set(supportsRule, {
        kind: 'supports',
        type: 12,
        rawCss: raw.cssText || prelude + ' { ' + body + ' }',
        prelude: prelude,
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        children: [],
        extra: { condition: supportsCondition },
      });
      fillGroupingChildren(supportsRule, raw, body, parseRules(body), parentSheet);
      return supportsRule;
    }
    if (name === 'container') {
      var containerRule = Object.create(CSSContainerRule.prototype);
      var parsedContainer = parseContainerAtPrelude(prelude);
      var containerName = parsedContainer === null ? '' : parsedContainer.name;
      var containerQuery = parsedContainer === null ? '' : parsedContainer.query;
      var containerCondition = parsedContainer === null ? '' : parsedContainer.condition;
      var containerConditions = parsedContainer === null ? [] : parsedContainer.conditions;
      var containerPrelude =
        '@container' + (containerCondition === '' ? '' : ' ' + containerCondition);
      RULE_STATE.set(containerRule, {
        kind: 'container',
        type: 0,
        rawCss: raw.cssText || prelude + ' { ' + body + ' }',
        prelude: containerPrelude,
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        children: [],
        extra: {
          condition: containerCondition,
          containerName: containerName,
          containerQuery: containerQuery,
          conditions: containerConditions,
        },
      });
      fillGroupingChildren(containerRule, raw, body, parseRules(body), parentSheet);
      return containerRule;
    }
    if (name === 'namespace') {
      var namespaceRule = Object.create(CSSNamespaceRule.prototype);
      var ns = parseNamespace(prelude);
      RULE_STATE.set(namespaceRule, {
        kind: 'namespace',
        type: 10,
        rawCss: raw.cssText || prelude + ';',
        prelude: prelude,
        body: '',
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        extra: { prefix: ns.prefix, uri: ns.uri },
      });
      return namespaceRule;
    }
    if (name === 'font-face') {
      var fontRule = Object.create(CSSFontFaceRule.prototype);
      RULE_STATE.set(fontRule, {
        kind: 'font-face',
        type: 5,
        rawCss: raw.cssText || prelude + ' {' + body + '}',
        prelude: prelude,
        body: body,
        items: parseFontFaceBody(body),
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
      });
      return fontRule;
    }
    if (name === 'font-palette-values') {
      var paletteRule = Object.create(CSSFontPaletteValuesRule.prototype);
      var paletteName = fontPaletteRuleName(prelude) || '';
      RULE_STATE.set(paletteRule, {
        kind: 'font-palette-values',
        type: 0,
        rawCss: raw.cssText || prelude + ' {' + body + '}',
        prelude: prelude,
        body: body,
        items: parseFontPaletteBody(body),
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        extra: { name: paletteName },
      });
      return paletteRule;
    }
    if (name === 'page') {
      var pageRule = Object.create(CSSPageRule.prototype);
      var pageParts = splitPageBody(body);
      var pageItems = parse(pageParts.declarations, true);
      expandPageMargin(pageItems);
      for (var pageItemIndex = pageItems.length - 1; pageItemIndex >= 0; pageItemIndex--) {
        var pageItem = pageItems[pageItemIndex]!;
        if (pageItem.name !== 'size') continue;
        var pageSize = preparePageSizeDescriptor(String(pageItem.value));
        if (pageSize === null) {
          pageItems.splice(pageItemIndex, 1);
        } else {
          pageItem.value = pageSize;
        }
      }
      if (pageParts.pageOrientation !== null) {
        pageItems.push({
          name: 'page-orientation',
          value: pageParts.pageOrientation,
          important: false,
        });
      }
      RULE_STATE.set(pageRule, {
        kind: 'page',
        type: 6,
        rawCss: raw.cssText || prelude + ' {' + body + '}',
        prelude: prelude,
        body: body,
        selectorText: pageRuleSelector(prelude),
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        items: pageItems,
        children: [],
      });
      var pageState = ruleState(pageRule);
      for (var marginIndex = 0; marginIndex < pageParts.margins.length; marginIndex++) {
        var marginPart = pageParts.margins[marginIndex]!;
        pageState.children!.push(
          makeMarginRule(marginPart.prelude, marginPart.body, pageRule, parentSheet),
        );
      }
      return pageRule;
    }
    if (name === 'keyframes' || name === '-webkit-keyframes') {
      var keyframes = Object.create(CSSKeyframesRule.prototype);
      var keyName = prelude.replace(/^@[a-z-]*keyframes\b/i, '').trim();
      RULE_STATE.set(keyframes, {
        kind: 'keyframes',
        type: 7,
        rawCss: raw.cssText || prelude + ' {' + body + '}',
        prelude: prelude,
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        children: [],
        extra: { name: keyName },
      });
      var kfRuleState = ruleState(keyframes);
      kfRuleState.children = parseKeyframesBody(body, keyframes, parentSheet);
      return keyframes;
    }
    if (name === 'location') {
      var locationRule = Object.create(CSSRule.prototype);
      var canonicalLocation = canonicalLocationRule(prelude, body);
      RULE_STATE.set(locationRule, {
        kind: 'location',
        type: 0,
        rawCss:
          canonicalLocation === null
            ? raw.cssText || prelude + ' {' + body + '}'
            : canonicalLocation.cssText,
        prelude: canonicalLocation === null ? prelude : canonicalLocation.prelude,
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        children: [],
      });
      return locationRule;
    }
    if (name === 'navigation') {
      var navigationRule = Object.create(CSSRule.prototype);
      var canonicalNavigation = canonicalNavigationRule(prelude, body);
      RULE_STATE.set(navigationRule, {
        kind: 'navigation',
        type: 0,
        rawCss:
          canonicalNavigation === null
            ? raw.cssText || prelude + ' {' + body + '}'
            : canonicalNavigation.cssText,
        prelude: canonicalNavigation === null ? prelude : canonicalNavigation.prelude,
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        children: [],
      });
      fillGroupingChildren(navigationRule, raw, body, parseRules(body), parentSheet);
      return navigationRule;
    }
    if (name === 'starting-style') {
      var startingStyle = Object.create(CSSRule.prototype);
      RULE_STATE.set(startingStyle, {
        kind: 'starting-style',
        type: 0,
        rawCss: raw.cssText || prelude + ' {' + body + '}',
        prelude: '@starting-style',
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        children: [],
      });
      fillGroupingChildren(startingStyle, raw, body, parseRules(body), parentSheet);
      return startingStyle;
    }
    if (name === 'layer') {
      if (raw.atBody === undefined) {
        var statement = Object.create(CSSLayerStatementRule.prototype);
        RULE_STATE.set(statement, {
          kind: 'layer-statement',
          type: 0,
          rawCss: raw.cssText || prelude + ';',
          prelude: prelude,
          body: '',
          parentRule: parentRule,
          parentStyleSheet: parentSheet,
          extra: {
            names: prelude
              .replace(/^@layer\b/i, '')
              .split(',')
              .map(function (part) {
                return part.trim();
              })
              .filter(function (part) {
                return part !== '';
              }),
          },
        });
        return statement;
      }
      var layerRule = Object.create(CSSLayerBlockRule.prototype);
      RULE_STATE.set(layerRule, {
        kind: 'layer-block',
        type: 0,
        rawCss: raw.cssText || prelude + ' {' + body + '}',
        prelude: prelude,
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        children: [],
        extra: { name: prelude.replace(/^@layer\b/i, '').trim() },
      });
      fillGroupingChildren(layerRule, raw, body, parseRules(body), parentSheet);
      return layerRule;
    }
    if (name === 'scope') {
      var scopeRule = Object.create(CSSScopeRule.prototype);
      var scopeParsed = parseScopePrelude(prelude) || { start: '', end: '' };
      var start = scopeParsed.start;
      var end = scopeParsed.end;
      RULE_STATE.set(scopeRule, {
        kind: 'scope',
        type: 0,
        rawCss: raw.cssText || prelude + ' {' + body + '}',
        prelude: prelude,
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        children: [],
        extra: { start: start, end: end },
      });
      if (raw.children === undefined && raw.declarations === undefined) {
        var scopeBody = parseStyleBlock(body, false);
        raw.declarations = scopeBody.items;
        raw.children = scopeBody.children;
      }
      fillGroupingChildren(scopeRule, raw, body, parseRules(body), parentSheet);
      return scopeRule;
    }
    if (name === 'property') {
      var propertyRule = Object.create(CSSPropertyRule.prototype);
      var items = parse(body);
      var declarations: Record<string, string | undefined> = {};
      for (var pi = 0; pi < items.length; pi++) {
        declarations[items[pi]!.name] = String(items[pi]!.value);
      }
      if (
        declarations['initial-value'] === undefined &&
        /(?:^|;)\s*initial-value\s*:/i.test(body)
      ) {
        declarations['initial-value'] = '';
      }
      var propertyName = prelude.replace(/^@property\b/i, '').trim();
      var syntaxRaw = declarations['syntax'];
      var syntaxValue = syntaxRaw === undefined ? '*' : syntaxStringForRule(syntaxRaw) || '';
      var inheritsRaw = declarations['inherits'];
      var inheritsValue =
        inheritsRaw !== undefined && inheritsRaw.trim().toLowerCase() === 'false' ? false : true;
      var initialRaw = declarations['initial-value'];
      var definition = atPropertyDefinition(
        propertyName,
        syntaxValue,
        inheritsRaw === undefined ? null : inheritsRaw,
        initialRaw === undefined ? null : initialRaw,
      );
      RULE_STATE.set(propertyRule, {
        kind: 'property',
        type: 0,
        rawCss: raw.cssText || prelude + ' {' + body + '}',
        prelude: prelude,
        body: body,
        parentRule: parentRule,
        parentStyleSheet: parentSheet,
        extra: {
          name: propertyName,
          syntax: definition === null ? syntaxValue : definition.syntax,
          inherits: definition === null ? inheritsValue : definition.inherits,
          initialValue: initialRaw === undefined ? null : initialRaw,
        },
      });
      return propertyRule;
    }
    var other = Object.create(CSSRule.prototype);
    RULE_STATE.set(other, {
      kind: 'at-rule',
      type: 0,
      rawCss: raw.cssText || prelude + ' {' + body + '}',
      prelude: prelude,
      body: body,
      parentRule: parentRule,
      parentStyleSheet: parentSheet,
    });
    return other;
  }
  var styleRule = Object.create(CSSStyleRule.prototype);
  RULE_STATE.set(styleRule, {
    kind: 'style',
    type: 1,
    rawCss: raw.cssText || '',
    prelude: raw.selectorText || '',
    body: '',
    selectorText: raw.selectorText || '',
    items: raw.declarations ? raw.declarations.slice() : parse(''),
    parentRule: parentRule,
    parentStyleSheet: parentSheet,
    children: [],
  });
  if (raw.children !== undefined) {
    var styleRuleState = ruleState(styleRule);
    for (var childIndex = 0; childIndex < raw.children.length; childIndex++) {
      styleRuleState.children!.push(makeRule(raw.children[childIndex]!, styleRule, parentSheet));
    }
  }
  return styleRule;
}

export function makeMarginRule(
  prelude: string,
  body: string,
  parentRule: object | null,
  parentSheet: object | null,
): object {
  var nameMatch = /^@([a-z-]+)/i.exec(prelude.trim());
  var name = nameMatch === null ? '' : nameMatch[1]!.toLowerCase();
  var marginItems = parse(body);
  expandPageMargin(marginItems);
  var marginRule = Object.create(CSSMarginRule.prototype);
  RULE_STATE.set(marginRule, {
    kind: 'margin-rule',
    type: 0,
    rawCss: prelude + ' {' + body + '}',
    prelude: prelude,
    body: body,
    parentRule: parentRule,
    parentStyleSheet: parentSheet,
    items: marginItems,
    extra: { name: name },
  });
  return marginRule;
}

function fillGroupingChildren(
  rule: object,
  raw: ParsedRule,
  body: string,
  rawRules: ParsedRule[],
  parentSheet: object | null,
): void {
  var state = ruleState(rule);
  if (state.children === undefined) state.children = [];
  if (raw.children !== undefined || raw.declarations !== undefined) {
    if (raw.declarations !== undefined && raw.declarations.length > 0) {
      state.children.push(makeNestedDeclarationsRule(raw.declarations, rule, parentSheet));
    }
    var nested = raw.children === undefined ? [] : raw.children;
    for (var nestedIndex = 0; nestedIndex < nested.length; nestedIndex++) {
      state.children.push(makeRule(nested[nestedIndex]!, rule, parentSheet));
    }
    return;
  }
  void body;
  for (var index = 0; index < rawRules.length; index++) {
    var child = makeRule(rawRules[index]!, rule, parentSheet);
    state.children.push(child);
  }
}

export var CSSOM_NAMES: { name: string; ctor: unknown }[] = [
  { name: 'CSSRule', ctor: CSSRule },
  { name: 'CSSStyleRule', ctor: CSSStyleRule },
  { name: 'CSSNestedDeclarations', ctor: CSSNestedDeclarations },
  { name: 'CSSGroupingRule', ctor: CSSGroupingRule },
  { name: 'CSSConditionRule', ctor: CSSConditionRule },
  { name: 'CSSMediaRule', ctor: CSSMediaRule },
  { name: 'CSSSupportsRule', ctor: CSSSupportsRule },
  { name: 'CSSContainerRule', ctor: CSSContainerRule },
  { name: 'CSSNamespaceRule', ctor: CSSNamespaceRule },
  { name: 'CSSFontFaceRule', ctor: CSSFontFaceRule },
  { name: 'CSSPageRule', ctor: CSSPageRule },
  { name: 'CSSMarginRule', ctor: CSSMarginRule },
  { name: 'CSSKeyframesRule', ctor: CSSKeyframesRule },
  { name: 'CSSKeyframeRule', ctor: CSSKeyframeRule },
  { name: 'CSSLayerBlockRule', ctor: CSSLayerBlockRule },
  { name: 'CSSLayerStatementRule', ctor: CSSLayerStatementRule },
  { name: 'CSSScopeRule', ctor: CSSScopeRule },
  { name: 'CSSPropertyRule', ctor: CSSPropertyRule },
  { name: 'CSSRuleList', ctor: CSSRuleList },
  { name: 'MediaList', ctor: MediaList },
];
