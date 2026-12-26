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
import { cascadePut, parse, put, textOf } from './properties';
import { parseRules } from './counter-rules';
import { resolveEnvFunctions } from './env';
import { cssSupports } from '../../../../shared/css-supports';
import { supportsCondition } from '../../../../shared/supports-condition';
import {
  getDefaultStyleTitle,
  linkActive,
  linkCssText,
  mediaQueryMatches,
  styleElementDisabled,
  styleElementTypeIsCss,
  styleMediaMatches,
  styleSheetFor,
} from './stylesheets';
import type { StyleItem } from './computed-values';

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

var SHEET_NODES = new WeakMap<object, { revision: number; nodes: Element[] }>();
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
function sheetNodes(document_: Document): Element[] {
  var revisionHook = (zipHost as unknown as { __zipDocumentRevision?: () => number })
    .__zipDocumentRevision;
  var revision = typeof revisionHook === 'function' ? revisionHook() : -1;
  var cached = SHEET_NODES.get(document_ as object);
  if (revision !== -1 && cached !== undefined && cached.revision === revision) {
    return cached.nodes;
  }
  var found = document_.querySelectorAll('style,link');
  var nodes: Element[] = [];
  for (var index = 0; index < found.length; index++) nodes.push(found[index]!);
  if (revision !== -1) SHEET_NODES.set(document_ as object, { revision: revision, nodes: nodes });
  return nodes;
}

export function stylesheetKey(document_: Document): string {
  if (S.COMPUTED_SCOPE_KEYS !== null) {
    var scopedKey = S.COMPUTED_SCOPE_KEYS.get(document_);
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
  if (S.COMPUTED_SCOPE_KEYS !== null) S.COMPUTED_SCOPE_KEYS.set(document_, key);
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
}

export function documentStylesheets(element: Element): DocumentRules {
  var document_ = element.ownerDocument || globalThis.document;
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  ) {
    return { rules: [], matchable: [] };
  }
  var key = stylesheetKey(document_);
  var cached = DOC_RULES.get(document_);
  if (cached !== undefined && cached.key === key) {
    return cached.value;
  }
  var rules: unknown[] = [];
  var matchable: unknown[] = [];
  // Flattens style rules, and the style rules of an `@media` block whose
  // media query matches the window.
  function collect(list: ArrayLike<unknown>): void {
    for (var at = 0; at < list.length; at++) {
      var rule = list[at] as {
        selectorText?: unknown;
        cssText?: string;
        conditionText?: string;
        cssRules?: ArrayLike<unknown>;
      };
      if (typeof rule.selectorText === 'string') {
        rules.push(rule);
        matchable.push(rule);
      } else {
        var atName = /^@([a-z-]+)/i.exec((rule.cssText || '').trim());
        if (atName !== null && rule.cssRules !== undefined) {
          var atKind = atName[1]!.toLowerCase();
          if (atKind === 'media') {
            if (mediaQueryMatches(rule.conditionText || '')) {
              collect(rule.cssRules);
            }
          } else if (atKind === 'supports') {
            if (
              supportsCondition(rule.conditionText || '', function (name: string, value: string) {
                return cssSupports(name, value);
              })
            ) {
              collect(rule.cssRules);
            }
          }
        }
      }
    }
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
  var value: DocumentRules = { rules: rules, matchable: matchable };
  DOC_RULES.set(document_, { key: key, value: value });
  return value;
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
    if (text && /@keyframes|animation\s*:|transition\s*:/i.test(String(text))) {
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

export function stylesheetItems(element: Element): StyleItem[] {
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
  var items: StyleItem[] = [];
  var animated =
    !S.SKIP_ANIMATED_LOOKUP &&
    typeof zipHost.__zipSvgAnimatedValue === 'function' &&
    elementHasAnimations(element);
  var rules = documentStylesheets(element).matchable;
  for (var index = 0; index < rules.length; index++) {
    var selectors = (rules[index] as { selectorText: string }).selectorText.split(',');
    var matched = false;
    for (var at = 0; at < selectors.length; at++) {
      var selector = selectors[at]!.trim();
      if (selector === '') continue;
      try {
        var selectorMatched = false;
        if (selector === ':root') {
          var ownerDoc = element.ownerDocument || globalThis.document;
          selectorMatched = !!(ownerDoc && ownerDoc.documentElement === element);
        } else if (/^\[[A-Za-z_:][A-Za-z0-9_:.-]*\]$/.test(selector)) {
          var attrSelectorName = selector.slice(1, -1);
          if (element.namespaceURI === SVG_NS) {
            selectorMatched = element.hasAttribute(attrSelectorName);
          } else {
            selectorMatched =
              element.hasAttribute(attrSelectorName) ||
              element.hasAttribute(attrSelectorName.toLowerCase());
          }
        } else if (/^[A-Za-z][A-Za-z0-9-]*$/.test(selector)) {
          if (element.namespaceURI === SVG_NS) {
            selectorMatched = String(element.localName || '') === selector;
          } else {
            selectorMatched =
              String(element.localName || '').toLowerCase() === selector.toLowerCase();
          }
        } else if (/^\.[A-Za-z_][A-Za-z0-9_-]*$/.test(selector)) {
          var classText = element.getAttribute('class');
          if (animated) {
            try {
              var animatedClass = zipHost.__zipSvgAnimatedValue(element, 'class');
              if (animatedClass !== null && animatedClass !== undefined)
                classText = String(animatedClass);
            } catch (error) {}
          }
          if (classText !== null && classText !== undefined) {
            var classTokens = String(classText).trim().split(/\s+/);
            selectorMatched = classTokens.indexOf(selector.slice(1)) !== -1;
          }
        } else {
          try {
            selectorMatched = typeof element.matches === 'function' && element.matches(selector);
          } catch (matchError) {
            selectorMatched = false;
          }
        }
        if (selectorMatched) {
          matched = true;
          break;
        }
      } catch (error) {}
    }
    if (!matched) continue;
    var declarations = (rules[index] as { declarations?: StyleItem[] }).declarations!;
    // A rule whose winning declaration for a property is `revert-rule` rolls
    // that property back to the value of the previous rule. Mark those
    // properties so none of this rule's declarations apply to them.
    var revertNames: Record<string, boolean> = Object.create(null);
    for (var rd = 0; rd < declarations.length; rd++) {
      var rdDecl = declarations[rd]!;
      delete revertNames[rdDecl.name];
      var rdValue = String(rdDecl.value);
      var rdResolved = /env\(/i.test(rdValue) ? resolveEnvFunctions(rdValue, globalThis) : rdValue;
      if (rdResolved !== null && rdResolved.trim().toLowerCase() === 'revert-rule') {
        revertNames[rdDecl.name] = true;
      }
    }
    for (var pos = 0; pos < declarations.length; pos++) {
      var ruleDecl = declarations[pos]!;
      if (revertNames[ruleDecl.name] === true) continue;
      var declValue = String(ruleDecl.value);
      if (/env\(/i.test(declValue)) {
        var declResolved = resolveEnvFunctions(declValue, globalThis);
        if (declResolved !== null && declResolved.trim().toLowerCase() === 'revert-rule') {
          continue;
        }
      }
      cascadePut(items, ruleDecl.name, ruleDecl.value, ruleDecl.important);
    }
  }
  if (S.COMPUTED_SCOPE_SHEET_ITEMS !== null) {
    S.COMPUTED_SCOPE_SHEET_ITEMS.set(element, items);
  }
  if (S.SNAPSHOT_SHEETS !== null) S.SNAPSHOT_SHEETS.set(element, items);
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
