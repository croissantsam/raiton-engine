import { SVG_DEFS, SVG_NS } from './state';
import { host as zipHost } from 'zip:host';
import { animatedMayApply, svgBlockState } from '../animation-block';
import { find, put } from './properties';
import { normalizeLength } from './normalize-length';
import { computedSvgValue, specifiedSvgValue, svgViewportSize } from './computed-values';
import { elementHasAnimations } from './trees';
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
    var animatedRecord: Record<string, boolean> | null = null;
    if (
      elementHasAnimations(element) &&
      typeof (zipHost as unknown as { __zipElementAnimatedProperties?: unknown })
        .__zipElementAnimatedProperties === 'function'
    ) {
      try {
        animatedRecord = (
          zipHost as unknown as {
            __zipElementAnimatedProperties: (
              target: Element,
              names: string[] | null,
            ) => Record<string, boolean> | null;
          }
        ).__zipElementAnimatedProperties(element, null);
      } catch (error) {}
    }
    var seenAnimated: Record<string, boolean> = Object.create(null) as Record<string, boolean>;
    var candidateNames: string[] = [];
    if (animatedNames) {
      for (var an = 0; an < animatedNames.length; an++) {
        var named = animatedNames[an]!;
        if (seenAnimated[named] === true) continue;
        seenAnimated[named] = true;
        candidateNames.push(named);
      }
    }
    if (animatedRecord !== null) {
      for (var recordName in animatedRecord) {
        if (animatedRecord[recordName] !== true || seenAnimated[recordName] === true) continue;
        seenAnimated[recordName] = true;
        candidateNames.push(recordName);
      }
    }
    if (candidateNames.length > 0) {
      for (var an = 0; an < candidateNames.length; an++) {
        var animLoopName = candidateNames[an]!;
        if (
          (SVG_DEFS[animLoopName] !== undefined &&
            animLoopName !== 'width' &&
            animLoopName !== 'height') ||
          animLoopName === 'display' ||
          animLoopName === 'position' ||
          animLoopName === 'float'
        ) {
          continue;
        }
        try {
          var animLoopRaw = zipHost.__zipSvgAnimatedValue(element, animLoopName);
          if (
            animLoopRaw !== null &&
            animLoopRaw !== undefined &&
            String(animLoopRaw).trim() !== ''
          ) {
            var animExisting = find(items, animLoopName);
            if (animExisting !== -1 && items[animExisting]!.important) continue;
            if (animExisting !== -1) items.splice(animExisting, 1);
            items.push({
              name: animLoopName,
              value: String(animLoopRaw).trim(),
              important: false,
            });
          }
        } catch (error) {}
      }
      var logicalContext = (
        zipHost as unknown as {
          __zipAnimationLogicalContext?: { writingMode?: string };
        }
      ).__zipAnimationLogicalContext;
      var logicalMode = logicalContext ? String(logicalContext.writingMode || '') : '';
      if (
        logicalMode === 'vertical-rl' ||
        logicalMode === 'vertical-lr' ||
        logicalMode === 'sideways-rl' ||
        logicalMode === 'sideways-lr'
      ) {
        var widthPosition = find(items, 'width');
        var heightPosition = find(items, 'height');
        var heightValue =
          heightPosition === -1 ? 'auto' : String(items[heightPosition]!.value).trim().toLowerCase();
        if (
          widthPosition !== -1 &&
          String(items[widthPosition]!.value).trim().toLowerCase() !== 'auto' &&
          (heightPosition === -1 || heightValue === 'auto')
        ) {
          put(items, 'height', '0px', false);
        }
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
      var animatedRaw = null;
      if (!isSvgElement) {
        if (
          propertyName === 'width' ||
          propertyName === 'height' ||
          propertyName === 'transform' ||
          propertyName === 'letter-spacing' ||
          propertyName === 'inline-size'
        )
          continue;
        if (animatedMayApply(propertyName!, animatedPropertiesKnown, animatedProperties)) {
          try {
            animatedRaw = zipHost.__zipSvgAnimatedValue(element, propertyName);
          } catch (error) {}
        }
        if (
          find(items, propertyName!) === -1 &&
          (animatedRaw === null || animatedRaw === undefined)
        )
          continue;
      }
      var currentPosition = find(items, propertyName!);
      var specified =
        !isSvgElement && animatedRaw !== null && animatedRaw !== undefined
          ? String(animatedRaw)
          : !isSvgElement && currentPosition !== -1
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
