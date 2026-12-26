import { presentationalHints } from './mathml';
import { cascadePut, find, put } from './properties';
import { inlineItemsFor, stylesheetItems } from './trees';
import { resolveEnvFunctions, resolveVariableFunctions } from './env';
import { prepareDeclaration } from './declaration';
import { resolveCustomPropertyValue } from './custom-props';
import {
  expandMarginShorthand,
  initialComputedValue,
  isInheritedProperty,
} from './computed-keywords';
import { expandShorthandItems } from './shorthands';
import { textCombineUprightValue, textOrientationValue, writingModeValue } from './writing-modes';
import type { StyleItem } from './computed-values-types';

export function setupComputedItems(
  element: Element,
  parentValue: (name: string) => string | null,
): { items: StyleItem[]; inline: StyleItem[] } {
  var items: StyleItem[] = [];
  var hints = presentationalHints(element);
  for (var hint = 0; hint < hints.length; hint++) {
    put(items, hints[hint]![0], hints[hint]![1] as string, false);
  }
  var sheetItems = stylesheetItems(element);
  for (var sheet = 0; sheet < sheetItems.length; sheet++) {
    cascadePut(
      items,
      sheetItems[sheet]!.name,
      sheetItems[sheet]!.value,
      sheetItems[sheet]!.important,
    );
  }
  var inline = inlineItemsFor(element);
  for (var at = 0; at < inline.length; at++) {
    if (String(inline[at]!.value).trim().toLowerCase() === 'revert-rule') continue;
    cascadePut(items, inline[at]!.name, inline[at]!.value, inline[at]!.important);
  }
  for (var allIndex = items.length - 1; allIndex >= 0; allIndex--) {
    if (items[allIndex]!.name === 'all') items.splice(allIndex, 1);
  }
  // Resolve `env()` values from the viewport segments, then substitute
  // `var()` references from the custom properties declared on the element.
  // An env() without a value or fallback, or one whose fallback is invalid
  // for the property, is invalid at computed-value time and is dropped.
  for (var envIndex = 0; envIndex < items.length;) {
    var envItem = items[envIndex]!;
    if (!/env\(/i.test(envItem.value)) {
      envIndex++;
      continue;
    }
    var envResolved = resolveEnvFunctions(envItem.value, globalThis);
    if (envResolved === null) {
      items.splice(envIndex, 1);
      continue;
    }
    if (
      envItem.name.slice(0, 2) !== '--' &&
      (envResolved.trim() === '' || prepareDeclaration(envItem.name, envResolved, element) === null)
    ) {
      items.splice(envIndex, 1);
      continue;
    }
    envItem.value = envResolved;
    envIndex++;
  }
  var customValues: Record<string, string> = Object.create(null);
  var rawCustom: Record<string, string> = Object.create(null);
  var resolvedCustom: Record<string, string | null> = Object.create(null);
  var resolving: Record<string, boolean> = Object.create(null);
  for (var customIndex = 0; customIndex < items.length; customIndex++) {
    var customName = items[customIndex]!.name;
    if (customName.slice(0, 2) === '--') {
      rawCustom[customName] = String(items[customIndex]!.value);
    }
  }
  function resolveCustom(name: string): string | null {
    if (resolvedCustom[name] !== undefined) return resolvedCustom[name]!;
    if (resolving[name] === true) return null;
    if (rawCustom[name] === undefined) return null;
    resolving[name] = true;
    var result = resolveCustomPropertyValue(rawCustom[name]!, function (dep) {
      return resolveCustom(dep);
    });
    resolving[name] = false;
    resolvedCustom[name] = result;
    return result;
  }
  if (Object.keys(rawCustom).length > 0) {
    for (var varIndex = 0; varIndex < items.length;) {
      var varItem = items[varIndex]!;
      if (varItem.name.slice(0, 2) !== '--') {
        varIndex++;
        continue;
      }
      var resolvedVariable = resolveCustom(varItem.name);
      if (resolvedVariable === null || resolvedVariable.trim() === '') {
        items.splice(varIndex, 1);
        continue;
      }
      varItem.value = resolvedVariable;
      customValues[varItem.name] = resolvedVariable;
      varIndex++;
    }
    for (var varIndex2 = 0; varIndex2 < items.length;) {
      var varItem2 = items[varIndex2]!;
      if (varItem2.name.slice(0, 2) === '--' || !/var\(/i.test(varItem2.value)) {
        varIndex2++;
        continue;
      }
      var resolvedValue = resolveVariableFunctions(String(varItem2.value), function (name) {
        return customValues[name] === undefined ? null : customValues[name]!;
      });
      if (resolvedValue === null) {
        items.splice(varIndex2, 1);
        continue;
      }
      varItem2.value = resolvedValue;
      varIndex2++;
    }
  }
  expandMarginShorthand(items);
  expandShorthandItems(items);
  // Resolve the CSS-wide keywords on every declared property. `inherit` and
  // `unset` on an inherited property take the parent's computed value;
  // `initial`, `revert` and the other keywords take the initial value.
  for (var wideIndex = 0; wideIndex < items.length; wideIndex++) {
    var wideItem = items[wideIndex]!;
    var wideLower = String(wideItem.value).trim().toLowerCase();
    if (
      wideLower !== 'inherit' &&
      wideLower !== 'initial' &&
      wideLower !== 'unset' &&
      wideLower !== 'revert' &&
      wideLower !== 'revert-layer'
    ) {
      continue;
    }
    if (wideLower !== 'initial' && wideLower !== 'revert' && wideLower !== 'revert-layer') {
      if (wideLower === 'inherit' || isInheritedProperty(wideItem.name)) {
        var wideParent = parentValue(wideItem.name);
        if (
          wideParent !== null &&
          !/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(wideParent.trim())
        ) {
          wideItem.value = wideParent;
          continue;
        }
      }
    }
    wideItem.value = initialComputedValue(wideItem.name, wideLower);
  }
  // Canonicalize the writing modes keyword values that came from a stylesheet
  // or an inline attribute, and drop an invalid one so the property inherits
  // or falls back to its initial value.
  for (var wmIndex = 0; wmIndex < items.length;) {
    var wmItem = items[wmIndex]!;
    var wmName = wmItem.name;
    if (
      wmName === 'writing-mode' ||
      wmName === 'text-orientation' ||
      wmName === 'text-combine-upright'
    ) {
      var wmValue =
        wmName === 'writing-mode'
          ? writingModeValue(wmItem.value)
          : wmName === 'text-orientation'
            ? textOrientationValue(wmItem.value)
            : textCombineUprightValue(wmItem.value);
      if (wmValue === null) {
        items.splice(wmIndex, 1);
        continue;
      }
      wmItem.value = wmValue;
    }
    wmIndex++;
  }
  return { items: items, inline: inline };
}
