import { host as zipHost } from 'zip:host';
import { S } from './state';
import type { StyleItem } from './computed-values-types';
import { setupComputedItems } from './computed-items-setup';
import { parentComputedValue } from './computed-items-lookup';
import { computedFor } from './computed-style';
import { applyBaseComputedValues } from './computed-items-base';
import { applyAppearanceValues } from './computed-items-appearance';
import { applyMathmlTextValues } from './computed-items-mathml';
import { applyLogicalSizes } from './computed-items-sizes';
import { applyAnimatedPropertyValues, applySvgValues } from './computed-items-svg';
import { finalizeComputedItems } from './computed-items-final';
import { applyTimelineComputedValues } from './timeline-props';
import { computedColorOf, computedFontSizeFor } from './computed-values';
import { namedColorToRgb, normalizeColor } from './normalize-color';
import { finalizeContentValues } from './content-values';
import { scrollButtonArgument } from './overflow-props';
import { finalizeListValues } from './list-values';
import { stylesheetItems } from './trees';
import { expandShorthandItems } from './shorthands';
import { evaluateLengthText } from './zoom-value';
import { fmtNum } from './normalize-length';
import { cascadePut, find } from './properties';

export function computedItemsInner(element: Element, pseudo: string): StyleItem[] {
  if (pseudo !== '') {
    if (pseudo.indexOf('::scroll-button(') === 0) {
      if (scrollButtonArgument(pseudo) === null) {
        return [{ name: 'width', value: '', important: false }];
      }
      return stylesheetItems(element, pseudo).slice();
    }
    if (pseudo === '::backdrop') {
      return [{ name: 'overlay', value: 'none', important: false }];
    }
    if (pseudo === '::before' || pseudo === '::after') {
      var pseudoItems = stylesheetItems(element, pseudo).slice();
      var hasContent = false;
      for (var pseudoIndex = 0; pseudoIndex < pseudoItems.length; pseudoIndex++) {
        if (pseudoItems[pseudoIndex]!.name === 'content') hasContent = true;
      }
      if (!hasContent) cascadePut(pseudoItems, 'content', 'none', false);
      if (typeof zipHost.__zipSvgAnimatedValue === 'function') {
        for (var animPseudoIndex = 0; animPseudoIndex < pseudoItems.length; animPseudoIndex++) {
          var animPseudoItem = pseudoItems[animPseudoIndex]!;
          try {
            var animPseudoRaw = (
              zipHost.__zipSvgAnimatedValue as unknown as (
                target: Element,
                property: string,
                pseudo: string,
              ) => string | null
            )(element, animPseudoItem.name, pseudo);
            if (
              animPseudoRaw !== null &&
              animPseudoRaw !== undefined &&
              String(animPseudoRaw).trim() !== '' &&
              !animPseudoItem.important
            ) {
              animPseudoItem.value = String(animPseudoRaw).trim();
            }
          } catch (error) {}
        }
      }
      var pseudoColor = find(pseudoItems, 'color');
      if (pseudoColor !== -1) {
        var rawColor = String(pseudoItems[pseudoColor]!.value).trim();
        var lowerColor = rawColor.toLowerCase();
        var colorValue = '';
        if (lowerColor === 'initial') colorValue = 'rgb(0, 0, 0)';
        else if (
          lowerColor === 'inherit' ||
          lowerColor === 'unset' ||
          lowerColor === 'revert' ||
          lowerColor === 'revert-layer' ||
          lowerColor === 'currentcolor'
        ) {
          colorValue = computedColorOf(element, 0);
        } else {
          var normalizedColor = normalizeColor(rawColor);
          if (normalizedColor !== null && normalizedColor !== 'currentcolor') {
            colorValue = namedColorToRgb(normalizedColor) ?? normalizedColor;
          }
        }
        if (colorValue !== '') pseudoItems[pseudoColor]!.value = colorValue;
      }
      return pseudoItems;
    }
    if (pseudo === '::marker') {
      var markerItems = stylesheetItems(element, pseudo).slice();
      var markerSupported: Record<string, boolean> = {
        font: true,
        'line-height': true,
        'white-space': true,
        color: true,
        'text-combine-upright': true,
        'unicode-bidi': true,
        direction: true,
        content: true,
        quotes: true,
        hyphens: true,
        'letter-spacing': true,
        'line-break': true,
        'overflow-wrap': true,
        'tab-size': true,
        'text-transform': true,
        'word-break': true,
        'word-spacing': true,
        'text-decoration-skip-ink': true,
        'text-shadow': true,
        cursor: true,
      };
      var markerFiltered: StyleItem[] = [];
      for (var markerIndex = 0; markerIndex < markerItems.length; markerIndex++) {
        var markerItem = markerItems[markerIndex]!;
        var markerName = markerItem.name;
        if (
          markerSupported[markerName] === true ||
          markerName.indexOf('font-') === 0 ||
          markerName.indexOf('animation') === 0 ||
          markerName.indexOf('transition') === 0 ||
          markerName.indexOf('text-emphasis') === 0
        ) {
          markerFiltered.push(markerItem);
        }
      }
      return markerFiltered;
    }
    if (pseudo === '::column') {
      var columnItems = stylesheetItems(element, pseudo).slice();
      expandShorthandItems(columnItems);
      var rootDocElement = element.ownerDocument ? element.ownerDocument.documentElement : null;
      var columnRootFontSize =
        rootDocElement === null || rootDocElement === undefined
          ? 16
          : computedFontSizeFor(rootDocElement);
      var columnFontSize = computedFontSizeFor(element);
      for (var columnIndex = 0; columnIndex < columnItems.length; columnIndex++) {
        var columnItem = columnItems[columnIndex]!;
        var columnValue = String(columnItem.value).trim();
        var columnValueLower = columnValue.toLowerCase();
        if (columnValueLower === 'inherit') {
          var inheritedColumnValue = computedFor(element, '').getPropertyValue(columnItem.name);
          if (inheritedColumnValue !== '') columnItem.value = inheritedColumnValue;
        }
        if (columnItem.name === 'font-size') {
          var columnPx = evaluateLengthText(
            columnValue,
            {
              fontSize: columnFontSize,
              rootFontSize: columnRootFontSize,
              lineHeight: columnFontSize * 1.2,
              rootLineHeight: columnRootFontSize * 1.2,
              viewport: {
                width: globalThis.innerWidth || 1024,
                height: globalThis.innerHeight || 768,
              },
            },
            element,
          );
          if (columnPx !== null && columnPx > 0) {
            columnFontSize = columnPx;
            columnItem.value = fmtNum(columnPx) + 'px';
          }
        }
      }
      finalizeComputedItems(element, columnItems, {
        fontSize: columnFontSize,
        rootFontSize: columnRootFontSize,
        lineHeight: columnFontSize * 1.2,
        rootLineHeight: columnRootFontSize * 1.2,
        viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
      });
      return columnItems;
    }
    return [];
  }
  var setup = setupComputedItems(element, function (name: string): string | null {
    return parentComputedValue(element, name);
  });
  var items = setup.items;
  var inline = setup.inline;
  var base = applyBaseComputedValues(element, items);
  var timelineFontSize = computedFontSizeFor(element);
  var timelineDoc = element.ownerDocument || null;
  var timelineRoot = timelineDoc ? timelineDoc.documentElement : null;
  var timelineRootFontSize =
    timelineRoot === null || timelineRoot === undefined ? 16 : computedFontSizeFor(timelineRoot);
  applyTimelineComputedValues(items, {
    fontSize: timelineFontSize,
    rootFontSize: timelineRootFontSize,
    viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
  });
  var appearance = applyAppearanceValues(element, items, base.dialogElement);
  applyMathmlTextValues(element, items, appearance.preFontSize, appearance.preRootFontSize);
  applyLogicalSizes(element, items, appearance.preFontSize, appearance.preRootFontSize);
  applyAnimatedPropertyValues(element, items);
  applySvgValues(
    element,
    items,
    inline,
    appearance.preFontSize,
    appearance.preRootFontSize,
    appearance.computedColor,
  );
  finalizeComputedItems(element, items, appearance.flexCtx);
  finalizeContentValues(items, appearance.flexCtx);
  finalizeListValues(items, appearance.flexCtx, element);
  if (S.SNAPSHOT_SHEETS !== null) S.SNAPSHOT_SHEETS.set(element, items);
  return items;
}
