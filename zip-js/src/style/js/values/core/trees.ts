import { host as zipHost } from 'zip:host';
import { windowState } from '../../../../shared/window-state';
import {
  DOC_RULES,
  LINK_SHEETS,
  MATHML_NS,
  PI_SHEETS,
  S,
  SHEETS,
  STYLE_RULES,
  SVG_NS,
} from './state';
import { cascadePut, find, parse, put, textOf } from './properties';
import { parseRules } from './counter-rules';
import { RULE_STATE } from './cssom-state';
import type { RuleState } from './cssom-state';
import { replaceNesting, selectorHasNesting, splitSelectorText } from './selector-text';
import { resolveEnvFunctions } from './env';
import { cssSupports } from '../../../../shared/css-supports';
import {
  containerQueryIsStyleOnly,
  evaluateContainerCondition,
  evaluateKnownSizeFeature,
  parseContainerRulePrelude,
} from './container-query';
import type { ContainerCondition } from './container-query';
import { supportsCondition } from '../../../../shared/supports-condition';
import {
  getDefaultStyleTitle,
  linkActive,
  linkCssText,
  makeSheet,
  mediaQueryMatches,
  styleElementDisabled,
  styleElementTypeIsCss,
  styleMediaMatches,
  styleSheetFor,
} from './stylesheets';
import type { StyleItem } from './computed-values';
import {
  evaluateAngleDegrees,
  evaluateLengthText,
  evaluateMathNumberText,
  evaluateResolutionDpi,
  evaluateTimeSeconds,
} from './zoom-value';
import { hasShadowPseudo, shadowSelectorMatches } from './shadow-selector';
import type { ShadowScopeKind } from './shadow-selector';
import {
  atPropertyDefinition,
  computeRegisteredValue,
  isCssWideKeyword,
  javascriptRegistrationsList,
  registeredPropertyEpoch,
} from './registered-properties';
import type { PropertyRegistration } from './registered-properties';
import { colorSchemeOf } from './computed-values-color';

export var previousAttributeSet = zipHost.__zipAttributeSet;

export var previousAttributeSetNS = zipHost.__zipAttributeSetNS;

export function rulesKey(rules: unknown[]): string {
  var parts: string[] = [];
  for (var index = 0; index < rules.length; index++) {
    parts.push(String((rules[index] as { cssText?: string }).cssText || ''));
  }
  return parts.join('\u0002');
}

export function sheetRulesForNode(node: Element): unknown[] {
  if (node.localName === 'style') {
    var sheet = styleSheetFor(node);
    if (sheet === null) return [];
    var state = SHEETS.get(sheet);
    return state === undefined ? [] : state.rules;
  }
  if (node.localName === 'link') {
    var linkSheet = LINK_SHEETS.get(node);
    if (linkSheet !== undefined) {
      var linkState = SHEETS.get(linkSheet);
      return linkState === undefined ? [] : linkState.rules;
    }
    return parseRules(linkCssText(node));
  }
  return [];
}

var SHEET_KEY_CACHE = new WeakMap<
  object,
  {
    revision: number;
    epoch: number;
    linkEpoch: number;
    features: string;
    defaultTitle: string;
    key: string;
  }
>();

// The style and link nodes of a document change only with the DOM. The list
// stays cached until the tree changes, while the key still reads the live
// rules and attributes of every node.
function styleRootFor(element: Element): Document | ShadowRoot {
  try {
    if (typeof element.getRootNode === 'function') {
      var registeredRoot = element.getRootNode() as Node;
      if (
        registeredRoot !== null &&
        registeredRoot !== undefined &&
        registeredRoot.nodeType === 11 &&
        (registeredRoot as ShadowRoot).host !== null &&
        (registeredRoot as ShadowRoot).host !== undefined
      ) {
        return registeredRoot as unknown as ShadowRoot;
      }
    }
  } catch (error) {}
  var ownerDoc = element.ownerDocument || globalThis.document;
  return ownerDoc as Document;
}

function sheetNodes(document_: Document | ShadowRoot): Element[] {
  var found = document_.querySelectorAll('style,link');
  var nodes: Element[] = [];
  for (var index = 0; index < found.length; index++) nodes.push(found[index]!);
  return nodes;
}

export function stylesheetKey(document_: Document | ShadowRoot): string {
  if (S.COMPUTED_SCOPE_KEYS !== null) {
    var scopedKey = S.COMPUTED_SCOPE_KEYS.get(document_ as Document);
    if (scopedKey !== undefined) return scopedKey;
  }
  var revisionHook = (zipHost as unknown as { __zipDocumentRevision?: () => number })
    .__zipDocumentRevision;
  var revision = typeof revisionHook === 'function' ? revisionHook() : -1;
  var features = JSON.stringify(windowState(globalThis)['displayFeatures'] ?? []);
  var defaultTitle = getDefaultStyleTitle(document_);
  var keyCached = revision !== -1 ? SHEET_KEY_CACHE.get(document_ as object) : undefined;
  if (
    keyCached !== undefined &&
    keyCached.revision === revision &&
    keyCached.epoch === S.CSSOM_EPOCH &&
    keyCached.linkEpoch === S.LINK_EPOCH &&
    keyCached.features === features &&
    keyCached.defaultTitle === defaultTitle
  ) {
    return keyCached.key;
  }
  var nodes = sheetNodes(document_);
  var parts: string[] = ['f=' + features, 't=' + defaultTitle];
  for (var index = 0; index < nodes.length; index++) {
    var node = nodes[index];
    if (node!.localName === 'style') {
      parts.push(
        's' +
          (styleElementTypeIsCss(node!) ? '1' : '0') +
          (styleElementDisabled(node!) ? '0' : '1') +
          '\u0001' +
          (node!.getAttribute('media') || '') +
          '\u0001' +
          (styleMediaMatches(node!) ? '1' : '0') +
          '\u0001' +
          (typeof node!.textContent === 'string' ? node!.textContent : '') +
          '\u0001' +
          rulesKey(sheetRulesForNode(node!)),
      );
    } else if (node!.localName === 'link') {
      parts.push(
        'l' +
          (linkActive(node!) ? '1' : '0') +
          '\u0001' +
          (node!.getAttribute('media') || '') +
          '\u0001' +
          (styleMediaMatches(node!) ? '1' : '0') +
          '\u0001' +
          (node!.getAttribute('rel') || '') +
          '\u0001' +
          (node!.getAttribute('title') || '') +
          '\u0001' +
          (node!.getAttribute('href') || '') +
          '\u0001' +
          linkCssText(node!) +
          '\u0001' +
          rulesKey(sheetRulesForNode(node!)),
      );
    }
  }
  var piEntries = PI_SHEETS.get(document_ as object);
  if (Array.isArray(piEntries)) {
    for (var piIndex = 0; piIndex < piEntries.length; piIndex++) {
      var piEntry = piEntries[piIndex] as { sheet?: unknown; href?: string };
      var piSheetState = SHEETS.get(piEntry.sheet as object);
      var piRules = piSheetState === undefined ? [] : piSheetState.rules;
      parts.push('p' + (piEntry.href || '') + '\u0001' + rulesKey(piRules));
    }
  }
  var key = parts.join('\u0000');
  if (S.COMPUTED_SCOPE_KEYS !== null) S.COMPUTED_SCOPE_KEYS.set(document_ as Document, key);
  if (revision !== -1) {
    SHEET_KEY_CACHE.set(document_ as object, {
      revision: revision,
      epoch: S.CSSOM_EPOCH,
      linkEpoch: S.LINK_EPOCH,
      features: features,
      defaultTitle: defaultTitle,
      key: key,
    });
  }
  return key;
}

export function styleRulesFor(node: Element): unknown[] {
  var text = typeof node.textContent === 'string' ? node.textContent : '';
  var cached = STYLE_RULES.get(node);
  if (cached !== undefined && cached.text === text) {
    return cached.rules;
  }
  var rules = parseRules(text);
  STYLE_RULES.set(node, { text: text, rules: rules });
  return rules;
}

export interface DocumentRules {
  rules: unknown[];
  matchable: unknown[];
  properties: PropertyRegistration[];
}

type Specificity = [number, number, number];

function skipBalanced(selector: string, start: number): number {
  var depth = 0;
  var quote = '';
  var index = start;
  while (index < selector.length) {
    var ch = selector.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      index++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      index++;
      continue;
    }
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return index + 1;
    }
    index++;
  }
  return selector.length;
}

function readSelectorIdent(selector: string, start: number): number {
  var index = start;
  while (index < selector.length) {
    var ch = selector.charAt(index);
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (/[A-Za-z0-9_-]/.test(ch) || ch.charCodeAt(0) >= 128) {
      index++;
      continue;
    }
    break;
  }
  return index;
}

function compareSpecificity(left: Specificity, right: Specificity): number {
  if (left[0] !== right[0]) return left[0] - right[0];
  if (left[1] !== right[1]) return left[1] - right[1];
  return left[2] - right[2];
}

function addSpecificity(target: Specificity, value: Specificity): void {
  target[0] += value[0];
  target[1] += value[1];
  target[2] += value[2];
}

function specificityOfSelector(selectorText: string): Specificity {
  var parts = splitSelectorText(selectorText);
  var best: Specificity = [0, 0, 0];
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!.trim();
    if (part === '') continue;
    var spec = specificityOfComplex(part);
    if (compareSpecificity(spec, best) > 0) best = spec;
  }
  return best;
}

function specificityOfComplex(selector: string): Specificity {
  var result: Specificity = [0, 0, 0];
  var index = 0;
  var length = selector.length;
  while (index < length) {
    var ch = selector.charAt(index);
    if (/[ \t\n\r\f>+~,*]/.test(ch)) {
      index++;
      continue;
    }
    if (ch === '#') {
      result[0]++;
      index = readSelectorIdent(selector, index + 1);
      continue;
    }
    if (ch === '.') {
      result[1]++;
      index = readSelectorIdent(selector, index + 1);
      continue;
    }
    if (ch === '[') {
      result[1]++;
      var bracketDepth = 0;
      var bracketQuote = '';
      while (index < length) {
        var bracketCh = selector.charAt(index);
        if (bracketQuote !== '') {
          if (bracketCh === '\\') index++;
          else if (bracketCh === bracketQuote) bracketQuote = '';
          index++;
          continue;
        }
        if (bracketCh === '"' || bracketCh === "'") {
          bracketQuote = bracketCh;
          index++;
          continue;
        }
        if (bracketCh === '\\') {
          index += 2;
          continue;
        }
        if (bracketCh === '[') bracketDepth++;
        else if (bracketCh === ']') {
          bracketDepth--;
          index++;
          if (bracketDepth === 0) break;
          continue;
        }
        index++;
      }
      continue;
    }
    if (ch === ':') {
      var isDouble = selector.charAt(index + 1) === ':';
      index += isDouble ? 2 : 1;
      var nameEnd = readSelectorIdent(selector, index);
      var pseudoName = selector.slice(index, nameEnd).toLowerCase();
      index = nameEnd;
      if (isDouble) {
        result[2]++;
        if (selector.charAt(index) === '(') index = skipBalanced(selector, index);
        continue;
      }
      if (selector.charAt(index) === '(') {
        var close = skipBalanced(selector, index);
        var inner = selector.slice(index + 1, close - 1);
        index = close;
        if (pseudoName === 'where') continue;
        if (pseudoName === 'is' || pseudoName === 'not' || pseudoName === 'has') {
          addSpecificity(result, specificityOfSelector(inner));
          continue;
        }
        if (pseudoName === 'nth-child' || pseudoName === 'nth-last-child') {
          result[1]++;
          var ofMatch = /\bof\s+([\s\S]+)$/i.exec(inner);
          if (ofMatch !== null) addSpecificity(result, specificityOfSelector(ofMatch[1]!));
          continue;
        }
        result[1]++;
        continue;
      }
      result[1]++;
      continue;
    }
    if (ch === '&') {
      index++;
      continue;
    }
    if (/[A-Za-z_-]/.test(ch) || ch === '\\' || ch.charCodeAt(0) >= 128) {
      var typeEnd = readSelectorIdent(selector, index);
      if (typeEnd === index) {
        index++;
        continue;
      }
      if (selector.charAt(typeEnd) === '|') {
        index = typeEnd + 1;
        if (selector.charAt(index) === '*') {
          index++;
        } else {
          index = readSelectorIdent(selector, index);
          result[2]++;
        }
        continue;
      }
      result[2]++;
      index = typeEnd;
      continue;
    }
    index++;
  }
  return result;
}

function inlineStyleText(element: Element, name: string): string {
  var text = typeof element.getAttribute === 'function' ? element.getAttribute('style') || '' : '';
  var escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  var match = new RegExp('(?:^|;)\\s*' + escapedName + '\\s*:\\s*([^;]+)', 'i').exec(text);
  return match === null ? '' : match[1]!.trim();
}

