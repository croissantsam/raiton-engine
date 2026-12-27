import { SVG_DEFS, SVG_NS } from './state';
import { host as zipHost } from 'zip:host';
import { animatedMayApply, svgBlockState } from '../animation-block';
import { find, put } from './properties';
import { normalizeLength } from './normalize-length';
import { computedSvgValue, specifiedSvgValue, svgViewportSize } from './computed-values';
import { elementHasAnimations } from './trees';
import { initialAnimatedValue } from './computed-items-cache';
import type { StyleItem } from './computed-values-types';

export function applyAnimatedPropertyValues(element: Element, items: StyleItem[]): void {
  if (
    element.namespaceURI !== SVG_NS &&
    typeof zipHost.__zipSvgAnimatedValue === 'function' &&
    typeof (zipHost as unknown as { __zipAnimatedPropertyNames?: unknown })
      .__zipAnimatedPropertyNames === 'function'
  ) {
    var animatedNames = (
      zipHost as unknown as { __zipAnimatedPropertyNames: (target: Element) => string[] }
    ).__zipAnimatedPropertyNames(element);
    if (animatedNames && animatedNames.length > 0) {
      for (var an = 0; an < animatedNames.length; an++) {
        var animLoopName = animatedNames[an]!;
        if (
          SVG_DEFS[animLoopName] !== undefined ||
          animLoopName === 'display' ||
          animLoopName === 'position' ||
          animLoopName === 'float'
        ) {
          continue;
        }
        var animExisting = find(items, animLoopName);
        if (animExisting === -1) {
          var animInitial = initialAnimatedValue(animLoopName);
          if (animInitial !== null) put(items, animLoopName, animInitial, false);
          animExisting = find(items, animLoopName);
        }
        try {
          var animLoopRaw = zipHost.__zipSvgAnimatedValue(element, animLoopName);
          if (
            animLoopRaw !== null &&
            animLoopRaw !== undefined &&
            String(animLoopRaw).trim() !== ''
          ) {
            if (animExisting === -1 || !items[animExisting]!.important) {
              put(items, animLoopName, String(animLoopRaw).trim(), false);
            }
          }
        } catch (error) {}
      }
    }
  }
}

export function applySvgValues(
  element: Element,
  items: StyleItem[],
  inline: StyleItem[],
  preFontSize: number,
  preRootFontSize: number,
  computedColor: string,
): void {
  var svgAnimated = svgBlockState(element, inline, SVG_DEFS, elementHasAnimations);
  var needsSvgBlock = svgAnimated.needs;
  var animatedProperties = svgAnimated.properties;
  var animatedPropertiesKnown = svgAnimated.known;
  if (needsSvgBlock) {
    var fontSize = preFontSize;
    var viewport = svgViewportSize(element);
    var displayPosition = find(items, 'display');
    var displayValue: string = displayPosition === -1 ? '' : items[displayPosition]!.value;
    var ctx = {
      fontSize: fontSize,
      rootFontSize: preRootFontSize,
      viewport: viewport,
      resolvePercent: displayValue !== 'none' && displayValue !== 'contents',
    };
    var svgNames = Object.keys(SVG_DEFS);
    var isSvgElement = element.namespaceURI === SVG_NS;
    for (var svgIndex = 0; svgIndex < svgNames.length; svgIndex++) {
      var propertyName = svgNames[svgIndex];
      if (propertyName === 'marker') continue;
      if (!isSvgElement) {
        if (
          propertyName === 'width' ||
          propertyName === 'height' ||
          propertyName === 'transform' ||
          propertyName === 'letter-spacing' ||
          propertyName === 'inline-size'
        )
          continue;
        var inlinePosition = find(items, propertyName!);
        if (inlinePosition === -1) {
          if (!animatedMayApply(propertyName!, animatedPropertiesKnown, animatedProperties)) {
            continue;
          }
          var animatedRaw = null;
          try {
            animatedRaw = zipHost.__zipSvgAnimatedValue(element, propertyName);
          } catch (error) {}
          if (animatedRaw === null || animatedRaw === undefined) {
            continue;
          }
        }
      }
      var currentPosition = find(items, propertyName!);
      var specified =
        !isSvgElement && currentPosition !== -1
          ? String(items[currentPosition]!.value)
          : specifiedSvgValue(element, propertyName!, 0);
      var value = computedSvgValue(propertyName!, specified, element, ctx, computedColor);
      put(items, propertyName!, value, false);
    }
    var indentPosition = find(items, 'text-indent');
    if (indentPosition !== -1) {
      var indentValue = normalizeLength(
        { kind: 'length', initial: '0px' },
        items[indentPosition]!.value,
        'computed',
        ctx,
      );
      if (indentValue !== null) items[indentPosition]!.value = indentValue;
    }
    var markerStart = find(items, 'marker-start');
    var markerMid = find(items, 'marker-mid');
    var markerEnd = find(items, 'marker-end');
    var markerValue = '';
    if (
      markerStart !== -1 &&
      markerMid !== -1 &&
      markerEnd !== -1 &&
      items[markerStart]!.value === items[markerMid]!.value &&
      items[markerStart]!.value === items[markerEnd]!.value
    ) {
      markerValue = items[markerStart]!.value;
    }
    put(items, 'marker', markerValue, false);
  }
}
