import { host as zipHost } from 'zip:host';
import { COMPUTED, COMPUTED_ITEMS, RULE_DECLS, RULE_DECL_RULES, SVG_DEFS } from './state';
import { PROPERTIES, elementOf, find, parse, serialize, textOf } from './properties';
import { INITIAL_VALUES } from './css-initials';
import type { CSSStyleDeclaration } from './declaration';
import { isInheritedProperty } from './computed-keywords';
import { canonicalProperty, isShorthand, shorthandFromValues } from './shorthands';
import { textDecorationShorthandValue, textEmphasisShorthandValue } from './text-decoration';
import { computedCacheKey } from './computed-items-cache';
import { registeredPropertiesFor } from './trees';
import { computedItems } from './computed-items';
import { computedFor } from './computed-style';
import type { StyleItem } from './computed-values-types';

// Initial and inherited computed values of the writing modes properties when
// the element has no declaration for them.
var FALLBACK_NAMES: Record<string, boolean> = {
  'writing-mode': true,
  'text-orientation': true,
  'unicode-bidi': true,
  'text-combine-upright': true,
};

function fallbackElementItems(element: Element): StyleItem[] {
  var cached = COMPUTED_ITEMS.get(computedFor(element, ''));
  if (cached !== undefined) return cached.items;
  return computedItems(element, '');
}

export function computedFallbackValue(element: Element, name: string): string {
  var canonical = canonicalProperty(name);
  if (canonical !== name && !isShorthand(canonical)) {
    return computedFallbackValue(element, canonical);
  }
  if (isShorthand(canonical)) {
    var computedLonghand = function (longhand: string): string {
      var elementItems = fallbackElementItems(element);
      var longhandPosition = find(elementItems, longhand);
      if (longhandPosition !== -1) return String(elementItems[longhandPosition]!.value);
      return computedFallbackValue(element, longhand);
    };
    if (canonical === 'text-decoration') {
      return textDecorationShorthandValue(computedLonghand, true, computedLonghand('color'));
    }
    if (canonical === 'text-emphasis') return textEmphasisShorthandValue(computedLonghand, true);
    return shorthandFromValues(canonical, computedLonghand, true);
  }
  if (name.slice(0, 2) === '--') {
    var customRegistration = registeredPropertiesFor(element).get(name);
    if (customRegistration !== undefined && !customRegistration.inherits) {
      return customRegistration.initialComputed === null ? '' : customRegistration.initialComputed;
    }
    var customParent: Node | null =
      element.assignedSlot !== null && element.assignedSlot !== undefined
        ? element.assignedSlot
        : element.parentNode;
    if (customParent !== null && customParent !== undefined && customParent.nodeType === 11) {
      var customHost = (customParent as ShadowRoot).host;
      if (customHost !== null && customHost !== undefined) customParent = customHost;
    }
    if (customParent !== null && customParent !== undefined && customParent.nodeType === 1) {
      var parentCustomItems = itemsOf(computedFor(customParent as Element, ''));
      var parentCustomPosition = find(parentCustomItems, name);
      if (parentCustomPosition !== -1) {
        return String(parentCustomItems[parentCustomPosition]!.value);
      }
      var parentCustomValue = computedFallbackValue(customParent as Element, name);
      if (parentCustomValue !== '') return parentCustomValue;
    }
    if (customRegistration !== undefined) {
      return customRegistration.initialComputed === null ? '' : customRegistration.initialComputed;
    }
    return '';
  }
  var known =
    FALLBACK_NAMES[name] === true ||
    INITIAL_VALUES[name] !== undefined ||
    SVG_DEFS[name] !== undefined;
  if (!known) return '';
  var def = SVG_DEFS[name];
  var exclusiveInitial = INITIAL_VALUES[name];
  var inherited = isInheritedProperty(name);
  if (inherited || name === 'justify-items') {
    var parent: Node | null =
      element.assignedSlot !== null && element.assignedSlot !== undefined
        ? element.assignedSlot
        : element.parentNode;
    if (parent !== null && parent !== undefined && parent.nodeType === 11) {
      var host = (parent as ShadowRoot).host;
      if (host !== null && host !== undefined) parent = host;
    }
    if (parent !== null && parent !== undefined && parent.nodeType === 1) {
      var parentItems = itemsOf(computedFor(parent as Element, ''));
      var parentPosition = find(parentItems, name);
      var parentValue =
        parentPosition !== -1
          ? parentItems[parentPosition]!.value
          : computedFallbackValue(parent as Element, name);
      if (inherited || parentValue.trim().toLowerCase().startsWith('legacy')) {
        if (parentValue !== '') return parentValue;
      }
    }
  }
  if (exclusiveInitial !== undefined) return exclusiveInitial;
  if (def === undefined) return '';
  return def.initial;
}