function specifiedOwnCustomRaw(element: Element, name: string): string | null {
  if (name.slice(0, 2) !== '--') return null;
  var escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  var text = typeof element.getAttribute === 'function' ? element.getAttribute('style') || '' : '';
  var inlineMatch = new RegExp('(?:^|;)\\s*' + escapedName + '\\s*:\\s*([^;]*)', 'i').exec(text);
  if (inlineMatch !== null) return inlineMatch[1]!;
  var found: string | null = null;
  try {
    var sources = styleRuleSources(element);
    for (var sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
      var source = sources[sourceIndex]!;
      for (var index = 0; index < source.rules.length; index++) {
        var rule = source.rules[index] as { selectorText: string; declarations?: StyleItem[] };
        if (rule.declarations === undefined) continue;
        var hasName = false;
        var value = '';
        for (var di = 0; di < rule.declarations.length; di++) {
          if (rule.declarations[di]!.name === name) {
            hasName = true;
            value = String(rule.declarations[di]!.value);
          }
        }
        if (!hasName) {
          var ruleState = RULE_STATE.get(rule as object);
          var ruleBody = ruleState ? String(ruleState.body || ruleState.rawCss || '') : '';
          if (ruleBody !== '') {
            var rawDeclaration = new RegExp(
              '(?:^|[;{])\\s*' + escapedName + '\\s*:\\s*([^;}]*)',
              'i',
            ).exec(ruleBody);
            if (rawDeclaration !== null) {
              hasName = true;
              value = rawDeclaration[1]!.trim();
            }
          }
        }
        if (!hasName) continue;
        var selectors = splitSelectorText(rule.selectorText);
        var matched = false;
        for (var si = 0; si < selectors.length; si++) {
          var selector = selectors[si]!.trim();
          if (selector === '') continue;
          if (matchesStyleSelector(element, selector, source, false)) {
            matched = true;
            break;
          }
        }
        if (matched) found = value;
      }
    }
  } catch (error) {}
  if (found === null) {
    try {
      var document_ = element.ownerDocument || globalThis.document;
      if (document_ && typeof document_.querySelectorAll === 'function') {
        var emptyPattern = new RegExp(
          '(?:^|[;{])\\s*' + escapedName + '\\s*:\\s*(?:!important\\s*)?(?:;|})',
          'i',
        );
        var styleElements = document_.querySelectorAll('style');
        for (var styleIndex = 0; styleIndex < styleElements.length; styleIndex++) {
          var styleText = String(styleElements[styleIndex]!.textContent || '');
          if (emptyPattern.test(styleText)) return '';
        }
      }
    } catch (error) {}
  }
  return found;
}

function containerLengthPx(text: string): number {
  var trimmed = text.trim();
  if (/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)px$/i.test(trimmed)) {
    return Number(trimmed.slice(0, -2));
  }
  if (/^[+-]?0+(?:\.0+)?$/.test(trimmed)) return 0;
  return NaN;
}

function containerFeatureMatches(condition: string, axis: string, value: number): boolean {
  var booleanFeature = new RegExp('^\\(\\s*' + axis + '\\s*\\)$', 'i');
  if (booleanFeature.test(condition)) return value > 0;
  var range = new RegExp(
    '^\\(\\s*' + axis + '\\s*(<=|>=|<|>)\\s*([+-]?[0-9.]+)px\\s*\\)$',
    'i',
  ).exec(condition);
  if (range !== null) {
    var wanted = Number(range[2]);
    if (range[1] === '<') return value < wanted;
    if (range[1] === '<=') return value <= wanted;
    if (range[1] === '>') return value > wanted;
    return value >= wanted;
  }
  var colon = new RegExp(
    '^\\(\\s*(min-|max-)?' + axis + '\\s*:\\s*([+-]?[0-9.]+)px\\s*\\)$',
    'i',
  ).exec(condition);
  if (colon !== null) {
    var bound = Number(colon[2]);
    if (colon[1] === 'min-') return value >= bound;
    if (colon[1] === 'max-') return value <= bound;
    return value === bound;
  }
  return false;
}

export interface StyleRuleSource {
  kind: ShadowScopeKind;
  root: Document | ShadowRoot;
  rules: unknown[];
}

function shadowRootForHost(element: Element): ShadowRoot | null {
  if (typeof zipHost.__zipShadowRootOf === 'function') {
    try {
      var root = zipHost.__zipShadowRootOf(element);
      if (root !== null && root !== undefined) return root as ShadowRoot;
    } catch (error) {}
  }
  var open = (element as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot;
  return open === null || open === undefined ? null : open;
}

// Lists the stylesheet scopes that can match `element`: its own tree, the
// shadow tree of the element as host, the shadow tree of its parent element
// for `::slotted()`, and every outer tree for `::part()`.
export function styleRuleSources(element: Element): StyleRuleSource[] {
  var sources: StyleRuleSource[] = [];
  function add(root: Document | ShadowRoot | null | undefined, kind: ShadowScopeKind): void {
    if (root === null || root === undefined) return;
    sources.push({ kind: kind, root: root, rules: documentStylesheetsOfRoot(root).matchable });
  }
  var ownRoot = styleRootFor(element);
  add(ownRoot, 'own');
  add(shadowRootForHost(element), 'host');
  var parentNode = element.parentNode;
  if (parentNode !== null && parentNode !== undefined && parentNode.nodeType === 1) {
    add(shadowRootForHost(parentNode as Element), 'slotted');
  }
  var current: Document | ShadowRoot = ownRoot;
  var guard = 0;
  while (
    guard < 64 &&
    current.nodeType === 11 &&
    (current as ShadowRoot).host !== null &&
    (current as ShadowRoot).host !== undefined
  ) {
    var outer = styleRootFor((current as ShadowRoot).host);
    add(outer, 'outer');
    current = outer;
    guard++;
  }
  return sources;
}

// Matches one complex selector against `element` for a rule of `source`.
export function matchesStyleSelector(
  element: Element,
  selector: string,
  source: StyleRuleSource,
  animated: boolean,
): boolean {
  if (hasShadowPseudo(selector)) {
    return shadowSelectorMatches(element, selector, source.kind, source.root) === true;
  }
  if (source.kind !== 'own') return false;
  if (selector === ':root') {
    var ownerDoc = element.ownerDocument || globalThis.document;
    return !!(ownerDoc && ownerDoc.documentElement === element);
  }
  if (/^\[[A-Za-z_:][A-Za-z0-9_:.-]*\]$/.test(selector)) {
    var attrSelectorName = selector.slice(1, -1);
    if (element.namespaceURI === SVG_NS) return element.hasAttribute(attrSelectorName);
    return (
      element.hasAttribute(attrSelectorName) || element.hasAttribute(attrSelectorName.toLowerCase())
    );
  }
  if (/^[A-Za-z][A-Za-z0-9-]*$/.test(selector)) {
    if (element.namespaceURI === SVG_NS) {
      return String(element.localName || '') === selector;
    }
    return String(element.localName || '').toLowerCase() === selector.toLowerCase();
  }
  if (/^\.[A-Za-z_][A-Za-z0-9_-]*$/.test(selector)) {
    var classText = element.getAttribute('class');
    if (animated) {
      try {
        var animatedClass = zipHost.__zipSvgAnimatedValue(element, 'class');
        if (animatedClass !== null && animatedClass !== undefined)
          classText = String(animatedClass);
      } catch (error) {}
    }
    if (classText === null || classText === undefined) return false;
    var classTokens = String(classText).trim().split(/\s+/);
    return classTokens.indexOf(selector.slice(1)) !== -1;
  }
  try {
    return typeof element.matches === 'function' && element.matches(selector) === true;
  } catch (matchError) {
    return false;
  }
}

function specifiedOwnRuleValue(element: Element, name: string): string {
  var inlineText = inlineStyleText(element, name);
  if (inlineText !== '') return inlineText;
  var found = '';
  try {
    var sources = styleRuleSources(element);
    for (var sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
      var source = sources[sourceIndex]!;
      for (var index = 0; index < source.rules.length; index++) {
        var rule = source.rules[index] as { selectorText: string; declarations?: StyleItem[] };
        if (rule.declarations === undefined) continue;
        var hasName = false;
        var value = '';
        for (var di = 0; di < rule.declarations.length; di++) {
          if (rule.declarations[di]!.name === name) {
            hasName = true;
            value = String(rule.declarations[di]!.value);
          }
        }
        if (!hasName) continue;
        var selectors = splitSelectorText(rule.selectorText);
        var matched = false;
        for (var si = 0; si < selectors.length; si++) {
          var selector = selectors[si]!.trim();
          if (selector === '') continue;
          if (matchesStyleSelector(element, selector, source, false)) {
            matched = true;
            break;
          }
        }
        if (matched) found = value;
      }
    }
  } catch (error) {}
  return found;
}

function specifiedRuleValue(element: Element, name: string): string {
  var found = specifiedOwnRuleValue(element, name);
  if (found === '' && name.slice(0, 2) === '--') {
    var parentNode: Node | null =
      element.assignedSlot !== null && element.assignedSlot !== undefined
        ? element.assignedSlot
        : element.parentNode;
    if (parentNode !== null && parentNode !== undefined && parentNode.nodeType === 11) {
      var host = (parentNode as ShadowRoot).host;
      if (host !== null && host !== undefined) parentNode = host;
    }
    if (parentNode !== null && parentNode !== undefined && parentNode.nodeType === 1) {
      return specifiedRuleValue(parentNode as Element, name);
    }
  }
  return found;
}

function containerNamesOf(element: Element): string[] {
  var text = specifiedRuleValue(element, 'container-name').trim();
  if (text === '' || /^none$/i.test(text)) return [];
  return text.split(/\s+/);
}

function containerTypeOf(element: Element): string {
  var text = specifiedRuleValue(element, 'container-type').trim().toLowerCase();
  if (text === '' || text === 'normal') return 'normal';
  if (text === 'initial' || text === 'unset' || text === 'revert' || text === 'revert-layer') {
    return 'normal';
  }
  return text;
}

function unitPx(raw: string): number | null {
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))px$/i.exec(raw.trim());
  return match === null ? null : Number(match[1]);
}

function specifiedShorthandEdge(element: Element, shorthand: string, side: number): number {
  var raw = specifiedRuleValue(element, shorthand).trim();
  if (raw === '') return 0;
  if (shorthand === 'border') {
    var first = raw.split(/\s+/)[0] || '';
    return unitPx(first) || 0;
  }
  var parts = raw.split(/\s+/);
  var index = [0, 1, 2, 3, 1, 2, 3, 0][side]!;
  return unitPx(parts[index] || parts[0] || '') || 0;
}

function specifiedPaddingEdge(element: Element, side: number): number {
  var longhands = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'];
  var longhand = unitPx(specifiedRuleValue(element, longhands[side]!));
  if (longhand !== null) return longhand;
  return specifiedShorthandEdge(element, 'padding', side);
}

function specifiedBorderEdge(element: Element, side: number): number {
  var longhands = [
    'border-top-width',
    'border-right-width',
    'border-bottom-width',
    'border-left-width',
  ];
  var longhand = unitPx(specifiedRuleValue(element, longhands[side]!));
  if (longhand !== null) return longhand;
  return specifiedShorthandEdge(element, 'border', side);
}

export function specifiedBoxSizeForElement(
  element: Element | null | undefined,
  axis: 'width' | 'height',
): number {
  if (element === null || element === undefined) return 0;
  return specifiedBoxSize(element, axis);
}

function specifiedBoxSize(element: Element, axis: 'width' | 'height', depth = 0): number {
  if (depth > 20) return 0;
  var raw = specifiedRuleValue(element, axis).trim();
  var px = unitPx(raw);
  var size = 0;
  if (px !== null) size = px;
  else {
    var percent = /^([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))%$/.exec(raw);
    if (percent !== null) {
      var parent = element.parentElement;
      if (parent !== null && parent !== undefined) {
        size = (specifiedBoxSize(parent, axis, depth + 1) * Number(percent[1])) / 100;
      }
    } else if (/cq(?:w|h|i|b|min|max)(?![a-z-])/i.test(raw)) {
      var view = element.ownerDocument?.defaultView ?? globalThis;
      var boxCtx = {
        fontSize: 16,
        rootFontSize: 16,
        lineHeight: 19.2,
        rootLineHeight: 19.2,
        viewport: {
          width: Number((view as any).innerWidth) || globalThis.innerWidth || 1024,
          height: Number((view as any).innerHeight) || globalThis.innerHeight || 768,
        },
      };
      var evaluated = evaluateLengthText(raw, boxCtx, element);
      if (evaluated !== null && isFinite(evaluated)) size = evaluated;
    }
  }
  if (specifiedRuleValue(element, 'box-sizing').trim() === 'border-box') {
    if (axis === 'width') {
      size -= specifiedPaddingEdge(element, 1) + specifiedPaddingEdge(element, 3);
      size -= specifiedBorderEdge(element, 1) + specifiedBorderEdge(element, 3);
    } else {
      size -= specifiedPaddingEdge(element, 0) + specifiedPaddingEdge(element, 2);
      size -= specifiedBorderEdge(element, 0) + specifiedBorderEdge(element, 2);
    }
    if (size < 0) size = 0;
  }
  return size;
}

function specifiedWritingMode(element: Element): string {
  var node: Element | null = element;
  var depth = 0;
  while (node !== null && node !== undefined && depth < 64) {
    var value = specifiedRuleValue(node, 'writing-mode').trim();
    if (value !== '' && !/^(?:initial|inherit|unset|revert|revert-layer)$/i.test(value)) {
      return value;
    }
    node = node.parentElement;
    depth++;
  }
  return 'horizontal-tb';
}

var DEFAULT_INLINE_ELEMENTS: Record<string, boolean> = {
  span: true,
  a: true,
  em: true,
  strong: true,
  small: true,
  b: true,
  i: true,
  u: true,
  s: true,
  code: true,
  label: true,
  abbr: true,
  cite: true,
  dfn: true,
  kbd: true,
  mark: true,
  q: true,
  samp: true,
  sub: true,
  sup: true,
  time: true,
  var: true,
};

