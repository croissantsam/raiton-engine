import { host as zipHost } from 'zip:host';
import { S } from './state';
import type { StyleItem } from './computed-values-types';
import { setupComputedItems } from './computed-items-setup';
import { parentComputedValue } from './computed-items-lookup';
import { computedFor } from './computed-style';
import { applyBaseComputedValues } from './computed-items-base';
import {
  applyAppearanceValues,
  controlCursor,
  controlTag,
  controlType,
  putDefault,
} from './computed-items-appearance';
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
import { cascadePut, find, put } from './properties';

interface MarkerTransition {
  property: string;
  from: string;
  to: string;
  start: number;
  duration: number;
  delay: number;
  easing: string;
}

interface MarkerTransitionState {
  values: Record<string, string>;
  active: MarkerTransition[];
}

var MARKER_TRANSITIONS = new WeakMap<Element, MarkerTransitionState>();

function markerItemText(items: StyleItem[], name: string): string {
  var position = find(items, name);
  return position === -1 ? '' : String(items[position]!.value).trim();
}

function markerTimeMs(text: string): number {
  var match = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(ms|s)$/i.exec(text.trim());
  if (match === null) return 0;
  var value = Number(match[1]);
  return match[2]!.toLowerCase() === 's' ? value * 1000 : value;
}

function markerTransitionSpec(
  items: StyleItem[],
): Array<{ property: string; duration: number; delay: number; easing: string }> {
  var properties = markerItemText(items, 'transition-property');
  var durations = markerItemText(items, 'transition-duration');
  var delays = markerItemText(items, 'transition-delay');
  var easings = markerItemText(items, 'transition-timing-function');
  var shorthand = markerItemText(items, 'transition');
  if (properties === '' && shorthand !== '') {
    var parts = shorthand.split(',');
    var specs: Array<{ property: string; duration: number; delay: number; easing: string }> = [];
    for (var pi = 0; pi < parts.length; pi++) {
      var tokens = parts[pi]!.trim().split(/\s+/);
      var spec = { property: 'all', duration: 0, delay: 0, easing: 'ease' };
      var times = 0;
      for (var ti = 0; ti < tokens.length; ti++) {
        var token = tokens[ti]!;
        if (/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/i.test(token)) {
          if (times === 0) spec.duration = markerTimeMs(token);
          else spec.delay = markerTimeMs(token);
          times++;
        } else if (/linear|ease|cubic-bezier|steps/.test(token)) {
          spec.easing = token;
        } else if (token !== '') {
          spec.property = token.toLowerCase();
        }
      }
      specs.push(spec);
    }
    return specs;
  }
  if (properties === '') return [];
  var propertyList = properties.split(',');
  var durationList = durations === '' ? [] : durations.split(',');
  var delayList = delays === '' ? [] : delays.split(',');
  var easingList = easings === '' ? [] : easings.split(',');
  var result: Array<{ property: string; duration: number; delay: number; easing: string }> = [];
  for (var index = 0; index < propertyList.length; index++) {
    var propertyName = propertyList[index]!.trim().toLowerCase();
    if (propertyName === '' || propertyName === 'none') continue;
    result.push({
      property: propertyName,
      duration:
        durationList.length > 0
          ? markerTimeMs(durationList[index % durationList.length]!.trim())
          : 0,
      delay: delayList.length > 0 ? markerTimeMs(delayList[index % delayList.length]!.trim()) : 0,
      easing: easingList.length > 0 ? easingList[index % easingList.length]!.trim() : 'ease',
    });
  }
  return result;
}