export function listingItemsOf(target: CSSStyleDeclaration): StyleItem[] {
  var items = itemsOf(target);
  if (!COMPUTED.has(target)) return items;
  var seen: Record<string, boolean> = Object.create(null) as Record<string, boolean>;
  var result: StyleItem[] = items.slice();
  for (var itemIndex = 0; itemIndex < items.length; itemIndex++) {
    seen[items[itemIndex]!.name] = true;
  }
  for (var propertyIndex = 0; propertyIndex < PROPERTIES.length; propertyIndex++) {
    var propertyName = PROPERTIES[propertyIndex]!;
    if (seen[propertyName] === true) continue;
    if (isShorthand(propertyName) || canonicalProperty(propertyName) !== propertyName) continue;
    seen[propertyName] = true;
    result.push({ name: propertyName, value: '', important: false });
  }
  for (var svgName in SVG_DEFS) {
    if (seen[svgName] === true) continue;
    seen[svgName] = true;
    result.push({ name: svgName, value: '', important: false });
  }
  return result;
}

export function itemsOf(target: CSSStyleDeclaration): StyleItem[] {
  if (COMPUTED.has(target)) {
    var element = elementOf(target);
    var hostState = zipHost as unknown as {
      __zipInReadBase?: boolean;
      __zipReadBaseBatch?: { items?: Map<Element, StyleItem[]> };
    };
    var batch = hostState.__zipReadBaseBatch;
    if (batch !== undefined && hostState.__zipInReadBase === true) {
      if (batch.items === undefined) batch.items = new Map();
      var batchHit = batch.items.get(element);
      if (batchHit !== undefined) return batchHit;
      var batchKey = computedCacheKey(element);
      var batchCached = COMPUTED_ITEMS.get(target);
      var batchItems: StyleItem[];
      if (batchCached !== undefined && batchCached.key === batchKey) {
        batchItems = batchCached.items;
      } else {
        batchItems = computedItems(element, COMPUTED.get(target));
        COMPUTED_ITEMS.set(target, { key: batchKey, items: batchItems });
      }
      batch.items.set(element, batchItems);
      return batchItems;
    }
    var key = computedCacheKey(element);
    var cached = COMPUTED_ITEMS.get(target);
    if (cached !== undefined && cached.key === key) {
      return cached.items;
    }
    var items = computedItems(element, COMPUTED.get(target));
    COMPUTED_ITEMS.set(target, { key: key, items: items });
    return items;
  }
  var ruleItems = RULE_DECLS.get(target);
  if (ruleItems !== undefined) return ruleItems;
  return parse(textOf(elementOf(target)));
}

export function commit(target: CSSStyleDeclaration, items: StyleItem[]): void {
  // A computed declaration is read-only: a write does nothing.
  if (COMPUTED.has(target)) return;
  var stored = RULE_DECLS.get(target);
  if (stored !== undefined) {
    if (stored !== items) {
      stored.splice(0, stored.length);
      for (var index = 0; index < items.length; index++) stored.push(items[index]!);
    }
    var rule = RULE_DECL_RULES.get(target);
    var changed =
      typeof zipHost.__zipRuleDeclarationChanged === 'function'
        ? zipHost.__zipRuleDeclarationChanged
        : (globalThis as unknown as { __zipRuleDeclarationChanged?: (rule: object) => void })
            .__zipRuleDeclarationChanged;
    if (rule !== undefined && typeof changed === 'function') {
      changed(rule);
    }
    return;
  }
  var element = elementOf(target);
  var serialized = serialize(items);
  (zipHost as unknown as { __zipCSPBypassStyleAttribute: boolean }).__zipCSPBypassStyleAttribute =
    true;
  try {
    zipHost.__zipAttributeSet(element, 'style', serialized);
  } finally {
    (zipHost as unknown as { __zipCSPBypassStyleAttribute: boolean }).__zipCSPBypassStyleAttribute =
      false;
  }
  (element as unknown as { __zipCSSOMStyleAttr?: string }).__zipCSSOMStyleAttr = serialized;
}