function nodeDisplayForContainer(node: Element): string {
  var display = specifiedRuleValue(node, 'display').trim().toLowerCase();
  if (display !== '' && !/^(?:initial|inherit|unset|revert|revert-layer)$/i.test(display)) {
    return display;
  }
  var local = String(node.localName || '').toLowerCase();
  if (node.namespaceURI === SVG_NS && local !== 'foreignobject') return 'inline';
  if (DEFAULT_INLINE_ELEMENTS[local] === true) return 'inline';
  return 'block';
}

var UNIT_INADMISSIBLE_DISPLAYS: Record<string, boolean> = {
  inline: true,
  contents: true,
  none: true,
  table: true,
  'table-cell': true,
  'table-row': true,
  'table-row-group': true,
  'table-header-group': true,
  'table-footer-group': true,
  'table-column': true,
  'table-column-group': true,
  'table-caption': true,
};

export function containerMetricsForUnits(element: Element | null | undefined): {
  width: number;
  height: number;
  inline: number;
  block: number;
} {
  var target = element as Element | null | undefined;
  var ownerDocument = target?.ownerDocument;
  var view = ownerDocument?.defaultView ?? globalThis;
  var viewportWidth = 0;
  var viewportHeight = 0;
  try {
    viewportWidth = Number((view as any).innerWidth) || 0;
    viewportHeight = Number((view as any).innerHeight) || 0;
  } catch (error) {}
  if (!viewportWidth) viewportWidth = globalThis.innerWidth || 1024;
  if (!viewportHeight) viewportHeight = globalThis.innerHeight || 768;
  var widthBase: number | null = null;
  var heightBase: number | null = null;
  var node: Element | null = flatTreeParent(target);
  var depth = 0;
  while (node !== null && node !== undefined && depth < 64) {
    var type = containerTypeOf(node);
    var display = nodeDisplayForContainer(node);
    if (
      (type === 'size' || type === 'inline-size') &&
      UNIT_INADMISSIBLE_DISPLAYS[display] !== true
    ) {
      var vertical = /^vertical|^sideways/i.test(specifiedWritingMode(node));
      var supportsWidth = type === 'size' || (type === 'inline-size' && !vertical);
      var supportsHeight = type === 'size' || (type === 'inline-size' && vertical);
      if (widthBase === null && supportsWidth) {
        widthBase = specifiedBoxSize(node, 'width');
      }
      if (heightBase === null && supportsHeight) {
        heightBase = specifiedBoxSize(node, 'height');
      }
      if (widthBase !== null && heightBase !== null) break;
    }
    node = flatTreeParent(node);
    depth++;
  }
  if (widthBase === null) widthBase = viewportWidth;
  if (heightBase === null) heightBase = viewportHeight;
  var targetWriting = target === null || target === undefined ? '' : specifiedWritingMode(target);
  var targetVertical = /^vertical|^sideways/i.test(targetWriting);
  return {
    width: widthBase,
    height: heightBase,
    inline: targetVertical ? heightBase : widthBase,
    block: targetVertical ? widthBase : heightBase,
  };
}

export function containingBlockWidthForElement(element: Element | null | undefined): number {
  var target = element as Element | null | undefined;
  var ownerDocument = target?.ownerDocument;
  var view = ownerDocument?.defaultView ?? globalThis;
  var viewportWidth = 0;
  try {
    viewportWidth = Number((view as any).innerWidth) || 0;
  } catch (error) {}
  if (!viewportWidth) viewportWidth = globalThis.innerWidth || 1024;
  if (target === null || target === undefined) return viewportWidth;
  var position = specifiedRuleValue(target, 'position').trim().toLowerCase();
  var node: Element | null = flatTreeParent(target);
  if (position === 'absolute' || position === 'fixed') {
    while (node !== null && node !== undefined) {
      var nodePosition = specifiedRuleValue(node, 'position').trim().toLowerCase();
      var transform = specifiedRuleValue(node, 'transform').trim().toLowerCase();
      var willChange = specifiedRuleValue(node, 'will-change').trim().toLowerCase();
      var filter = specifiedRuleValue(node, 'filter').trim().toLowerCase();
      var perspective = specifiedRuleValue(node, 'perspective').trim().toLowerCase();
      var contain = specifiedRuleValue(node, 'contain').trim().toLowerCase();
      var backdrop = specifiedRuleValue(node, 'backdrop-filter').trim().toLowerCase();
      var isContaining =
        (nodePosition !== '' && nodePosition !== 'static') ||
        (transform !== '' && transform !== 'none') ||
        /(?:^|\s)transform(?:\s|$)/.test(willChange) ||
        (filter !== '' && filter !== 'none') ||
        (perspective !== '' && perspective !== 'none') ||
        /(?:paint|layout|content|strict)/.test(contain) ||
        (backdrop !== '' && backdrop !== 'none');
      if (isContaining) break;
      node = flatTreeParent(node);
    }
  }
  if (node === null || node === undefined) return viewportWidth;
  var rawWidth = specifiedRuleValue(node, 'width').trim().toLowerCase();
  if (rawWidth === '' || rawWidth === 'auto' || rawWidth === 'min-content' || rawWidth === 'max-content' || rawWidth === 'fit-content') {
    return viewportWidth;
  }
  var width = specifiedBoxSize(node, 'width');
  if (width > 0) return width;
  if (/^0(?:px)?$/.test(rawWidth)) return 0;
  return viewportWidth;
}

function flatTreeParent(node: Element | null | undefined): Element | null {
  if (node === null || node === undefined) return null;
  var slot = (node as Element & { assignedSlot?: Element | null }).assignedSlot;
  if (slot !== null && slot !== undefined) return slot;
  if (node.parentElement !== null && node.parentElement !== undefined) return node.parentElement;
  var parentNode = node.parentNode;
  if (
    parentNode !== null &&
    parentNode !== undefined &&
    parentNode.nodeType === 11 &&
    (parentNode as ShadowRoot).host !== null &&
    (parentNode as ShadowRoot).host !== undefined
  ) {
    return (parentNode as ShadowRoot).host;
  }
  return null;
}

function containerLengthOf(element: Element, name: string, depth = 0): number {
  if (depth > 20) return 0;
  var raw = specifiedRuleValue(element, name).trim();
  var value = containerLengthPx(raw);
  if (!isNaN(value)) return value;
  if (raw === '' || /^(?:auto|initial|unset|revert|revert-layer)$/i.test(raw)) {
    if (name === 'width') {
      var doc = element.ownerDocument || globalThis.document;
      var view = doc === null || doc === undefined ? globalThis : (doc.defaultView ?? globalThis);
      return Number((view as any).innerWidth) || globalThis.innerWidth || 1024;
    }
    return 0;
  }
  var percent = /^([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))%$/.exec(raw);
  if (percent !== null) {
    var parent = flatTreeParent(element);
    if (parent !== null && parent !== undefined) {
      return (containerLengthOf(parent, name, depth + 1) * Number(percent[1])) / 100;
    }
  }
  return 0;
}

function containerQueryAxes(query: string, vertical: boolean): { width: boolean; height: boolean } {
  var needsWidth = /(?:^|[^A-Za-z0-9_-])(?:min-|max-)?width(?![A-Za-z0-9_-])/i.test(query);
  var needsHeight = /(?:^|[^A-Za-z0-9_-])(?:min-|max-)?height(?![A-Za-z0-9_-])/i.test(query);
  if (/(?:^|[^A-Za-z0-9_-])inline-size(?![A-Za-z0-9_-])/i.test(query)) {
    if (vertical) needsHeight = true;
    else needsWidth = true;
  }
  if (/(?:^|[^A-Za-z0-9_-])block-size(?![A-Za-z0-9_-])/i.test(query)) {
    if (vertical) needsWidth = true;
    else needsHeight = true;
  }
  if (/(?:^|[^A-Za-z0-9_-])(?:aspect-ratio|orientation)(?![A-Za-z0-9_-])/i.test(query)) {
    needsWidth = true;
    needsHeight = true;
  }
  return { width: needsWidth, height: needsHeight };
}

function resolveStyleAttr(node: Element, raw: string): string | null {
  var attrMatch = /^attr\(\s*([\s\S]*?)\s*\)$/i.exec(raw.trim());
  if (attrMatch === null) return null;
  var attrBody = attrMatch[1]!.trim();
  var attrName = attrBody;
  var typed = false;
  if (attrBody.charAt(0) === '{') {
    var braceClose = attrBody.indexOf('}');
    if (braceClose === -1) return null;
    var inner = attrBody.slice(1, braceClose).trim();
    var nameMatch = /^[^\s)]+/.exec(inner);
    if (nameMatch === null) return null;
    attrName = nameMatch[0]!;
    typed = /\btype\s*\(/i.test(inner);
  } else {
    var headMatch = /^[^\s,)]+/.exec(attrBody);
    if (headMatch === null) return null;
    attrName = headMatch[0]!;
    typed = /\btype\s*\(/i.test(attrBody);
  }
  var attrValue = typeof node.getAttribute === 'function' ? node.getAttribute(attrName) : null;
  if (attrValue === null || attrValue === undefined) return null;
  var text = String(attrValue).trim();
  if (typed && /type\s*\(\s*<[^>]*(?:custom-ident|ident)[^>]*>/i.test(attrBody)) {
    return text;
  }
  return '"' + text + '"';
}

function resolveStyleVars(node: Element, value: string, depth = 0): string | null {
  if (depth > 10) return null;
  var match = /var\(\s*(--[A-Za-z0-9_-]+)(?:\s*,\s*([\s\S]*))?\)/i.exec(value);
  if (match === null) return value;
  var actual = specifiedRuleValue(node, match[1]!).trim();
  if (actual === '') {
    if (match[2] === undefined) return null;
    actual = resolveStyleVars(node, match[2].trim(), depth + 1) || '';
    if (actual === '') return null;
  } else if (/^attr\(/i.test(actual)) {
    var resolvedAttr = resolveStyleAttr(node, actual);
    if (resolvedAttr === null) return null;
    actual = resolvedAttr;
  } else if (/var\(/i.test(actual)) {
    var resolvedVar = resolveStyleVars(node, actual, depth + 1);
    if (resolvedVar === null) return null;
    actual = resolvedVar;
  }
  var replaced = value.slice(0, match.index) + actual + value.slice(match.index + match[0].length);
  return resolveStyleVars(node, replaced, depth + 1);
}

function stripStyleOuterParens(text: string): string {
  var result = text.trim();
  while (result.charAt(0) === '(') {
    var depth = 0;
    var close = -1;
    for (var index = 0; index < result.length; index++) {
      var ch = result.charAt(index);
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          close = index;
          break;
        }
      }
    }
    if (close !== result.length - 1) break;
    result = result.slice(1, close).trim();
  }
  return result;
}

function splitStyleTopLevel(text: string, word: string): string[] {
  var pieces: string[] = [];
  var depth = 0;
  var quote = '';
  var start = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth !== 0 || index + word.length > text.length) continue;
    if (text.slice(index, index + word.length).toLowerCase() !== word) continue;
    var before = index === 0 ? '' : text.charAt(index - 1);
    var after = index + word.length >= text.length ? '' : text.charAt(index + word.length);
    if (/\s/.test(before) && /\s/.test(after)) {
      pieces.push(text.slice(start, index).trim());
      start = index + word.length;
      index += word.length - 1;
    }
  }
  if (pieces.length === 0) return [];
  pieces.push(text.slice(start).trim());
  return pieces;
}

function combineStyleAnd(values: Array<boolean | 'unknown'>): boolean | 'unknown' {
  var unknown = false;
  for (var index = 0; index < values.length; index++) {
    if (values[index] === false) return false;
    if (values[index] === 'unknown') unknown = true;
  }
  return unknown ? 'unknown' : true;
}

function combineStyleOr(values: Array<boolean | 'unknown'>): boolean | 'unknown' {
  var hasTrue = false;
  for (var index = 0; index < values.length; index++) {
    if (values[index] === 'unknown') return 'unknown';
    if (values[index] === true) hasTrue = true;
  }
  return hasTrue;
}

function evaluateStyleExpression(
  node: Element,
  text: string,
  unknownStyle: boolean,
  depth = 0,
): boolean | 'unknown' {
  if (depth > 24) return 'unknown';
  var trimmed = text.trim();
  if (trimmed === '') return 'unknown';
  var inner = stripStyleOuterParens(trimmed);
  var notMatch = /^not(?![A-Za-z0-9_-])\s+/i.exec(inner);
  if (notMatch !== null) {
    var negated = evaluateStyleExpression(
      node,
      inner.slice(notMatch[0].length),
      unknownStyle,
      depth + 1,
    );
    if (negated === 'unknown') return 'unknown';
    return !negated;
  }
  var orPieces = splitStyleTopLevel(inner, 'or');
  if (orPieces.length > 0) {
    return combineStyleOr(
      orPieces.map(function (piece) {
        return evaluateStyleExpression(node, piece, unknownStyle, depth + 1);
      }),
    );
  }
  var andPieces = splitStyleTopLevel(inner, 'and');
  if (andPieces.length > 0) {
    return combineStyleAnd(
      andPieces.map(function (piece) {
        return evaluateStyleExpression(node, piece, unknownStyle, depth + 1);
      }),
    );
  }
  return evaluateStyleLeaf(node, inner, unknownStyle);
}