function markerTransitionQuoted(name: string, value: string): string {
  if (name !== 'content' && name !== 'font-feature-settings') return value;
  var trimmed = value.trim();
  var match = /^'([\s\S]*)'$/.exec(trimmed);
  if (match === null) return value;
  return JSON.stringify(match[1]!.replace(/\\'/g, "'"));
}

function applyMarkerTransitions(element: Element, items: StyleItem[]): void {
  var specs = markerTransitionSpec(items);
  var state = MARKER_TRANSITIONS.get(element);
  if (state === undefined) {
    state = { values: Object.create(null) as Record<string, string>, active: [] };
    MARKER_TRANSITIONS.set(element, state);
  }
  var current: Record<string, string> = Object.create(null) as Record<string, string>;
  for (var index = 0; index < items.length; index++) {
    var item = items[index]!;
    if (item.name.indexOf('transition') === 0 || item.name.indexOf('animation') === 0) continue;
    current[item.name] = String(item.value).trim();
  }
  var names: Record<string, boolean> = Object.create(null) as Record<string, boolean>;
  for (var name in current) names[name] = true;
  for (var oldName in state.values) names[oldName] = true;
  for (var candidate in names) {
    var nextValue = current[candidate] ?? '';
    var previousValue = state.values[candidate];
    if (previousValue === undefined) {
      state.values[candidate] = nextValue;
      continue;
    }
    if (previousValue === nextValue || previousValue === '' || nextValue === '') {
      state.values[candidate] = nextValue;
      continue;
    }
    state.values[candidate] = nextValue;
    for (var si = specs.length - 1; si >= 0; si--) {
      var spec = specs[si]!;
      if (spec.property !== 'all' && spec.property !== candidate) continue;
      if (spec.duration <= 0) break;
      state.active = state.active.filter(function (record) {
        return record.property !== candidate;
      });
      state.active.push({
        property: candidate,
        from: previousValue,
        to: nextValue,
        start: Date.now(),
        duration: spec.duration,
        delay: spec.delay,
        easing: spec.easing,
      });
      break;
    }
  }
  var helpers = (
    zipHost as unknown as {
      __zipAnimationHelpers?: {
        parseEasing?: (text: string) => (progress: number) => number;
        interpolateValues?: (from: string, to: string, progress: number, prop: string) => string;
      };
    }
  ).__zipAnimationHelpers;
  if (helpers === undefined || typeof helpers.interpolateValues !== 'function') return;
  var now = Date.now();
  for (var ai = 0; ai < state.active.length; ai++) {
    var record = state.active[ai]!;
    var elapsed = now - record.start;
    var fraction = (elapsed - record.delay) / record.duration;
    if (fraction < 0) fraction = 0;
    if (fraction > 1) fraction = 1;
    var progress = fraction;
    if (typeof helpers.parseEasing === 'function') {
      try {
        progress = helpers.parseEasing(record.easing)(fraction);
      } catch (error) {}
    }
    var sampled = helpers.interpolateValues(record.from, record.to, progress, record.property);
    put(items, record.property, markerTransitionQuoted(record.property, sampled), false);
  }
}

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
        'white-space-collapse': true,
        'text-wrap-mode': true,
        'white-space-trim': true,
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
      var markerAllowed = function (markerName: string): boolean {
        return (
          markerSupported[markerName] === true ||
          markerName.indexOf('font-') === 0 ||
          markerName.indexOf('animation') === 0 ||
          markerName.indexOf('transition') === 0 ||
          markerName.indexOf('text-emphasis') === 0
        );
      };
      var markerFiltered: StyleItem[] = [];
      for (var markerIndex = 0; markerIndex < markerItems.length; markerIndex++) {
        var markerItem = markerItems[markerIndex]!;
        var markerName = markerItem.name;
        if (markerAllowed(markerName)) {
          markerFiltered.push(markerItem);
        }
      }
      applyMarkerTransitions(element, markerFiltered);
      var markerSvgHook = (zipHost as unknown as { __zipSvgAnimatedValue?: unknown })
        .__zipSvgAnimatedValue;
      if (typeof markerSvgHook === 'function') {
        var markerHook = markerSvgHook as unknown as (
          target: Element,
          property: string,
          pseudo: string,
        ) => string | null;
        var markerAnimatedRecord: Record<string, boolean> = Object.create(null) as Record<
          string,
          boolean
        >;
        try {
          markerHook(element, 'color', pseudo);
          var markerRecordHook = (
            zipHost as unknown as { __zipElementAnimatedProperties?: unknown }
          ).__zipElementAnimatedProperties;
          if (typeof markerRecordHook === 'function') {
            var markerRecord = (
              markerRecordHook as unknown as (
                target: Element,
                names: string[] | null,
              ) => Record<string, boolean> | null
            )(element, null);
            if (markerRecord !== null) {
              for (var recordName in markerRecord) {
                if (markerRecord[recordName] === true) markerAnimatedRecord[recordName] = true;
              }
            }
          }
        } catch (error) {}
        for (var markerAnimName in markerAnimatedRecord) {
          if (!markerAllowed(markerAnimName)) continue;
          if (
            markerAnimName === 'direction' ||
            markerAnimName === 'unicode-bidi' ||
            markerAnimName === 'text-combine-upright'
          ) {
            continue;
          }
          try {
            var markerAnimRaw = markerHook(element, markerAnimName, pseudo);
            if (
              markerAnimRaw === null ||
              markerAnimRaw === undefined ||
              String(markerAnimRaw).trim() === ''
            ) {
              continue;
            }
            var markerExisting = find(markerFiltered, markerAnimName);
            if (markerExisting === -1) {
              put(markerFiltered, markerAnimName, String(markerAnimRaw).trim(), false);
            } else if (!markerFiltered[markerExisting]!.important) {
              markerFiltered[markerExisting]!.value = String(markerAnimRaw).trim();
            }
          } catch (error) {}
        }
      }
      return markerFiltered;
    }
    if (pseudo === '::checkmark') {
      var checkmarkItems = stylesheetItems(element, pseudo).slice();
      expandShorthandItems(checkmarkItems);
      for (var checkmarkAllIndex = checkmarkItems.length - 1; checkmarkAllIndex >= 0; checkmarkAllIndex--) {
        if (checkmarkItems[checkmarkAllIndex]!.name === 'all') {
          checkmarkItems.splice(checkmarkAllIndex, 1);
        }
      }
      if (typeof zipHost.__zipSvgAnimatedValue === 'function') {
        try {
          var checkmarkAnimatedColor = (
            zipHost.__zipSvgAnimatedValue as unknown as (
              target: Element,
              property: string,
              pseudo: string,
            ) => string | null
          )(element, 'color', pseudo);
          if (
            checkmarkAnimatedColor !== null &&
            checkmarkAnimatedColor !== undefined &&
            String(checkmarkAnimatedColor).trim() !== ''
          ) {
            var checkmarkColorPosition = find(checkmarkItems, 'color');
            if (checkmarkColorPosition === -1) {
              put(checkmarkItems, 'color', String(checkmarkAnimatedColor).trim(), false);
            } else if (!checkmarkItems[checkmarkColorPosition]!.important) {
              checkmarkItems[checkmarkColorPosition]!.value = String(checkmarkAnimatedColor).trim();
            }
          }
        } catch (error) {}
      }
      return checkmarkItems;
    }
    if (pseudo === '::file-selector-button' || pseudo === '::picker(select)') {
      var controlItems = stylesheetItems(element, pseudo).slice();
      expandShorthandItems(controlItems);
      var controlOriginAppearance =
        controlTag(element) === 'input'
          ? computedFor(element, '').getPropertyValue('appearance')
          : '';
      if (pseudo === '::file-selector-button') {
        if (String(controlOriginAppearance).trim().toLowerCase() === 'base') {
          var controlTagName = controlTag(element);
          var controlTypeName = controlType(element);
          putDefault(controlItems, 'display', 'inline-flex');
          putDefault(controlItems, 'box-sizing', 'border-box');
          putDefault(controlItems, 'background-color', 'rgba(0, 0, 0, 0)');
          var buttonSides = ['top', 'right', 'bottom', 'left'];
          for (var buttonSideIndex = 0; buttonSideIndex < buttonSides.length; buttonSideIndex++) {
            var buttonSide = buttonSides[buttonSideIndex]!;
            putDefault(controlItems, 'border-' + buttonSide + '-width', '1px');
            putDefault(controlItems, 'border-' + buttonSide + '-style', 'solid');
            putDefault(controlItems, 'border-' + buttonSide + '-color', 'currentcolor');
          }
          putDefault(controlItems, 'border-top-left-radius', '0.5em');
          putDefault(controlItems, 'border-top-right-radius', '0.5em');
          putDefault(controlItems, 'border-bottom-right-radius', '0.5em');
          putDefault(controlItems, 'border-bottom-left-radius', '0.5em');
          putDefault(controlItems, 'padding-block-start', '0.25em');
          putDefault(controlItems, 'padding-block-end', '0.25em');
          putDefault(controlItems, 'padding-inline-start', '0.5em');
          putDefault(controlItems, 'padding-inline-end', '0.5em');
          putDefault(controlItems, 'cursor', controlCursor(element, controlTagName, controlTypeName));
        }
        var controlFontSize = computedFontSizeFor(element);
        var controlDocRoot = element.ownerDocument ? element.ownerDocument.documentElement : null;
        var controlRootFontSize =
          controlDocRoot === null || controlDocRoot === undefined
            ? 16
            : computedFontSizeFor(controlDocRoot);
        finalizeComputedItems(element, controlItems, {
          fontSize: controlFontSize,
          rootFontSize: controlRootFontSize,
          lineHeight: controlFontSize * 1.2,
          rootLineHeight: controlRootFontSize * 1.2,
          viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
        });
        return controlItems;
      }
      putDefault(
        controlItems,
        'cursor',
        controlCursor(element, controlTag(element), controlType(element)),
      );
      return controlItems;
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
  var sampleHost = zipHost as unknown as {
    __zipAnimationSampleTime?: number;
    __zipAnimationLogicalContext?: { writingMode: string; direction: string };
  };
  var previousSampleTime = sampleHost.__zipAnimationSampleTime;
  var previousLogicalContext = sampleHost.__zipAnimationLogicalContext;
  var writingPosition = find(items, 'writing-mode');
  var directionPosition = find(items, 'direction');
  sampleHost.__zipAnimationSampleTime = Date.now();
  sampleHost.__zipAnimationLogicalContext = {
    writingMode:
      writingPosition === -1
        ? 'horizontal-tb'
        : String(items[writingPosition]!.value).trim().toLowerCase(),
    direction:
      directionPosition === -1
        ? 'ltr'
        : String(items[directionPosition]!.value).trim().toLowerCase(),
  };
  try {
    applyAnimatedPropertyValues(element, items);
    applySvgValues(
      element,
      items,
      inline,
      appearance.preFontSize,
      appearance.preRootFontSize,
      appearance.computedColor,
    );
  } finally {
    sampleHost.__zipAnimationSampleTime = previousSampleTime;
    sampleHost.__zipAnimationLogicalContext = previousLogicalContext;
  }
  finalizeComputedItems(element, items, appearance.flexCtx);
  finalizeContentValues(items, appearance.flexCtx);
  finalizeListValues(items, appearance.flexCtx, element);
  if (S.SNAPSHOT_SHEETS !== null) S.SNAPSHOT_SHEETS.set(element, items);
  return items;
}