function queryLineHeightFor(element: Element, fontSize: number, rootFontSize: number): number {
  var raw = specifiedRuleValue(element, 'line-height').trim().toLowerCase();
  if (raw === '' || raw === 'normal' || raw === 'initial' || raw === 'inherit' || raw === 'unset') {
    return fontSize * 1.2;
  }
  var numeric = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/.exec(raw);
  if (numeric !== null) return Number(numeric[1]) * fontSize;
  var percent = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))%$/.exec(raw);
  if (percent !== null) return (Number(percent[1]) * fontSize) / 100;
  var length = evaluateLengthText(raw, { fontSize: fontSize, rootFontSize: rootFontSize }, element);
  return length === null ? fontSize * 1.2 : length;
}

function styleQueryContextFor(node: Element): {
  fontSize: number;
  rootFontSize: number;
  lineHeight: number;
  rootLineHeight: number;
  viewport: { width: number; height: number };
} {
  var fonts = queryFontSizes(node);
  var doc = node.ownerDocument || globalThis.document;
  var root = doc === null || doc === undefined ? null : doc.documentElement;
  var rootLineHeight =
    root === null || root === undefined
      ? fonts.rootFontSize * 1.2
      : queryLineHeightFor(root, fonts.rootFontSize, fonts.rootFontSize);
  return {
    fontSize: fonts.fontSize,
    rootFontSize: fonts.rootFontSize,
    lineHeight: queryLineHeightFor(node, fonts.fontSize, fonts.rootFontSize),
    rootLineHeight: rootLineHeight,
    viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
  };
}

function styleQueryExpressionContext(
  node: Element,
  registration: PropertyRegistration,
  raw: string,
): string | null {
  var ctx = styleQueryContextFor(node);
  ctx.writingMode = specifiedRuleValue(node, 'writing-mode').trim() || 'horizontal-tb';
  return computeRegisteredValue(registration, raw, ctx, {
    element: node,
    colorScheme: colorSchemeOf(node),
  });
}

function registeredQueryValue(
  node: Element,
  name: string,
  registration: PropertyRegistration,
  depth: number,
): string | null {
  if (depth > 32) return null;
  var raw = specifiedOwnRuleValue(node, name).trim();
  if (raw !== '') {
    var keyword = raw.toLowerCase();
    if (keyword === 'initial' || keyword === 'revert' || keyword === 'revert-layer') {
      return registration.initialComputed;
    }
    if (keyword === 'inherit') {
      var inheritParent = flatTreeParent(node);
      if (inheritParent !== null) {
        var inheritedValue = registeredQueryValue(inheritParent, name, registration, depth + 1);
        if (inheritedValue !== null) return inheritedValue;
      }
      return registration.initialComputed;
    }
    if (keyword === 'unset') {
      if (registration.inherits) {
        var unsetParent = flatTreeParent(node);
        if (unsetParent !== null) {
          var unsetValue = registeredQueryValue(unsetParent, name, registration, depth + 1);
          if (unsetValue !== null) return unsetValue;
        }
      }
      return registration.initialComputed;
    }
    var resolved = raw;
    if (/^attr\(/i.test(resolved)) {
      var attrValue = resolveStyleAttr(node, resolved);
      if (attrValue === null) resolved = '';
      else resolved = attrValue;
    }
    if (resolved !== '' && /var\(/i.test(resolved)) {
      var varValue = resolveStyleVars(node, resolved);
      if (varValue === null) resolved = '';
      else resolved = varValue;
    }
    if (resolved !== '' && resolved.trim() !== '') {
      var computed = styleQueryExpressionContext(node, registration, resolved);
      if (computed !== null) return computed;
    }
    if (registration.universal) return null;
    if (registration.inherits) {
      var invalidParent = flatTreeParent(node);
      if (invalidParent !== null) {
        var invalidValue = registeredQueryValue(invalidParent, name, registration, depth + 1);
        if (invalidValue !== null) return invalidValue;
      }
    }
    return registration.initialComputed;
  }
  if (registration.inherits) {
    var parentNode = flatTreeParent(node);
    if (parentNode !== null) {
      var parentValue = registeredQueryValue(parentNode, name, registration, depth + 1);
      if (parentValue !== null) return parentValue;
    }
  }
  if (registration.universal && registration.initialComputed === null) return null;
  return registration.initialComputed;
}

var INVALID_CUSTOM_QUERY_VALUE = '\u0000zip-invalid-custom-query-value';

function resolveStyleQueryVars(node: Element, value: string, depth: number): string {
  if (depth > 10) return INVALID_CUSTOM_QUERY_VALUE;
  var lower = value.toLowerCase();
  var at = lower.indexOf('var(');
  if (at === -1) return value;
  var level = 1;
  var end = -1;
  for (var index = at + 4; index < value.length; index++) {
    var ch = value.charAt(index);
    if (ch === '(') level++;
    else if (ch === ')') {
      level--;
      if (level === 0) {
        end = index;
        break;
      }
    }
  }
  if (end === -1) return INVALID_CUSTOM_QUERY_VALUE;
  var inside = value.slice(at + 4, end);
  var comma = -1;
  var insideLevel = 0;
  for (var ci = 0; ci < inside.length; ci++) {
    var cch = inside.charAt(ci);
    if (cch === '(') insideLevel++;
    else if (cch === ')') insideLevel--;
    else if (cch === ',' && insideLevel === 0) {
      comma = ci;
      break;
    }
  }
  var name = (comma === -1 ? inside : inside.slice(0, comma)).trim();
  var fallback = comma === -1 ? null : inside.slice(comma + 1).trim();
  var replacement = INVALID_CUSTOM_QUERY_VALUE;
  if (name.slice(0, 2) === '--') {
    var registration = registeredPropertiesFor(node).get(name);
    var customValue =
      registration !== undefined
        ? registeredQueryValue(node, name, registration, 0)
        : styleQueryCustomValue(node, name, 0);
    if (customValue !== null && customValue !== INVALID_CUSTOM_QUERY_VALUE) {
      replacement = customValue;
    }
  }
  if (replacement === INVALID_CUSTOM_QUERY_VALUE) {
    if (fallback === null) return INVALID_CUSTOM_QUERY_VALUE;
    replacement = resolveStyleQueryVars(node, fallback, depth + 1);
    if (replacement === INVALID_CUSTOM_QUERY_VALUE) return INVALID_CUSTOM_QUERY_VALUE;
  } else if (/var\(/i.test(replacement)) {
    replacement = resolveStyleQueryVars(node, replacement, depth + 1);
    if (replacement === INVALID_CUSTOM_QUERY_VALUE) return INVALID_CUSTOM_QUERY_VALUE;
  }
  var next = value.slice(0, at) + replacement + value.slice(end + 1);
  return resolveStyleQueryVars(node, next, depth + 1);
}

function styleQueryCustomValue(node: Element, name: string, depth: number): string {
  if (depth > 32 || name.slice(0, 2) !== '--') return INVALID_CUSTOM_QUERY_VALUE;
  var own = specifiedOwnCustomRaw(node, name);
  if (own !== null) {
    var raw = own.trim();
    var lower = raw.toLowerCase();
    if (lower === 'initial') return INVALID_CUSTOM_QUERY_VALUE;
    if (
      lower === 'inherit' ||
      lower === 'unset' ||
      lower === 'revert' ||
      lower === 'revert-layer' ||
      lower === 'revert-rule'
    ) {
      var inheritParent = flatTreeParent(node);
      if (inheritParent === null) return INVALID_CUSTOM_QUERY_VALUE;
      return styleQueryCustomValue(inheritParent, name, depth + 1);
    }
    var resolved = raw;
    if (/^attr\(/i.test(resolved)) {
      var attrValue = resolveStyleAttr(node, resolved);
      if (attrValue === null) return INVALID_CUSTOM_QUERY_VALUE;
      resolved = attrValue;
    }
    if (/var\(/i.test(resolved)) {
      resolved = resolveStyleQueryVars(node, resolved, 0);
      if (resolved === INVALID_CUSTOM_QUERY_VALUE) return INVALID_CUSTOM_QUERY_VALUE;
    }
    return resolved;
  }
  var parent = flatTreeParent(node);
  if (parent === null) return INVALID_CUSTOM_QUERY_VALUE;
  return styleQueryCustomValue(parent, name, depth + 1);
}

export function customPropertyValue(node: Element, name: string): string | null {
  var value = styleQueryCustomValue(node, name, 0);
  return value === INVALID_CUSTOM_QUERY_VALUE ? null : value;
}

function parentStyleQueryCustomValue(node: Element, name: string): string {
  var parent = flatTreeParent(node);
  if (parent === null) return INVALID_CUSTOM_QUERY_VALUE;
  var registration = registeredPropertiesFor(parent).get(name);
  if (registration !== undefined) {
    var registered = registeredQueryValue(parent, name, registration, 1);
    return registered === null ? INVALID_CUSTOM_QUERY_VALUE : registered;
  }
  return styleQueryCustomValue(parent, name, 1);
}

interface StyleQueryNumber {
  kind: 'number' | 'length' | 'percentage' | 'angle' | 'time' | 'resolution';
  value: number;
}

function splitStyleRange(text: string): { operands: string[]; operators: string[] } | null {
  var operands: string[] = [];
  var operators: string[] = [];
  var start = 0;
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '\\') {
      index++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth !== 0) continue;
    if (ch === '<' || ch === '>' || ch === '=') {
      var op = ch;
      if ((ch === '<' || ch === '>') && text.charAt(index + 1) === '=') {
        op += '=';
        index++;
      } else if (ch === '=' && text.charAt(index + 1) === '=') {
        op = '==';
        index++;
      }
      operands.push(text.slice(start, index + 1 - op.length));
      operators.push(op);
      start = index + 1;
    }
  }
  if (operators.length === 0) return null;
  operands.push(text.slice(start));
  for (var oi = 0; oi < operands.length; oi++) {
    if (operands[oi]!.trim() === '') return null;
  }
  if (operators.indexOf('==') !== -1) return null;
  return { operands: operands, operators: operators };
}

function resolveStyleRangeAttr(node: Element, raw: string): string | null {
  var match = /^attr\(\s*([\s\S]*?)\s*\)$/i.exec(raw.trim());
  if (match === null) return null;
  var text = match[1]!.trim();
  if (text === '') return null;
  var comma = -1;
  var level = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') level++;
    else if (ch === ')') level--;
    else if (ch === ',' && level === 0) {
      comma = index;
      break;
    }
  }
  var head = (comma === -1 ? text : text.slice(0, comma)).trim();
  var fallback = comma === -1 ? null : text.slice(comma + 1).trim();
  var nameMatch = /^[^\s)]+/.exec(head);
  if (nameMatch === null) return null;
  var attrName = nameMatch[0]!;
  var typeMatch = /\btype\s*\(\s*<([^>]+)>\s*\)/i.exec(head);
  var attrType = typeMatch === null ? '' : typeMatch[1]!.trim().toLowerCase();
  var attrValue = typeof node.getAttribute === 'function' ? node.getAttribute(attrName) : null;
  if (attrValue !== null && attrValue !== undefined) {
    if (attrType === '' || attrType === 'string') return null;
    return String(attrValue).trim();
  }
  if (fallback === null || fallback === '') return null;
  if (/^["']/.test(fallback)) return null;
  return fallback;
}

function resolveStyleRangeVars(node: Element, value: string, depth: number): string | null {
  if (depth > 10) return null;
  var lower = value.toLowerCase();
  var at = lower.indexOf('var(');
  if (at === -1) return value;
  var level = 1;
  var end = -1;
  for (var index = at + 4; index < value.length; index++) {
    var ch = value.charAt(index);
    if (ch === '(') level++;
    else if (ch === ')') {
      level--;
      if (level === 0) {
        end = index;
        break;
      }
    }
  }
  if (end === -1) return null;
  var inside = value.slice(at + 4, end);
  var comma = -1;
  var insideLevel = 0;
  for (var ci = 0; ci < inside.length; ci++) {
    var cch = inside.charAt(ci);
    if (cch === '(') insideLevel++;
    else if (cch === ')') insideLevel--;
    else if (cch === ',' && insideLevel === 0) {
      comma = ci;
      break;
    }
  }
  var name = (comma === -1 ? inside : inside.slice(0, comma)).trim();
  var fallback = comma === -1 ? null : inside.slice(comma + 1).trim();
  var replacement: string | null = null;
  if (name.slice(0, 2) === '--') {
    var registration = registeredPropertiesFor(node).get(name);
    var customValue =
      registration !== undefined
        ? registeredQueryValue(node, name, registration, 0)
        : styleQueryCustomValue(node, name, 0);
    if (customValue !== null && customValue !== INVALID_CUSTOM_QUERY_VALUE) {
      replacement = customValue;
    }
  }
  if (replacement === null) {
    if (fallback === null) return null;
    replacement = fallback;
  }
  replacement = resolveStyleRangeVars(node, replacement, depth + 1);
  if (replacement === null) return null;
  var next = value.slice(0, at) + replacement + value.slice(end + 1);
  return resolveStyleRangeVars(node, next, depth + 1);
}

function resolveStyleRangeOperand(
  node: Element,
  raw: string,
  ctx: {
    fontSize: number;
    rootFontSize: number;
    lineHeight: number;
    rootLineHeight: number;
    viewport: { width: number; height: number };
  },
  depth: number,
): StyleQueryNumber | null {
  if (depth > 8) return null;
  var text = raw.trim();
  if (text === '') return null;
  if (text.slice(0, 2) === '--') {
    var registration = registeredPropertiesFor(node).get(text);
    var customValue =
      registration !== undefined
        ? registeredQueryValue(node, text, registration, 0)
        : styleQueryCustomValue(node, text, 0);
    if (customValue === null || customValue === INVALID_CUSTOM_QUERY_VALUE) return null;
    return resolveStyleRangeOperand(node, customValue, ctx, depth + 1);
  }
  if (/^attr\(/i.test(text)) {
    var attrValue = resolveStyleRangeAttr(node, text);
    if (attrValue === null) return null;
    return resolveStyleRangeOperand(node, attrValue, ctx, depth + 1);
  }
  if (/var\(/i.test(text)) {
    var resolvedVars = resolveStyleRangeVars(node, text, 0);
    if (resolvedVars === null) return null;
    return resolveStyleRangeOperand(node, resolvedVars, ctx, depth + 1);
  }
  if (/^env\(/i.test(text)) {
    var envValue = resolveEnvFunctions(text, globalThis);
    if (envValue === null) return null;
    return resolveStyleRangeOperand(node, envValue, ctx, depth + 1);
  }
  var lower = text.toLowerCase();
  if (lower.indexOf('calc(') !== -1 || /^(?:min|max|clamp|round|mod|rem|abs|sign)\(/i.test(lower)) {
    var lengthValue = evaluateLengthText(text, ctx, node);
    if (lengthValue !== null && isFinite(lengthValue)) {
      return { kind: 'length', value: lengthValue };
    }
    var mathValue = evaluateMathNumberText(text, ctx, node, true);
    if (mathValue !== null && isFinite(mathValue)) {
      if (/%/.test(text)) return { kind: 'percentage', value: mathValue * 100 };
      return { kind: 'number', value: mathValue };
    }
    var angleValue = evaluateAngleDegrees(text, ctx, node);
    if (angleValue !== null && isFinite(angleValue)) return { kind: 'angle', value: angleValue };
    var timeValue = evaluateTimeSeconds(text, ctx, node);
    if (timeValue !== null && isFinite(timeValue)) return { kind: 'time', value: timeValue };
    var resolutionValue = evaluateResolutionDpi(text, ctx, node);
    if (resolutionValue !== null && isFinite(resolutionValue)) {
      return { kind: 'resolution', value: resolutionValue };
    }
    return null;
  }
  var numberMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/.exec(lower);
  if (numberMatch !== null) return { kind: 'number', value: Number(numberMatch[1]) };
  var percentMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))%$/.exec(lower);
  if (percentMatch !== null) return { kind: 'percentage', value: Number(percentMatch[1]) };
  if (
    /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:px|cm|mm|q|in|pt|pc|em|rem|ex|ch|cap|ic|lh|rlh|vw|vh|vmin|vmax|vi|vb|svi|svb|lvi|lvb|dvi|dvb|cqw|cqh|cqi|cqb|cqmin|cqmax)$/i.test(
      lower,
    )
  ) {
    var parsedLength = evaluateLengthText(text, ctx, node);
    if (parsedLength === null || !isFinite(parsedLength)) return null;
    return { kind: 'length', value: parsedLength };
  }
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:deg|rad|grad|turn)$/i.test(lower)) {
    var parsedAngle = evaluateAngleDegrees(text, ctx, node);
    if (parsedAngle === null || !isFinite(parsedAngle)) return null;
    return { kind: 'angle', value: parsedAngle };
  }
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:s|ms)$/i.test(lower)) {
    var parsedTime = evaluateTimeSeconds(text, ctx, node);
    if (parsedTime === null || !isFinite(parsedTime)) return null;
    return { kind: 'time', value: parsedTime };
  }
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:dpi|dpcm|dppx)$/i.test(lower)) {
    var parsedResolution = evaluateResolutionDpi(text, ctx, node);
    if (parsedResolution === null || !isFinite(parsedResolution)) return null;
    return { kind: 'resolution', value: parsedResolution };
  }
  return null;
}

function compareStyleRangeValues(
  left: StyleQueryNumber,
  op: string,
  right: StyleQueryNumber,
): boolean {
  var leftValue = left.value;
  var rightValue = right.value;
  if (left.kind !== right.kind) {
    if (left.kind === 'number' && left.value === 0 && right.kind === 'length') {
      leftValue = 0;
    } else if (right.kind === 'number' && right.value === 0 && left.kind === 'length') {
      rightValue = 0;
    } else {
      return false;
    }
  }
  if (op === '<') return leftValue < rightValue;
  if (op === '<=') return leftValue <= rightValue;
  if (op === '>') return leftValue > rightValue;
  if (op === '>=') return leftValue >= rightValue;
  if (op === '=') return leftValue === rightValue;
  return false;
}

function evaluateStyleRange(node: Element, text: string): boolean {
  var split = splitStyleRange(text);
  if (split === null) return false;
  if (split.operators.length > 1) {
    var hasEquals = split.operators.indexOf('=') !== -1;
    if (hasEquals) return false;
    var direction = 0;
    for (var oi = 0; oi < split.operators.length; oi++) {
      var op = split.operators[oi]!;
      if (op.charAt(0) === '<') {
        if (direction < 0) return false;
        direction = 1;
      } else if (op.charAt(0) === '>') {
        if (direction > 0) return false;
        direction = -1;
      }
    }
  }
  var ctx = styleQueryContextFor(node);
  var values: StyleQueryNumber[] = [];
  for (var index = 0; index < split.operands.length; index++) {
    var value = resolveStyleRangeOperand(node, split.operands[index]!, ctx, 0);
    if (value === null) return false;
    values.push(value);
  }
  for (var compareIndex = 0; compareIndex < split.operators.length; compareIndex++) {
    if (
      !compareStyleRangeValues(
        values[compareIndex]!,
        split.operators[compareIndex]!,
        values[compareIndex + 1]!,
      )
    ) {
      return false;
    }
  }
  return true;
}

function evaluateStyleLeaf(
  node: Element,
  inner: string,
  unknownStyle: boolean,
): boolean | 'unknown' {
  if (unknownStyle) return 'unknown';
  var trimmed = stripStyleOuterParens(inner);
  if (trimmed === '') return 'unknown';
  var colon = trimmed.indexOf(':');
  if (colon !== -1) {
    var name = trimmed.slice(0, colon).trim();
    var expected = trimmed.slice(colon + 1).trim();
    if (name.slice(0, 2) === '--') {
      var registration = registeredPropertiesFor(node).get(name);
      if (registration !== undefined) {
        var registeredActual = registeredQueryValue(node, name, registration, 0);
        if (expected === '') return registeredActual !== null && registeredActual !== '';
        var expectedRegisteredText = expected;
        if (/!important$/i.test(expectedRegisteredText)) {
          expectedRegisteredText = expectedRegisteredText.replace(/\s*!important\s*$/i, '').trim();
        }
        if (/^attr\(/i.test(expectedRegisteredText)) {
          var expectedRegisteredAttr = resolveStyleAttr(node, expectedRegisteredText);
          if (expectedRegisteredAttr === null) return false;
          expectedRegisteredText = expectedRegisteredAttr;
        } else if (/var\(/i.test(expectedRegisteredText)) {
          var expectedRegisteredVar = resolveStyleVars(node, expectedRegisteredText);
          if (expectedRegisteredVar === null) return false;
          expectedRegisteredText = expectedRegisteredVar;
        }
        var expectedRegistered: string | null;
        var expectedLower = expectedRegisteredText.trim().toLowerCase();
        if (
          expectedLower === 'initial' ||
          expectedLower === 'revert' ||
          expectedLower === 'revert-layer'
        ) {
          expectedRegistered = registration.initialComputed;
        } else if (expectedLower === 'inherit' || expectedLower === 'unset') {
          var expectedParent = inheritedRegisteredExpected(node, name, registration);
          expectedRegistered = expectedParent;
        } else {
          expectedRegistered = styleQueryExpressionContext(
            node,
            registration,
            expectedRegisteredText,
          );
        }
        if (registeredActual === null || expectedRegistered === null) return false;
        return registeredActual === expectedRegistered;
      }
    }
    if (name.slice(0, 2) === '--') {
      var customActual = styleQueryCustomValue(node, name, 0);
      var customExpectedRaw = expected;
      if (/!important$/i.test(customExpectedRaw)) {
        customExpectedRaw = customExpectedRaw.replace(/\s*!important\s*$/i, '').trim();
      }
      if (customExpectedRaw === '') {
        return customActual === '';
      }
      if (/^attr\(/i.test(customExpectedRaw)) {
        var customExpectedAttr = resolveStyleAttr(node, customExpectedRaw);
        if (customExpectedAttr === null) return false;
        customExpectedRaw = customExpectedAttr;
      } else if (/var\(/i.test(customExpectedRaw)) {
        customExpectedRaw = resolveStyleQueryVars(node, customExpectedRaw, 0);
      }
      if (customExpectedRaw === INVALID_CUSTOM_QUERY_VALUE) {
        return customActual === INVALID_CUSTOM_QUERY_VALUE;
      }
      var customExpectedLower = customExpectedRaw.trim().toLowerCase();
      if (customExpectedLower === 'initial') {
        return customActual === INVALID_CUSTOM_QUERY_VALUE;
      }
      if (customExpectedLower === 'inherit' || customExpectedLower === 'unset') {
        customExpectedRaw = parentStyleQueryCustomValue(node, name);
        if (customExpectedRaw === INVALID_CUSTOM_QUERY_VALUE) {
          return customActual === INVALID_CUSTOM_QUERY_VALUE;
        }
      }
      return customActual === customExpectedRaw.trim();
    }
    var actual = specifiedRuleValue(node, name).trim();
    if (expected === '') return actual !== '';
    if (/^attr\(/i.test(actual)) {
      var resolvedActualAttr = resolveStyleAttr(node, actual);
      if (resolvedActualAttr === null) return false;
      actual = resolvedActualAttr;
    } else if (/var\(/i.test(actual)) {
      var resolvedActualVar = resolveStyleVars(node, actual);
      if (resolvedActualVar === null) return false;
      actual = resolvedActualVar;
    }
    if (/^attr\(/i.test(expected)) {
      var expectedAttr = resolveStyleAttr(node, expected);
      if (expectedAttr === null) return false;
      expected = expectedAttr;
    } else if (/var\(/i.test(expected)) {
      var expectedVar = resolveStyleVars(node, expected);
      if (expectedVar === null) return false;
      expected = expectedVar;
    }
    if (/!important$/i.test(expected)) {
      expected = expected.replace(/\s*!important\s*$/i, '').trim();
    }
    if (/^(?:unset|initial|inherit)$/i.test(expected) && name.slice(0, 2) === '--') {
      var doc = node.ownerDocument || globalThis.document;
      if (doc !== null && doc !== undefined && doc.documentElement === node) return true;
    }
    return actual === expected;
  }
  if (/[<>=]/.test(trimmed)) return evaluateStyleRange(node, trimmed);
  if (trimmed.slice(0, 2) === '--') {
    var registration = registeredPropertiesFor(node).get(trimmed);
    if (registration !== undefined) {
      var value = registeredQueryValue(node, trimmed, registration, 0);
      return value !== null && value !== '';
    }
    return styleQueryCustomValue(node, trimmed, 0) !== INVALID_CUSTOM_QUERY_VALUE;
  }
  return 'unknown';
}

function inheritedRegisteredExpected(
  node: Element,
  name: string,
  registration: PropertyRegistration,
): string | null {
  if (registration.inherits) {
    var parentNode = flatTreeParent(node);
    if (parentNode !== null) {
      var parentValue = registeredQueryValue(parentNode, name, registration, 1);
      if (parentValue !== null) return parentValue;
    }
  }
  return registration.initialComputed;
}

function evaluateStyleInner(
  node: Element,
  inner: string,
  unknownStyle: boolean,
): boolean | 'unknown' {
  return evaluateStyleExpression(node, inner, unknownStyle);
}

function queryFontSizes(node: Element): { fontSize: number; rootFontSize: number } {
  var doc = node.ownerDocument || globalThis.document;
  var root = doc === null || doc === undefined ? null : doc.documentElement;
  function fontPx(element: Element | null, parentSize: number, depth: number): number {
    if (element === null || element === undefined || depth > 64) return parentSize;
    var raw = specifiedRuleValue(element, 'font-size').trim().toLowerCase();
    if (raw === '' || raw === 'inherit' || raw === 'unset') {
      return fontPx(element.parentElement, parentSize, depth + 1);
    }
    if (raw === 'initial') return 16;
    var px = unitPx(raw);
    if (px !== null) return px;
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(rem|em|%)$/.exec(raw);
    if (match !== null) {
      var amount = Number(match[1]);
      if (match[2] === 'rem') return amount * fontPx(root, 16, 0);
      if (match[2] === 'em') return amount * parentSize;
      return (amount * parentSize) / 100;
    }
    if (element === root) return 16;
    return fontPx(element.parentElement, parentSize, depth + 1);
  }
  var rootFont = root === null || root === undefined ? 16 : fontPx(root, 16, 0);
  var font = fontPx(node, rootFont, 0);
  return { fontSize: font, rootFontSize: rootFont };
}

function expandQueryVars(node: Element, text: string, depth = 0): string {
  if (depth > 12) return text;
  var lower = text.toLowerCase();
  var start = lower.indexOf('var(');
  if (start === -1) return text;
  var index = start + 4;
  var level = 1;
  while (index < text.length && level > 0) {
    var ch = text.charAt(index);
    if (ch === '(') level++;
    else if (ch === ')') level--;
    index++;
  }
  if (level !== 0) return text;
  var inner = text.slice(start + 4, index - 1);
  var comma = -1;
  var innerLevel = 0;
  for (var ci = 0; ci < inner.length; ci++) {
    var cch = inner.charAt(ci);
    if (cch === '(') innerLevel++;
    else if (cch === ')') innerLevel--;
    else if (cch === ',' && innerLevel === 0) {
      comma = ci;
      break;
    }
  }
  var name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
  var fallback = comma === -1 ? null : inner.slice(comma + 1).trim();
  var value = '';
  if (name.slice(0, 2) === '--') {
    var registration = registeredPropertiesFor(node).get(name);
    if (registration !== undefined) {
      var registeredValue = registeredQueryValue(node, name, registration, 0);
      value = registeredValue === null ? '' : registeredValue.trim();
    } else {
      value = specifiedRuleValue(node, name).trim();
    }
  }
  var invalid = value === '' || /^(?:initial|inherit|unset|revert|revert-layer)$/i.test(value);
  var replacement = value;
  if (invalid) {
    if (fallback === null) return text;
    replacement = expandQueryVars(node, fallback, depth + 1);
  } else {
    replacement = expandQueryVars(node, value, depth + 1);
  }
  var next = text.slice(0, start) + replacement + text.slice(index);
  return expandQueryVars(node, next, depth + 1);
}

function evaluateContainerOnNode(
  node: Element,
  condition: ContainerCondition,
): boolean | 'unknown' {
  var type = containerTypeOf(node);
  var width = containerLengthOf(node, 'width');
  var height = containerLengthOf(node, 'height');
  var vertical = /^vertical|^sideways/i.test(specifiedWritingMode(node));
  var metrics = containerMetricsForUnits(node);
  var queryText = expandQueryVars(node, condition.query);
  var queryContext = queryFontSizes(node);
  var lengthCtx = {
    fontSize: queryContext.fontSize,
    rootFontSize: queryContext.rootFontSize,
    lineHeight: queryContext.fontSize * 1.2,
    rootLineHeight: queryContext.rootFontSize * 1.2,
    viewport: {
      width: globalThis.innerWidth || 1024,
      height: globalThis.innerHeight || 768,
    },
  };
  return evaluateContainerCondition(
    queryText,
    function (feature: string) {
      return evaluateKnownSizeFeature(feature, {
        width: width,
        height: height,
        inlineSize: vertical ? height : width,
        blockSize: vertical ? width : height,
        inlineSupported: type !== 'scroll-state',
        blockSupported: type === 'size' || type === 'scroll-state',
        resolveLength: function (text: string): number {
          var trimmed = text.trim();
          var match =
            /^([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))(px|cqw|cqh|cqi|cqb|cqmin|cqmax)$/i.exec(
              trimmed,
            );
          if (match !== null) {
            var amount = Number(match[1]);
            var unit = match[2]!.toLowerCase();
            if (unit === 'px') return amount;
            var base = 0;
            if (unit === 'cqw') base = metrics.width;
            else if (unit === 'cqh') base = metrics.height;
            else if (unit === 'cqi') base = metrics.inline;
            else if (unit === 'cqb') base = metrics.block;
            else if (unit === 'cqmin') base = Math.min(metrics.inline, metrics.block);
            else if (unit === 'cqmax') base = Math.max(metrics.inline, metrics.block);
            return (amount * base) / 100;
          }
          if (/[a-z%]/i.test(trimmed) && !/^[^a-z%]*%?$/i.test(trimmed)) {
            var evaluated = evaluateLengthText(trimmed, lengthCtx, node);
            if (evaluated !== null && isFinite(evaluated)) return evaluated;
          }
          return NaN;
        },
      });
    },
    function (inner: string, unknownStyle: boolean) {
      return evaluateStyleInner(node, inner, unknownStyle);
    },
  );
}

function containerConditionMatches(
  element: Element,
  condition: ContainerCondition,
  includeSelf = false,
): boolean {
  var query = condition.query;
  var styleOnly = query !== '' && containerQueryIsStyleOnly(query);
  var node: Element | null = includeSelf ? element : flatTreeParent(element);
  while (node !== null && node !== undefined) {
    var names = containerNamesOf(node);
    var nameMatches = condition.name === '' || names.indexOf(condition.name) !== -1;
    if (nameMatches) {
      if (query.trim() === '') return condition.name !== '' || containerTypeOf(node) !== 'normal';
      if (styleOnly) {
        return evaluateContainerOnNode(node, condition) === true;
      }
      var type = containerTypeOf(node);
      var vertical = /^vertical|^sideways/i.test(specifiedWritingMode(node));
      var needs = containerQueryAxes(query, vertical);
      var supportsWidth = type === 'size' || (type === 'inline-size' && !vertical);
      var supportsHeight = type === 'size' || (type === 'inline-size' && vertical);
      if (type === 'size' || type === 'inline-size') {
        if (UNIT_INADMISSIBLE_DISPLAYS[nodeDisplayForContainer(node)] === true) return false;
        if ((!needs.width || supportsWidth) && (!needs.height || supportsHeight)) {
          return evaluateContainerOnNode(node, condition) === true;
        }
      }
    }
    node = flatTreeParent(node);
  }
  return false;
}

function containerConditionsMatch(
  element: Element,
  conditions: ContainerCondition[],
  includeSelf = false,
): boolean {
  for (var index = 0; index < conditions.length; index++) {
    if (containerConditionMatches(element, conditions[index]!, includeSelf)) return true;
  }
  return false;
}

function decodeDataCssUrl(href: string): string | null {
  if (href.slice(0, 5).toLowerCase() !== 'data:') return null;
  var comma = href.indexOf(',');
  if (comma === -1) return null;
  var header = href.slice(5, comma).toLowerCase();
  var payload = href.slice(comma + 1);
  try {
    if (header.indexOf(';base64') !== -1) return atob(payload);
    return decodeURIComponent(payload);
  } catch (error) {
    return payload;
  }
}

export function documentStylesheets(element: Element): DocumentRules {
  return documentStylesheetsOfRoot(styleRootFor(element));
}

export function documentStylesheetsOfRoot(document_: Document | ShadowRoot): DocumentRules {
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  ) {
    return { rules: [], matchable: [], properties: [] };
  }
  var key = stylesheetKey(document_);
  var cached = DOC_RULES.get(document_);
  if (cached !== undefined && cached.key === key) {
    return cached.value;
  }
  var rules: unknown[] = [];
  var matchable: unknown[] = [];
  var propertyRules: PropertyRegistration[] = [];
  function collectPropertyRules(rule: unknown): void {
    var state = RULE_STATE.get(rule as object);
    if (state === undefined) return;
    if (state.kind === 'property') {
      var extra = state.extra || {};
      var name = String(extra.name || state.prelude || '')
        .replace(/^@property\b/i, '')
        .trim();
      var definition = atPropertyDefinition(
        name,
        String(extra.syntax === undefined ? '*' : extra.syntax),
        extra.inherits === false ? 'false' : 'true',
        extra.initialValue === null || extra.initialValue === undefined
          ? null
          : String(extra.initialValue),
      );
      if (definition !== null) propertyRules.push(definition);
      return;
    }
    if (state.kind === 'media') {
      var mediaCondition = (state.extra && state.extra.condition) || '';
      if (!mediaQueryMatches(mediaCondition)) return;
    } else if (state.kind === 'supports') {
      var supportCondition = (state.extra && state.extra.condition) || '';
      if (
        !supportsCondition(supportCondition, function (propName: string, value: string) {
          return cssSupports(propName, value);
        })
      ) {
        return;
      }
    } else if (state.kind === 'import') {
      var importSheet = (rule as { __zipImportSheet?: object }).__zipImportSheet;
      var importState = importSheet === undefined ? undefined : SHEETS.get(importSheet);
      if (importState !== undefined) {
        var importedRules = importState.rules || [];
        for (var importedIndex = 0; importedIndex < importedRules.length; importedIndex++) {
          collectPropertyRules(importedRules[importedIndex]);
        }
      }
      return;
    } else if (state.kind === 'style' || state.kind === 'keyframes' || state.kind === 'keyframe') {
      return;
    }
    var children = state.children || [];
    for (var childIndex = 0; childIndex < children.length; childIndex++) {
      collectPropertyRules(children[childIndex]);
    }
  }
  interface LayerNode {
    children: LayerNode[];
    byName: Record<string, LayerNode>;
    anonymousId: number;
    rank?: number;
  }
  interface FlatRule {
    selectorText: string;
    declarations: StyleItem[];
    __zipLayer?: number;
    __zipLayerNode?: LayerNode;
    __zipContainer?: ContainerCondition[][];
  }
  function scopeParentSelector(text: string): string {
    var trimmed = text.trim();
    if (trimmed.charAt(0) === '(' && trimmed.charAt(trimmed.length - 1) === ')') {
      var depth = 0;
      var quote = '';
      var wraps = true;
      for (var index = 0; index < trimmed.length; index++) {
        var ch = trimmed.charAt(index);
        if (quote !== '') {
          if (ch === '\\') index++;
          else if (ch === quote) quote = '';
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          continue;
        }
        if (ch === '(') depth++;
        else if (ch === ')') {
          depth--;
          if (depth === 0 && index < trimmed.length - 1) {
            wraps = false;
            break;
          }
        }
      }
      if (wraps) trimmed = trimmed.slice(1, -1).trim();
    }
    return trimmed;
  }
  var UNLAYERED = 1000000000;
  var layerRoot: LayerNode = { children: [], byName: Object.create(null), anonymousId: 0 };
  var anonymousLayerId = 0;
  function splitLayerName(name: string): string[] | null {
    var trimmed = name.trim();
    if (trimmed === '') return null;
    var parts = trimmed.split('.');
    for (var index = 0; index < parts.length; index++) {
      if (!/^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/.test(parts[index]!)) return null;
    }
    return parts;
  }
  function layerChild(parent: LayerNode, component: string): LayerNode {
    var existing = parent.byName[component];
    if (existing !== undefined) return existing;
    var node: LayerNode = { children: [], byName: Object.create(null), anonymousId: 0 };
    parent.byName[component] = node;
    parent.children.push(node);
    return node;
  }
  function ensureLayerPath(parent: LayerNode, parts: string[]): LayerNode {
    var current = parent;
    for (var index = 0; index < parts.length; index++) {
      current = layerChild(current, parts[index]!);
    }
    return current;
  }
  function layerBlockNode(parent: LayerNode | null, name: string): LayerNode | null {
    var owner = parent === null ? layerRoot : parent;
    var trimmed = name.trim();
    if (trimmed === '') {
      var anon: LayerNode = {
        children: [],
        byName: Object.create(null),
        anonymousId: anonymousLayerId++,
      };
      owner.children.push(anon);
      return anon;
    }
    var parts = splitLayerName(trimmed);
    if (parts === null) return null;
    return ensureLayerPath(owner, parts);
  }
  function splitParents(text: string): string[] {
    var parts = splitSelectorText(text);
    var out: string[] = [];
    for (var index = 0; index < parts.length; index++) {
      var trimmed = parts[index]!.trim();
      if (trimmed !== '') out.push(trimmed);
    }
    return out;
  }
  function resolveSelectorText(
    selector: string,
    parents: string[] | null,
    inScope: boolean,
  ): string {
    if (parents === null) return replaceNesting(selector, ':where(:root)').trim();
    var parts = splitParents(selector);
    var out: string[] = [];
    for (var index = 0; index < parts.length; index++) {
      var part = parts[index]!;
      var hasAmp = selectorHasNesting(part);
      for (var parentIndex = 0; parentIndex < parents.length; parentIndex++) {
        var parent = parents[parentIndex]!;
        if (hasAmp) {
          out.push(replaceNesting(part, parent));
        } else if (inScope && part.indexOf(':scope') !== -1) {
          out.push(part.split(':scope').join(parent));
        } else {
          out.push(parent + ' ' + part);
        }
      }
    }
    return out.join(', ');
  }
  function emitFlat(
    selectorText: string,
    declarations: StyleItem[],
    layer: LayerNode | null,
    container: ContainerCondition[][] | null,
  ): void {
    if (selectorText === '' || declarations.length === 0) return;
    var entry: FlatRule = {
      selectorText: selectorText,
      declarations: declarations,
    };
    if (layer !== null) entry.__zipLayerNode = layer;
    if (container !== null && container.length > 0) entry.__zipContainer = container;
    rules.push(entry);
    matchable.push(entry);
  }
  function emitChildren(
    state: RuleState,
    parents: string[] | null,
    layer: LayerNode | null,
    container: ContainerCondition[][] | null,
    scopeZero: boolean,
  ): void {
    var children = state.children || [];
    for (var index = 0; index < children.length; index++) {
      emitRule(children[index]!, parents, layer, container, scopeZero);
    }
  }
  function emitRule(
    rule: object,
    parents: string[] | null,
    layer: LayerNode | null,
    container: ContainerCondition[][] | null,
    scopeZero: boolean,
  ): void {
    var state = RULE_STATE.get(rule);
    if (state === undefined) {
      var plain = rule as {
        selectorText?: unknown;
        cssText?: string;
        conditionText?: string;
        cssRules?: ArrayLike<unknown>;
      };
      if (typeof plain.selectorText === 'string') {
        var plainRule = rule as unknown as FlatRule;
        if (layer !== null) plainRule.__zipLayerNode = layer;
        rules.push(plainRule);
        matchable.push(plainRule);
      } else {
        var atName = /^@([a-z-]+)/i.exec((plain.cssText || '').trim());
        if (atName !== null && plain.cssRules !== undefined) {
          var atKind = atName[1]!.toLowerCase();
          if (atKind === 'media') {
            if (mediaQueryMatches(plain.conditionText || '')) {
              var list = plain.cssRules;
              for (var at = 0; at < list.length; at++)
                emitRule(list[at] as object, null, layer, container, scopeZero);
            }
          } else if (atKind === 'supports') {
            if (
              supportsCondition(plain.conditionText || '', function (name: string, value: string) {
                return cssSupports(name, value);
              })
            ) {
              var list = plain.cssRules;
              for (var at = 0; at < list.length; at++)
                emitRule(list[at] as object, null, layer, container, scopeZero);
            }
          }
        }
      }
      return;
    }
    var kind = state.kind;
    if (kind === 'style') {
      var resolved = resolveSelectorText(state.selectorText || '', parents, scopeZero);
      if (state.items !== undefined && state.items.length > 0) {
        emitFlat(resolved, state.items, layer, container);
      }
      var childParents = splitParents(resolved);
      emitChildren(state, childParents, layer, container, false);
      return;
    }
    if (kind === 'nested-declarations') {
      if (parents !== null && state.items !== undefined && state.items.length > 0) {
        var nestedSelector = scopeZero
          ? parents
              .map(function (parent) {
                return ':where(' + parent + ')';
              })
              .join(', ')
          : parents.join(', ');
        emitFlat(nestedSelector, state.items, layer, container);
      }
      return;
    }
    if (kind === 'import') {
      var importHref = (rule as unknown as { __zipImportHref?: unknown }).__zipImportHref;
      if (typeof importHref !== 'string') return;
      var importText = decodeDataCssUrl(importHref);
      if (importText === null) return;
      var importExtra = state.extra || {};
      var importLayer = layer;
      if (importExtra.layer !== null && importExtra.layer !== undefined) {
        importLayer = layerBlockNode(layer, String(importExtra.layer));
        if (importLayer === null) return;
      }
      if (
        importExtra.supports !== null &&
        importExtra.supports !== undefined &&
        !supportsCondition(String(importExtra.supports), function (name: string, value: string) {
          return cssSupports(name, value);
        })
      ) {
        return;
      }
      var importMedia = String(importExtra.media || '');
      if (importMedia !== '' && !mediaQueryMatches(importMedia)) return;
      var importedSheet = makeSheet(importText);
      var importedSheetState = SHEETS.get(importedSheet);
      var importedRules = importedSheetState === undefined ? [] : importedSheetState.rules;
      for (var importedIndex = 0; importedIndex < importedRules.length; importedIndex++) {
        emitRule(
          importedRules[importedIndex] as object,
          parents,
          importLayer,
          container,
          scopeZero,
        );
      }
      return;
    }
    if (kind === 'media') {
      var condition = (state.extra && state.extra.condition) || '';
      if (mediaQueryMatches(condition)) emitChildren(state, parents, layer, container, scopeZero);
      return;
    }
    if (kind === 'navigation') {
      emitChildren(state, parents, layer, container, scopeZero);
      return;
    }
    if (kind === 'supports') {
      var supportCondition = (state.extra && state.extra.condition) || '';
      if (
        supportsCondition(supportCondition, function (name: string, value: string) {
          return cssSupports(name, value);
        })
      ) {
        emitChildren(state, parents, layer, container, scopeZero);
      }
      return;
    }
    if (kind === 'container') {
      var parsedContainer = parseContainerRulePrelude((state.extra && state.extra.condition) || '');
      if (parsedContainer === null || parsedContainer.conditions.length === 0) return;
      var nextContainer =
        container === null
          ? [parsedContainer.conditions]
          : container.concat([parsedContainer.conditions]);
      emitChildren(state, parents, layer, nextContainer, scopeZero);
      return;
    }
    if (kind === 'layer-block') {
      var name = (state.extra && state.extra.name) || '';
      var childLayer = layerBlockNode(layer, name);
      if (childLayer !== null) emitChildren(state, parents, childLayer, container, scopeZero);
      return;
    }
    if (kind === 'layer-statement') {
      var layerNames = (state.extra && state.extra.names) || [];
      var layerOwner = layer === null ? layerRoot : layer;
      for (var ln = 0; ln < layerNames.length; ln++) {
        var layerParts = splitLayerName(String(layerNames[ln]));
        if (layerParts !== null) ensureLayerPath(layerOwner, layerParts);
      }
      return;
    }
    if (kind === 'scope') {
      var scopeParents = parents;
      if (scopeParents === null) {
        var start = scopeParentSelector((state.extra && state.extra.start) || '');
        scopeParents = start === '' ? null : splitParents(start);
      }
      emitChildren(state, scopeParents, layer, container, true);
      return;
    }
  }
  function collect(list: ArrayLike<unknown>): void {
    for (var at = 0; at < list.length; at++) {
      var rule = list[at] as object;
      collectPropertyRules(rule);
      var state = RULE_STATE.get(rule);
      if (state !== undefined && state.kind === 'layer-statement') {
        var names = (state.extra && state.extra.names) || [];
        for (var nameIndex = 0; nameIndex < names.length; nameIndex++) {
          var statementParts = splitLayerName(String(names[nameIndex]));
          if (statementParts !== null) ensureLayerPath(layerRoot, statementParts);
        }
        continue;
      }
      emitRule(rule, null, null, null, false);
    }
  }
  function sortRulesFlat(rulesList: unknown[]): unknown[] {
    var indexed: { value: unknown; index: number; layer: number }[] = [];
    for (var index = 0; index < rulesList.length; index++) {
      var value = rulesList[index] as FlatRule;
      indexed.push({ value: value, index: index, layer: value.__zipLayer ?? UNLAYERED });
    }
    indexed.sort(function (a, b) {
      if (a.layer !== b.layer) return a.layer - b.layer;
      return a.index - b.index;
    });
    var out: unknown[] = [];
    for (var sortedIndex = 0; sortedIndex < indexed.length; sortedIndex++) {
      out.push(indexed[sortedIndex]!.value);
    }
    return out;
  }
  var nodes = sheetNodes(document_);
  for (var index = 0; index < nodes.length; index++) {
    var node = nodes[index];
    if (node!.localName === 'style') {
      if (!styleElementTypeIsCss(node!) || !styleMediaMatches(node!) || styleElementDisabled(node!))
        continue;
      collect(sheetRulesForNode(node!));
    } else if (node!.localName === 'link' && linkActive(node!) && styleMediaMatches(node!)) {
      collect(sheetRulesForNode(node!));
    }
  }
  var piEntries = PI_SHEETS.get(document_ as object);
  if (Array.isArray(piEntries)) {
    for (var piIndex = 0; piIndex < piEntries.length; piIndex++) {
      var piEntry = piEntries[piIndex] as { sheet?: unknown };
      var piSheetState = SHEETS.get(piEntry.sheet as object);
      if (piSheetState !== undefined) collect(piSheetState.rules);
    }
  }
  var nextLayerRank = 0;
  function assignLayerRanks(node: LayerNode): void {
    for (var childIndex = 0; childIndex < node.children.length; childIndex++) {
      assignLayerRanks(node.children[childIndex]!);
    }
    node.rank = nextLayerRank++;
  }
  for (var rootChild = 0; rootChild < layerRoot.children.length; rootChild++) {
    assignLayerRanks(layerRoot.children[rootChild]!);
  }
  function applyLayerRanks(list: unknown[]): void {
    for (var entryIndex = 0; entryIndex < list.length; entryIndex++) {
      var entry = list[entryIndex] as FlatRule;
      if (entry.__zipLayerNode !== undefined) {
        entry.__zipLayer =
          entry.__zipLayerNode.rank === undefined ? UNLAYERED : entry.__zipLayerNode.rank;
      } else if (entry.__zipLayer === undefined) {
        entry.__zipLayer = UNLAYERED;
      }
    }
  }
  applyLayerRanks(rules);
  applyLayerRanks(matchable);
  rules = sortRulesFlat(rules);
  matchable = sortRulesFlat(matchable);
  var value: DocumentRules = { rules: rules, matchable: matchable, properties: propertyRules };
  DOC_RULES.set(document_, { key: key, value: value });
  return value;
}

var SHADOW_ROOTS_CACHE = new WeakMap<object, { revision: number; roots: ShadowRoot[] }>();
var REGISTERED_CACHE = new WeakMap<
  object,
  { key: string; map: Map<string, PropertyRegistration> }
>();

function shadowRootsOfDocument(document_: Document): ShadowRoot[] {
  var revisionHook = (zipHost as unknown as { __zipDocumentRevision?: () => number })
    .__zipDocumentRevision;
  var revision = typeof revisionHook === 'function' ? revisionHook() : -1;
  var cached = SHADOW_ROOTS_CACHE.get(document_ as object);
  if (revision !== -1 && cached !== undefined && cached.revision === revision) {
    return cached.roots;
  }
  var roots: ShadowRoot[] = [];
  var seen = new Set<object>();
  var elements: Element[] = [];
  try {
    var found = document_.querySelectorAll('*');
    for (var index = 0; index < found.length; index++) elements.push(found[index]!);
  } catch (error) {}
  for (var ei = 0; ei < elements.length; ei++) {
    var element = elements[ei]!;
    var shadow = (element as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot;
    if (shadow === null || shadow === undefined) continue;
    if (!seen.has(shadow as object)) {
      seen.add(shadow as object);
      roots.push(shadow);
    }
    try {
      var inner = shadow.querySelectorAll('*');
      for (var ii = 0; ii < inner.length; ii++) elements.push(inner[ii]!);
    } catch (error) {}
  }
  if (revision !== -1) {
    SHADOW_ROOTS_CACHE.set(document_ as object, { revision: revision, roots: roots });
  }
  return roots;
}

export function registeredPropertiesFor(element: Element): Map<string, PropertyRegistration> {
  var document_ = element.ownerDocument || globalThis.document;
  if (document_ === null || document_ === undefined) {
    return new Map<string, PropertyRegistration>();
  }
  var revisionHook = (zipHost as unknown as { __zipDocumentRevision?: () => number })
    .__zipDocumentRevision;
  var revision = typeof revisionHook === 'function' ? revisionHook() : -1;
  var roots: (Document | ShadowRoot)[] = [document_];
  var shadowRoots = shadowRootsOfDocument(document_);
  for (var si = 0; si < shadowRoots.length; si++) roots.push(shadowRoots[si]!);
  var ownRoot = styleRootFor(element);
  if (ownRoot !== document_ && roots.indexOf(ownRoot) === -1) roots.push(ownRoot);
  var keyParts: string[] = [
    String(revision),
    String(S.CSSOM_EPOCH),
    String(S.LINK_EPOCH),
    String(registeredPropertyEpoch()),
  ];
  for (var ri = 0; ri < roots.length; ri++) {
    try {
      keyParts.push(stylesheetKey(roots[ri]!));
    } catch (error) {
      keyParts.push('?');
    }
  }
  var key = keyParts.join('\u0002');
  var cached = REGISTERED_CACHE.get(document_ as object);
  if (cached !== undefined && cached.key === key) return cached.map;
  var map = new Map<string, PropertyRegistration>();
  for (var rootIndex = 0; rootIndex < roots.length; rootIndex++) {
    var rootRules = documentStylesheetsOfRoot(roots[rootIndex]!);
    for (var propIndex = 0; propIndex < rootRules.properties.length; propIndex++) {
      var prop = rootRules.properties[propIndex]!;
      map.set(prop.name, prop);
    }
  }
  var jsList = javascriptRegistrationsList(document_);
  for (var jsIndex = 0; jsIndex < jsList.length; jsIndex++) {
    map.set(jsList[jsIndex]!.name, jsList[jsIndex]!);
  }
  REGISTERED_CACHE.set(document_ as object, { key: key, map: map });
  return map;
}

export var ANIMATION_SHEETS = new WeakMap();
// Reports whether a document has a stylesheet with an animation or a
// transition. The answer is cached by the stylesheet key, so the SVG
// presentation block of `computedItems` runs for an HTML element only when
// that element can carry an animated SVG property.

export function documentHasAnimations(document_: Document): boolean {
  var key = stylesheetKey(document_);
  var cached = ANIMATION_SHEETS.get(document_);
  if (cached !== undefined && cached.key === key) {
    return cached.value;
  }
  var value = false;
  var nodes = sheetNodes(document_);
  for (var index = 0; index < nodes.length; index++) {
    var node = nodes[index];
    var text =
      node!.localName === 'style'
        ? typeof node!.textContent === 'string'
          ? node!.textContent
          : ''
        : linkCssText(node!);
    if (node!.localName === 'style') {
      try {
        var rules = sheetRulesForNode(node!);
        for (var ruleIndex = 0; ruleIndex < rules.length; ruleIndex++) {
          var rule = rules[ruleIndex] as {
            cssText?: string;
            style?: { cssText?: string; getPropertyValue?: (name: string) => string };
          } | null;
          if (rule === null || rule === undefined) continue;
          try {
            var cssText =
              typeof rule.cssText === 'string'
                ? rule.cssText
                : rule.style && typeof rule.style.cssText === 'string'
                  ? rule.style.cssText
                  : '';
            if (cssText === '' && rule.style && typeof rule.style.getPropertyValue === 'function') {
              var names = [
                'transition-property',
                'transition-duration',
                'animation-name',
                'animation-duration',
              ];
              for (var nameIndex = 0; nameIndex < names.length; nameIndex++) {
                if (String(rule.style.getPropertyValue(names[nameIndex]!) || '') !== '') {
                  cssText = 'transition: 1s';
                  break;
                }
              }
            }
            text += cssText;
          } catch (error) {}
        }
      } catch (error) {}
    }
    if (
      text &&
      /@keyframes|(?:^|[;{\s])(?:animation|transition)(?:-[a-z-]+)?\s*:/i.test(String(text))
    ) {
      value = true;
      break;
    }
  }
  ANIMATION_SHEETS.set(document_, { key: key, value: value });
  return value;
}

export function elementHasAnimations(element: Element | null | undefined): boolean {
  if (element === null || element === undefined || element.nodeType !== 1) {
    return false;
  }
  if (element.namespaceURI === SVG_NS) return true;
  if (
    typeof zipHost.__zipElementHasAnimations === 'function' &&
    zipHost.__zipElementHasAnimations(element)
  ) {
    return true;
  }
  var styleText = textOf(element);
  if (styleText && /animation|transition/i.test(styleText)) return true;
  var document_ = element.ownerDocument || globalThis.document;
  return document_ ? documentHasAnimations(document_) : false;
}

import {
  scrollButtonArgument,
  scrollButtonDirection,
} from './overflow-props';

export function stylesheetItems(element: Element, pseudo?: string): StyleItem[] {
  var pseudoText = pseudo === undefined ? '' : pseudo;
  if (pseudoText === '') {
    if (S.SNAPSHOT_SHEETS !== null) {
      var snapshotCached = S.SNAPSHOT_SHEETS.get(element);
      if (snapshotCached !== undefined) return snapshotCached;
    }
    if (S.COMPUTED_SCOPE_SHEET_ITEMS !== null) {
      var scopedItems = S.COMPUTED_SCOPE_SHEET_ITEMS.get(element);
      if (scopedItems !== undefined) {
        if (S.SNAPSHOT_SHEETS !== null) S.SNAPSHOT_SHEETS.set(element, scopedItems);
        return scopedItems;
      }
    }
  }
  var items: StyleItem[] = [];
  var animated =
    !S.SKIP_ANIMATED_LOOKUP &&
    typeof zipHost.__zipSvgAnimatedValue === 'function' &&
    elementHasAnimations(element);
  var sources = styleRuleSources(element);
  interface MatchedRule {
    declarations: StyleItem[];
    specificity: Specificity;
    order: number;
    layer: number;
  }
  var matchedRules: MatchedRule[] = [];
  var scrollButtonPseudo = pseudoText.indexOf('::scroll-button(') === 0;
  var scrollButtonInvalid = false;
  var scrollButtonQueryDirection: string | null = null;
  var scrollButtonWritingMode = 'horizontal-tb';
  var scrollButtonWritingDirection = 'ltr';
  if (scrollButtonPseudo) {
    var queryArgument = scrollButtonArgument(pseudoText);
    if (queryArgument === null) {
      scrollButtonInvalid = true;
    } else {
      try {
        if (typeof globalThis.getComputedStyle === 'function') {
          var hostStyle = globalThis.getComputedStyle(element);
          scrollButtonWritingMode =
            hostStyle.getPropertyValue('writing-mode') || scrollButtonWritingMode;
          scrollButtonWritingDirection =
            hostStyle.getPropertyValue('direction') || scrollButtonWritingDirection;
        }
      } catch (error) {}
      scrollButtonQueryDirection = scrollButtonDirection(
        queryArgument,
        scrollButtonWritingMode,
        scrollButtonWritingDirection,
      );
    }
  }
  var order = 0;
  for (var sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
    var source = sources[sourceIndex]!;
    var rules = source.rules;
    for (var index = 0; index < rules.length; index++, order++) {
      var rule = rules[index] as {
        selectorText: string;
        declarations?: StyleItem[];
        __zipContainer?: ContainerCondition[][];
        __zipLayer?: number;
      };
      var selectors = splitSelectorText(rule.selectorText);
      var bestSpecificity: Specificity | null = null;
      for (var at = 0; at < selectors.length; at++) {
        var selector = selectors[at]!.trim();
        if (selector === '') continue;
        var matchSelector = selector;
        if (scrollButtonPseudo) {
          if (scrollButtonInvalid || scrollButtonQueryDirection === null) continue;
          var scrollButtonAt = selector.lastIndexOf('::scroll-button(');
          if (scrollButtonAt === -1) continue;
          if (selector.charAt(selector.length - 1) !== ')') continue;
          var ruleArgument = scrollButtonArgument(selector.slice(scrollButtonAt));
          if (ruleArgument === null) continue;
          var ruleDirection = scrollButtonDirection(
            ruleArgument,
            scrollButtonWritingMode,
            scrollButtonWritingDirection,
          );
          if (ruleDirection === null) continue;
          if (
            scrollButtonQueryDirection !== '*' &&
            ruleDirection !== '*' &&
            scrollButtonQueryDirection !== ruleDirection
          ) {
            continue;
          }
          matchSelector = selector.slice(0, scrollButtonAt).trim();
          if (matchSelector === '') matchSelector = '*';
          if (matchSelector.endsWith('::before') || matchSelector.endsWith('::after')) continue;
        } else if (pseudoText !== '') {
          if (!selector.endsWith(pseudoText)) continue;
          matchSelector = selector.slice(0, selector.length - pseudoText.length).trim();
          if (matchSelector === '') matchSelector = '*';
          if (matchSelector.endsWith('::before') || matchSelector.endsWith('::after')) continue;
        }
        try {
          if (!matchesStyleSelector(element, matchSelector, source, animated)) continue;
          var selectorSpecificity = specificityOfComplex(selector);
          if (
            bestSpecificity === null ||
            compareSpecificity(selectorSpecificity, bestSpecificity) > 0
          ) {
            bestSpecificity = selectorSpecificity;
          }
        } catch (error) {}
      }
      if (bestSpecificity === null) continue;
      if (rule.__zipContainer !== undefined) {
        var containersMatch = true;
        for (var ci = 0; ci < rule.__zipContainer.length; ci++) {
          if (!containerConditionsMatch(element, rule.__zipContainer[ci]!, pseudoText !== '')) {
            containersMatch = false;
            break;
          }
        }
        if (!containersMatch) continue;
      }
      matchedRules.push({
        declarations: rule.declarations!,
        specificity: bestSpecificity,
        order: order,
        layer: rule.__zipLayer === undefined ? 1000000000 : rule.__zipLayer,
      });
    }
  }
  matchedRules.sort(function (left, right) {
    if (left.layer !== right.layer) return left.layer - right.layer;
    var specificityOrder = compareSpecificity(left.specificity, right.specificity);
    if (specificityOrder !== 0) return specificityOrder;
    return left.order - right.order;
  });
  function applyMatchedRules(list: MatchedRule[], wantImportant: boolean): void {
    var layerSnapshot: Record<string, { value: string; important: boolean }> | null = null;
    var currentLayer = -2;
    for (var matchedIndex = 0; matchedIndex < list.length; matchedIndex++) {
      var matchedRule = list[matchedIndex]!;
      if (matchedRule.layer !== currentLayer) {
        currentLayer = matchedRule.layer;
        layerSnapshot = Object.create(null);
        for (var snapshotIndex = 0; snapshotIndex < items.length; snapshotIndex++) {
          var snapshotItem = items[snapshotIndex]!;
          layerSnapshot![snapshotItem.name] = {
            value: snapshotItem.value,
            important: snapshotItem.important,
          };
        }
      }
      var declarations = matchedRule.declarations;
      // A rule whose winning declaration for a property is `revert-rule` rolls
      // that property back to the value of the previous rule. Mark those
      // properties so none of this rule's declarations apply to them.
      var revertNames: Record<string, boolean> = Object.create(null);
      for (var rd = 0; rd < declarations.length; rd++) {
        var rdDecl = declarations[rd]!;
        delete revertNames[rdDecl.name];
        var rdValue = String(rdDecl.value);
        var rdResolved = /env\(/i.test(rdValue)
          ? resolveEnvFunctions(rdValue, globalThis)
          : rdValue;
        if (rdResolved !== null && rdResolved.trim().toLowerCase() === 'revert-rule') {
          revertNames[rdDecl.name] = true;
        }
      }
      for (var pos = 0; pos < declarations.length; pos++) {
        var ruleDecl = declarations[pos]!;
        if (ruleDecl.important !== wantImportant) continue;
        if (revertNames[ruleDecl.name] === true) continue;
        var declValue = String(ruleDecl.value);
        if (/env\(/i.test(declValue)) {
          var declResolved = resolveEnvFunctions(declValue, globalThis);
          if (declResolved !== null && declResolved.trim().toLowerCase() === 'revert-rule') {
            continue;
          }
        }
        if (declValue.trim().toLowerCase() === 'revert-layer') {
          var previous = layerSnapshot === null ? undefined : layerSnapshot[ruleDecl.name];
          var existingPosition = find(items, ruleDecl.name);
          if (previous === undefined) {
            if (existingPosition !== -1) items.splice(existingPosition, 1);
          } else if (existingPosition === -1) {
            items.push({
              name: ruleDecl.name,
              value: previous.value,
              important: previous.important,
            });
          } else {
            items[existingPosition]!.value = previous.value;
            items[existingPosition]!.important = previous.important;
          }
          continue;
        }
        cascadePut(items, ruleDecl.name, ruleDecl.value, ruleDecl.important);
      }
    }
  }
  applyMatchedRules(matchedRules, false);
  var importantRules = matchedRules.slice().sort(function (left, right) {
    if (left.layer !== right.layer) return right.layer - left.layer;
    var importantSpecificity = compareSpecificity(left.specificity, right.specificity);
    if (importantSpecificity !== 0) return importantSpecificity;
    return left.order - right.order;
  });
  applyMatchedRules(importantRules, true);
  if (pseudoText === '') {
    if (S.COMPUTED_SCOPE_SHEET_ITEMS !== null) {
      S.COMPUTED_SCOPE_SHEET_ITEMS.set(element, items);
    }
    if (S.SNAPSHOT_SHEETS !== null) S.SNAPSHOT_SHEETS.set(element, items);
  }
  return items;
}

export function inlineItemsFor(element: Element): StyleItem[] {
  if (S.COMPUTED_SCOPE_INLINE !== null) {
    var cached = S.COMPUTED_SCOPE_INLINE.get(element);
    if (cached !== undefined) return cached;
  }
  var items = parse(textOf(element));
  if (S.COMPUTED_SCOPE_INLINE !== null) S.COMPUTED_SCOPE_INLINE.set(element, items);
  return items;
}

// Reads a null-namespace HTML attribute of an element.

export function htmlAttribute(element: Element | null | undefined, name: string): string | null {
  if (element === null || element === undefined || element.nodeType !== 1) return null;
  if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return null;
  var value = typeof element.getAttribute === 'function' ? element.getAttribute(name) : null;
  return value === null || value === undefined ? null : String(value);
}

export function asciiTrim(text: unknown): string {
  return String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
}

export function asciiLower(text: unknown): string {
  return String(text).replace(/[A-Z]/g, function (character) {
    return String.fromCharCode(character.charCodeAt(0) + 32);
  });
}

// Canonical text of a non-negative dimension number: no leading zeros and
// no trailing dot or fractional zeros.

export function canonicalNumber(text: unknown): string {
  var parts = String(text).split('.');
  var whole = parts[0]!.replace(/^0+(?=[0-9])/, '');
  if (parts.length === 1) return whole;
  var fraction = parts[1]!.replace(/0+$/, '');
  return fraction === '' ? whole : whole + '.' + fraction;
}

// The rules for parsing a dimension value: a non-negative number, optional
// fraction and an optional trailing `%`. A digit must start the value.

export function dimensionValue(text: unknown, zeroAllowed: boolean): string | null {
  var input = asciiTrim(text);
  if (!/^[0-9]/.test(input)) return null;
  var match = /^[0-9]+(?:\.[0-9]*)?/.exec(input);
  if (match === null) return null;
  var number = match[0];
  var value = Number(number);
  if (!zeroAllowed && value === 0) return null;
  var rest = input.slice(number.length);
  var textValue = canonicalNumber(number);
  if (rest.charAt(0) === '%') return textValue + '%';
  return textValue + 'px';
}

// The rules for parsing a pixel length: a signed non-negative integer, with
// a fraction that truncates. A nonzero negative value is invalid.

export function pixelLengthValue(text: unknown): string | null {
  var input = asciiTrim(text);
  var match = /^([+-]?)([0-9]+)(?:\.[0-9]*)?/.exec(input);
  if (match === null) return null;
  var value = Number(match[2]);
  if (value === 0) return '0px';
  if (match[1] === '-') return null;
  return value + 'px';
}

export function mathmlAttribute(
  element: Element | Node | null | undefined,
  name: string,
): string | null {
  if (
    element === null ||
    element === undefined ||
    typeof (element as Element).getAttribute !== 'function'
  )
    return null;
  var value = (element as Element).getAttribute(name);
  if (value === null || value === undefined) return null;
  return String(value).trim();
}

export function isMathmlElement(element: Node | null | undefined): element is Element {
  return (
    element !== null &&
    element !== undefined &&
    element.nodeType === 1 &&
    (element as Element).namespaceURI === MATHML_NS
  );
}
