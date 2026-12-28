import { S, SVG_NS } from './state';
import { host as zipHost } from 'zip:host';
import { absolutizeCssUrls } from './computed-values';
import { find } from './properties';
import { containingBlockWidthForElement } from './trees';
import { computeContainValue } from './contain-values';
import { computeDisplayValue } from './display-values';
import { finalizeOverflowProperties } from './overflow-props';
import {
  computeBorderShapeValue,
  computeClipPathValue,
  computeClipValue,
  computeShapeImageThresholdValue,
  computeShapeOutsideValue,
} from './shapes-values';
import { computeBorderValue, finalizeBorderValues } from './border-values';
import { computeTextShadow } from './text-shadow';
import { computeTextDecorationValue } from './text-decoration';
import { computeUiValue } from './ui-props';
import { computeImageValue } from './image-values';
import { computeBorderSpacing } from './border-spacing';
import { computeContainIntrinsic } from './contain-intrinsic';
import { computeVerticalAlignValue } from './inline-values';
import { computeSizeValue, isSizingComputedProperty } from './sizing-values';
import { calcExpression } from './normalize-length';
import { splitValueTokens } from './env';
import { parseTransformList } from './normalize-svg';
import {
  computeOrigin,
  computePerspective,
  computeRotate,
  computeScale,
} from './transform-props';
import { fmtComputedNumber, fmtNum, normalizeLength, numericToken } from './normalize-length';
import { normalizeEasing } from './easing';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import {
  evaluateAngleDegrees,
  evaluateFlexNumber,
  evaluateLengthText,
  evaluateMathNumberText,
  evaluateResolutionDpi,
  evaluateTimeSeconds,
} from './zoom-value';
import { WIDE_COMPUTED_LOWER } from './computed-items-helpers';
import type { StyleItem } from './computed-values-types';
import { computeDynamicRangeLimit } from './dynamic-range';
import { finalizeTextProperties } from './text-props';
import { finalizeFontProperties } from './font-props';
import { finalizeMaskValues } from './mask-values';
import { finalizeScrollSnapValues } from './scroll-snap-values';
import { computeBackgroundImageValue } from './gradient-values';
import { finalizeGapRuleValues } from './gap-values';
import { finalizeLogicalValues } from './logical-values';
import { finalizeBackgroundValues } from './background-values';

var CQ_LENGTH_PROPERTIES: Record<string, boolean> = {
  'padding-top': true,
  'padding-right': true,
  'padding-bottom': true,
  'padding-left': true,
  'padding-inline-start': true,
  'padding-inline-end': true,
  'padding-block-start': true,
  'padding-block-end': true,
  'margin-top': true,
  'margin-right': true,
  'margin-bottom': true,
  'margin-left': true,
  'margin-inline-start': true,
  'margin-inline-end': true,
  'margin-block-start': true,
  'margin-block-end': true,
  top: true,
  right: true,
  bottom: true,
  left: true,
  'inset-block-start': true,
  'inset-block-end': true,
  'inset-inline-start': true,
  'inset-inline-end': true,
  width: true,
  height: true,
  'min-width': true,
  'min-height': true,
  'max-width': true,
  'max-height': true,
  'inline-size': true,
  'block-size': true,
  'min-inline-size': true,
  'min-block-size': true,
  'max-inline-size': true,
  'max-block-size': true,
  'border-top-width': true,
  'border-right-width': true,
  'border-bottom-width': true,
  'border-left-width': true,
  'border-inline-start-width': true,
  'border-inline-end-width': true,
  'border-block-start-width': true,
  'border-block-end-width': true,
  'border-top-left-radius': true,
  'border-top-right-radius': true,
  'border-bottom-left-radius': true,
  'border-bottom-right-radius': true,
  'outline-width': true,
  'outline-offset': true,
  'column-width': true,
  'column-rule-width': true,
  'row-gap': true,
  'column-gap': true,
  gap: true,
  'flex-basis': true,
  'text-indent': true,
  'letter-spacing': true,
  'word-spacing': true,
  'text-underline-offset': true,
  'text-decoration-thickness': true,
};

export function finalizeComputedItems(
  element: Element,
  items: StyleItem[],
  flexCtx: {
    fontSize: number;
    rootFontSize: number;
    lineHeight: number;
    rootLineHeight: number;
    viewport: { width: number; height: number };
  },
): void {
  for (var cqIndex = 0; cqIndex < items.length; cqIndex++) {
    var cqItem = items[cqIndex]!;
    if (CQ_LENGTH_PROPERTIES[cqItem.name] !== true) continue;
    if (!/cq(?:w|h|i|b|min|max)(?![a-z-])/i.test(cqItem.value)) continue;
    var cqPx = evaluateLengthText(cqItem.value, flexCtx, element);
    if (cqPx !== null) cqItem.value = fmtComputedNumber(cqPx) + 'px';
  }
  var boxWidth = containingBlockWidthForElement(element);
  var boxNames = [
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'margin-block-start',
    'margin-block-end',
    'margin-inline-start',
    'margin-inline-end',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'padding-block-start',
    'padding-block-end',
    'padding-inline-start',
    'padding-inline-end',
  ];
  for (var boxIndex = 0; boxIndex < boxNames.length; boxIndex++) {
    var boxName = boxNames[boxIndex]!;
    var boxPosition = find(items, boxName);
    if (boxPosition === -1) continue;
    var boxRaw = String(items[boxPosition]!.value).trim();
    var boxLower = boxRaw.toLowerCase();
    if (boxLower === 'auto' || WIDE_COMPUTED_LOWER[boxLower] === true) continue;
    if (/var\(|env\(|attr\(/i.test(boxLower)) continue;
    var boxInner =
      boxLower.slice(0, 5) === 'calc(' && boxRaw.charAt(boxRaw.length - 1) === ')'
        ? boxRaw.slice(5, -1)
        : boxRaw;
    var boxCalc = calcExpression(boxInner, true, flexCtx);
    if (boxCalc === null || !boxCalc.length) continue;
    var boxPx = boxCalc.px! + (boxCalc.pct! * boxWidth) / 100;
    if (boxName.indexOf('padding-') === 0 && boxPx < 0) boxPx = 0;
    items[boxPosition]!.value = fmtComputedNumber(boxPx) + 'px';
  }
  for (var sizeIndex = 0; sizeIndex < items.length; sizeIndex++) {
    var sizeItem = items[sizeIndex]!;
    if (!isSizingComputedProperty(sizeItem.name)) continue;
    var sizeComputed = computeSizeValue(String(sizeItem.value), flexCtx);
    if (sizeComputed !== null) sizeItem.value = sizeComputed;
  }
  finalizeMaskValues(items, flexCtx, element);
  finalizeScrollSnapValues(items, flexCtx, element);
  finalizeGapRuleValues(items, flexCtx, element);
  finalizeTextProperties(items, flexCtx, element);
  finalizeFontProperties(items, flexCtx, element);
  finalizeOverflowProperties(items, flexCtx, element);
  finalizeLogicalValues(items, flexCtx, element);
  finalizeBorderValues(items, flexCtx, element);
  finalizeBackgroundValues(items, flexCtx, element);
  var columnLengthNames = ['column-width', 'column-height'];
  for (var clIndex = 0; clIndex < columnLengthNames.length; clIndex++) {
    var clName = columnLengthNames[clIndex]!;
    var clPosition = find(items, clName);
    if (clPosition === -1) continue;
    var clRaw = String(items[clPosition]!.value).trim();
    var clLower = clRaw.toLowerCase();
    if (WIDE_COMPUTED_LOWER[clLower] === true) continue;
    if (
      clName === 'column-rule-width' &&
      (clLower === 'thin' || clLower === 'medium' || clLower === 'thick')
    )
      continue;
    var clIsWidth = clName === 'column-rule-width';
    var clComputed = normalizeLength(
      {
        kind: 'length',
        initial: clIsWidth ? 'medium' : 'auto',
        allowAuto: !clIsWidth,
        allowPercent: false,
        allowUnitlessZero: true,
        nonneg: true,
      },
      clRaw,
      'computed',
      flexCtx,
    );
    if (clComputed !== null) items[clPosition]!.value = clComputed;
  }
  var displayPosition = find(items, 'display');
  if (displayPosition !== -1) {
    var blockified = false;
    var positionPosition = find(items, 'position');
    if (positionPosition !== -1) {
      var positionValue = String(items[positionPosition]!.value).trim().toLowerCase();
      if (positionValue === 'absolute' || positionValue === 'fixed') blockified = true;
    }
    var floatPosition = find(items, 'float');
    if (floatPosition !== -1) {
      var floatValue = String(items[floatPosition]!.value).trim().toLowerCase();
      if (floatValue === 'left' || floatValue === 'right') blockified = true;
    }
    items[displayPosition]!.value = computeDisplayValue(
      String(items[displayPosition]!.value),
      blockified,
    );
  }
  var containPosition = find(items, 'contain');
  if (containPosition !== -1) {
    items[containPosition]!.value = computeContainValue(String(items[containPosition]!.value));
  }
  var shapeImageThresholdPosition = find(items, 'shape-image-threshold');
  if (shapeImageThresholdPosition !== -1) {
    items[shapeImageThresholdPosition]!.value = computeShapeImageThresholdValue(
      String(items[shapeImageThresholdPosition]!.value),
    );
  }
  var clipPosition = find(items, 'clip');
  if (clipPosition !== -1) {
    items[clipPosition]!.value = computeClipValue(
      String(items[clipPosition]!.value),
      flexCtx,
      element,
    );
  }
  var clipPathPosition = find(items, 'clip-path');
  if (clipPathPosition !== -1) {
    items[clipPathPosition]!.value = computeClipPathValue(
      String(items[clipPathPosition]!.value),
      flexCtx,
      element,
    );
  }
  var shapeOutsidePosition = find(items, 'shape-outside');
  if (shapeOutsidePosition !== -1) {
    items[shapeOutsidePosition]!.value = computeShapeOutsideValue(
      String(items[shapeOutsidePosition]!.value),
      flexCtx,
      element,
    );
  }
  var borderShapePosition = find(items, 'border-shape');
  if (borderShapePosition !== -1) {
    items[borderShapePosition]!.value = computeBorderShapeValue(
      String(items[borderShapePosition]!.value),
      flexCtx,
      element,
    );
  }
  var borderValueNames = [
    'border-clip',
    'border-top-radius',
    'border-right-radius',
    'border-bottom-radius',
    'border-left-radius',
    'border-block-start-radius',
    'border-block-end-radius',
    'border-inline-start-radius',
    'border-inline-end-radius',
    'box-shadow-blur',
    'box-shadow-color',
    'box-shadow-offset',
    'box-shadow-position',
    'box-shadow-spread',
  ];
  for (var bvIndex = 0; bvIndex < borderValueNames.length; bvIndex++) {
    var bvName = borderValueNames[bvIndex]!;
    var bvPosition = find(items, bvName);
    if (bvPosition === -1) continue;
    var bvComputed = computeBorderValue(bvName, String(items[bvPosition]!.value), flexCtx, element);
    if (bvComputed !== null) items[bvPosition]!.value = bvComputed;
  }
  var containIntrinsicNames = [
    'contain-intrinsic-size',
    'contain-intrinsic-width',
    'contain-intrinsic-height',
    'contain-intrinsic-inline-size',
    'contain-intrinsic-block-size',
  ];
  for (var ciNameIndex = 0; ciNameIndex < containIntrinsicNames.length; ciNameIndex++) {
    var ciName = containIntrinsicNames[ciNameIndex]!;
    var ciPosition = find(items, ciName);
    if (ciPosition !== -1) {
      items[ciPosition]!.value = computeContainIntrinsic(
        ciName,
        String(items[ciPosition]!.value),
        flexCtx,
      );
    }
  }
  var borderSpacingPosition = find(items, 'border-spacing');
  if (borderSpacingPosition !== -1) {
    items[borderSpacingPosition]!.value = computeBorderSpacing(
      String(items[borderSpacingPosition]!.value),
      flexCtx,
      element,
    );
  }
  var textDecorationNames = [
    'text-decoration-inset',
    'text-decoration-thickness',
    'text-decoration-line',
    'text-decoration-style',
    'text-decoration-color',
    'text-decoration-skip-spaces',
    'text-emphasis-style',
    'text-emphasis-color',
    'text-emphasis-position',
    'text-underline-position',
  ];
  for (var tdIndex = 0; tdIndex < textDecorationNames.length; tdIndex++) {
    var tdName = textDecorationNames[tdIndex]!;
    var tdPosition = find(items, tdName);
    if (tdPosition === -1) continue;
    var tdComputed = computeTextDecorationValue(
      tdName,
      String(items[tdPosition]!.value),
      flexCtx,
      element,
      items,
    );
    if (tdComputed !== null) items[tdPosition]!.value = tdComputed;
  }
  var textShadowPosition = find(items, 'text-shadow');
  if (textShadowPosition !== -1) {
    items[textShadowPosition]!.value = computeTextShadow(
      String(items[textShadowPosition]!.value),
      flexCtx,
      element,
    );
  }
  var uiComputedNames = [
    'caret-color',
    'outline-color',
    'outline-width',
    'outline-offset',
    'cursor',
  ];
  for (var uiIndex = 0; uiIndex < uiComputedNames.length; uiIndex++) {
    var uiName = uiComputedNames[uiIndex]!;
    var uiPosition = find(items, uiName);
    if (uiPosition === -1) continue;
    var uiComputed = computeUiValue(
      uiName,
      String(items[uiPosition]!.value),
      flexCtx,
      element,
      items,
    );
    if (uiComputed !== null) items[uiPosition]!.value = uiComputed;
  }
  var verticalAlignPosition = find(items, 'vertical-align');
  if (verticalAlignPosition !== -1) {
    items[verticalAlignPosition]!.value = computeVerticalAlignValue(
      String(items[verticalAlignPosition]!.value),
      flexCtx,
      element,
    );
  }
  var textSizeAdjustPosition = find(items, 'text-size-adjust');
  if (textSizeAdjustPosition !== -1) {
    var textSizeAdjustRaw = String(items[textSizeAdjustPosition]!.value).trim();
    var textSizeAdjustLower = textSizeAdjustRaw.toLowerCase();
    if (textSizeAdjustLower === 'none') {
      items[textSizeAdjustPosition]!.value = '100%';
    } else if (textSizeAdjustLower === 'initial') {
      items[textSizeAdjustPosition]!.value = 'auto';
    } else if (
      textSizeAdjustLower !== 'auto' &&
      WIDE_COMPUTED_LOWER[textSizeAdjustLower] !== true
    ) {
      if (/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(textSizeAdjustRaw)) {
        var textSizeAdjustPercent = evaluateMathNumberText(
          textSizeAdjustRaw,
          flexCtx,
          element,
          true,
        );
        if (textSizeAdjustPercent !== null) {
          items[textSizeAdjustPosition]!.value = fmtNum(textSizeAdjustPercent * 100) + '%';
        }
      } else {
        var textSizeAdjustMatch = /^([+]?(?:\d+(?:\.\d*)?|\.\d+))%$/.exec(textSizeAdjustRaw);
        if (textSizeAdjustMatch !== null) {
          items[textSizeAdjustPosition]!.value = fmtNum(Number(textSizeAdjustMatch[1])) + '%';
        }
      }
    }
  }
  var dynamicRangePosition = find(items, 'dynamic-range-limit');
  if (dynamicRangePosition !== -1) {
    var dynamicRangeRaw = String(items[dynamicRangePosition]!.value).trim();
    var dynamicRangeLower = dynamicRangeRaw.toLowerCase();
    if (
      dynamicRangeLower !== 'standard' &&
      dynamicRangeLower !== 'constrained' &&
      dynamicRangeLower !== 'no-limit'
    ) {
      var dynamicRangeComputed = computeDynamicRangeLimit(dynamicRangeRaw, flexCtx, element);
      if (dynamicRangeComputed !== null) {
        items[dynamicRangePosition]!.value = dynamicRangeComputed;
      }
    }
  }
  var insetComputedNames = [
    'top',
    'right',
    'bottom',
    'left',
    'inset-block-start',
    'inset-block-end',
    'inset-inline-start',
    'inset-inline-end',
  ];
  for (
    var insetComputedIndex = 0;
    insetComputedIndex < insetComputedNames.length;
    insetComputedIndex++
  ) {
    var insetComputedName = insetComputedNames[insetComputedIndex]!;
    var insetComputedPosition = find(items, insetComputedName);
    if (insetComputedPosition === -1) continue;
    var insetComputedRaw = String(items[insetComputedPosition]!.value).trim();
    if (!/^(?:calc|min|max|clamp)\(/i.test(insetComputedRaw)) continue;
    if (mathValueKind(insetComputedRaw) !== 'length') continue;
    var insetComputedPx = evaluateLengthText(insetComputedRaw, flexCtx, element);
    if (insetComputedPx !== null) {
      items[insetComputedPosition]!.value = fmtComputedNumber(insetComputedPx) + 'px';
    }
  }
  var blockStepSizePosition = find(items, 'block-step-size');
  if (blockStepSizePosition !== -1) {
    var blockStepSizeRaw = String(items[blockStepSizePosition]!.value).trim();
    var blockStepSizeLower = blockStepSizeRaw.toLowerCase();
    if (blockStepSizeLower !== 'none' && WIDE_COMPUTED_LOWER[blockStepSizeLower] !== true) {
      var blockStepSizePx = evaluateLengthText(blockStepSizeRaw, flexCtx, element);
      if (blockStepSizePx !== null) {
        if (blockStepSizePx < 0) blockStepSizePx = 0;
        items[blockStepSizePosition]!.value = fmtComputedNumber(blockStepSizePx) + 'px';
      }
    }
  }
  var rotatePosition = find(items, 'rotate');
  if (rotatePosition !== -1) {
    var rotateComputed = computeRotate(
      String(items[rotatePosition]!.value),
      flexCtx,
      element,
    );
    if (rotateComputed !== null) items[rotatePosition]!.value = rotateComputed;
  }
  var delayPosition = find(items, 'transition-delay');
  if (delayPosition !== -1) {
    var delayRaw = String(items[delayPosition]!.value).trim();
    var delayLower = delayRaw.toLowerCase();
    if (WIDE_COMPUTED_LOWER[delayLower] !== true) {
      var delaySeconds = evaluateTimeSeconds(delayRaw, flexCtx, element);
      if (delaySeconds !== null) {
        items[delayPosition]!.value = fmtComputedNumber(delaySeconds) + 's';
      }
    }
  }
  var timingNames = ['animation-timing-function', 'transition-timing-function'];
  for (var tf = 0; tf < timingNames.length; tf++) {
    var tfPos = find(items, timingNames[tf]!);
    if (tfPos === -1) continue;
    var tfRaw = String(items[tfPos]!.value).trim();
    if (tfRaw.indexOf('(') === -1) continue;
    var tfParts = tfRaw.split(/,(?![^(]*\))/);
    var tfOut: string[] = [];
    var tfChanged = false;
    for (var tfi = 0; tfi < tfParts.length; tfi++) {
      var tfPart = tfParts[tfi]!.trim();
      if (tfPart.toLowerCase().indexOf('steps(') === 0) {
        var open = tfPart.indexOf('(');
        var inner = tfPart.slice(open + 1, -1);
        var comma = inner.indexOf(',');
        var countText = (comma === -1 ? inner : inner.slice(0, comma)).trim();
        var rest = comma === -1 ? '' : inner.slice(comma);
        if (countText.indexOf('(') !== -1) {
          var evaluatedCount = evaluateMathNumberText(countText, flexCtx, element, true);
          if (evaluatedCount !== null && isFinite(evaluatedCount)) {
            var countValue = Math.max(1, Math.trunc(evaluatedCount));
            if (rest.toLowerCase().indexOf('jump-none') !== -1 && countValue < 2) countValue = 2;
            var rebuilt = normalizeEasing('steps(' + countValue + rest + ')');
            if (rebuilt !== null) {
              tfOut.push(rebuilt);
              tfChanged = true;
              continue;
            }
          }
        }
      }
      tfOut.push(tfPart);
    }
    if (tfChanged) items[tfPos]!.value = tfOut.join(', ');
  }
  var iterationPosition = find(items, 'animation-iteration-count');
  if (iterationPosition !== -1) {
    var iterationRaw = String(items[iterationPosition]!.value).trim();
    if (WIDE_COMPUTED_LOWER[iterationRaw.toLowerCase()] !== true) {
      var iterationParts = iterationRaw.split(',');
      var iterationOut: string[] = [];
      var iterationChanged = false;
      for (var ii = 0; ii < iterationParts.length; ii++) {
        var iterationPart = iterationParts[ii]!.trim();
        if (iterationPart.toLowerCase() === 'infinite') {
          iterationOut.push('infinite');
          continue;
        }
        if (iterationPart.indexOf('(') !== -1) {
          var iterationValue = evaluateMathNumberText(iterationPart, flexCtx, element, true);
          if (iterationValue !== null && isFinite(iterationValue)) {
            iterationOut.push(fmtNum(iterationValue));
            iterationChanged = true;
            continue;
          }
        }
        iterationOut.push(iterationPart);
      }
      var joinedIterations = iterationOut.join(', ');
      if (iterationChanged || joinedIterations !== iterationRaw) {
        items[iterationPosition]!.value = joinedIterations;
      }
    }
  }
  var timelinePosition = find(items, 'animation-timeline');
  var timelineRaw =
    timelinePosition === -1 ? 'auto' : String(items[timelinePosition]!.value).trim();
  var timelineIsAuto = timelineRaw.toLowerCase() === 'auto';
  var animationDurationNames = [
    'animation-duration',
    'animation-delay',
    'transition-duration',
    'transition-delay',
  ];
  for (var adIndex = 0; adIndex < animationDurationNames.length; adIndex++) {
    var adName = animationDurationNames[adIndex]!;
    var adPosition = find(items, adName);
    if (adPosition === -1) continue;
    var adRaw = String(items[adPosition]!.value).trim();
    if (WIDE_COMPUTED_LOWER[adRaw.toLowerCase()] === true) continue;
    if (adRaw.indexOf(',') !== -1) {
      var adParts = adRaw.split(',');
      var adOut: string[] = [];
      var adValid = true;
      for (var adPartIndex = 0; adPartIndex < adParts.length; adPartIndex++) {
        var adPart = adParts[adPartIndex]!.trim();
        if (adName === 'animation-duration' && adPart.toLowerCase() === 'auto') {
          adOut.push(timelineIsAuto ? '0s' : 'auto');
          continue;
        }
        var adPartSeconds = evaluateTimeSeconds(adPart, flexCtx, element);
        if (adPartSeconds === null) {
          adOut.push(adPart);
          adValid = false;
        } else {
          adOut.push(fmtComputedNumber(adPartSeconds) + 's');
        }
      }
      if (adOut.length > 0) items[adPosition]!.value = adOut.join(', ');
      if (!adValid) continue;
      continue;
    }
    if (adName === 'animation-duration' && adRaw.toLowerCase() === 'auto') {
      items[adPosition]!.value = timelineIsAuto ? '0s' : 'auto';
      continue;
    }
    var adSeconds = evaluateTimeSeconds(adRaw, flexCtx, element);
    if (adSeconds !== null) {
      items[adPosition]!.value = fmtComputedNumber(adSeconds) + 's';
    }
  }
  var lanesDirectionPosition = find(items, 'grid-lanes-direction');
  if (lanesDirectionPosition !== -1) {
    var lanesDirectionRaw = String(items[lanesDirectionPosition]!.value).trim().toLowerCase();
    var lanesParts = lanesDirectionRaw.split(/\s+/);
    if (lanesParts[0] === 'row' || lanesParts[0] === 'column') {
      var canonicalDirection = [lanesParts[0]];
      if (lanesParts.indexOf('fill-reverse') !== -1) canonicalDirection.push('fill-reverse');
      if (lanesParts.indexOf('track-reverse') !== -1) canonicalDirection.push('track-reverse');
      items[lanesDirectionPosition]!.value = canonicalDirection.join(' ');
    }
  }
  var fitPosition = find(items, 'fit-tolerance');
  if (fitPosition !== -1) {
    var fitRaw = String(items[fitPosition]!.value).trim();
    var fitLower = fitRaw.toLowerCase();
    if (
      fitLower !== 'normal' &&
      fitLower !== 'infinite' &&
      WIDE_COMPUTED_LOWER[fitLower] !== true &&
      /^(?:calc|min|max|clamp)\(/i.test(fitRaw) &&
      fitRaw.indexOf('%') === -1
    ) {
      var fitPx = evaluateLengthText(fitRaw, flexCtx, element);
      if (fitPx !== null) {
        items[fitPosition]!.value = fmtComputedNumber(Math.max(0, fitPx)) + 'px';
      }
    }
  }
  var objectPositionPosition = find(items, 'object-position');
  if (objectPositionPosition !== -1) {
    var objectPositionRaw = String(items[objectPositionPosition]!.value).trim();
    if (WIDE_COMPUTED_LOWER[objectPositionRaw.toLowerCase()] !== true) {
      var objectPositionComputed = computeImageValue(
        'object-position',
        objectPositionRaw,
        flexCtx,
        element,
      );
      if (objectPositionComputed !== null) {
        items[objectPositionPosition]!.value = objectPositionComputed;
      }
    }
  }
  var resolutionPosition = find(items, 'image-resolution');
  if (resolutionPosition !== -1) {
    var resolutionRaw = String(items[resolutionPosition]!.value).trim();
    var resolutionDpi = evaluateResolutionDpi(resolutionRaw, flexCtx, element);
    if (resolutionDpi !== null) {
      items[resolutionPosition]!.value = fmtNum(resolutionDpi) + 'dpi';
    }
  }
  var scalePosition = find(items, 'scale');
  if (scalePosition !== -1) {
    var scaleComputed = computeScale(
      String(items[scalePosition]!.value),
      flexCtx,
      element,
    );
    if (scaleComputed !== null) items[scalePosition]!.value = scaleComputed;
  }
  var perspectivePosition = find(items, 'perspective');
  if (perspectivePosition !== -1) {
    var perspectiveComputed = computePerspective(
      String(items[perspectivePosition]!.value),
      flexCtx,
      element,
      false,
    );
    if (perspectiveComputed !== null) items[perspectivePosition]!.value = perspectiveComputed;
  }
  var perspectiveOriginPosition = find(items, 'perspective-origin');
  if (perspectiveOriginPosition !== -1) {
    var perspectiveOriginComputed = computeOrigin(
      String(items[perspectiveOriginPosition]!.value),
      flexCtx,
      element,
      false,
    );
    if (perspectiveOriginComputed !== null) {
      items[perspectiveOriginPosition]!.value = perspectiveOriginComputed;
    }
  }
  var transformOriginPosition = find(items, 'transform-origin');
  if (transformOriginPosition !== -1) {
    var transformOriginComputed = computeOrigin(
      String(items[transformOriginPosition]!.value),
      flexCtx,
      element,
      true,
    );
    if (transformOriginComputed !== null) {
      items[transformOriginPosition]!.value = transformOriginComputed;
    }
  }
  var translatePosition = find(items, 'translate');
  if (translatePosition !== -1) {
    var translateRaw = String(items[translatePosition]!.value).trim();
    var translateLower = translateRaw.toLowerCase();
    if (translateLower !== 'none' && WIDE_COMPUTED_LOWER[translateLower] !== true) {
      var translateTokens = splitValueTokens(translateRaw);
      if (translateTokens.length === 1) {
        var translateMath = evaluateMathNumberText(translateTokens[0]!, flexCtx, element, true);
        if (translateMath !== null && !isFinite(translateMath)) {
          items[translatePosition]!.value = fmtComputedNumber(translateMath) + 'px';
          translateTokens = [];
        }
      }
      if (translateTokens.length > 0) {
        var computedParts: string[] = [];
        for (var trIndex = 0; trIndex < translateTokens.length; trIndex++) {
          var trToken = translateTokens[trIndex]!;
          var trPart: string | null = null;
          if (/^(?:calc|min|max|clamp)\(/i.test(trToken)) {
            var trKind = mathValueKind(trToken);
            if (trKind === 'length') {
              var trLength = evaluateLengthText(trToken, flexCtx, element);
              trPart = trLength === null ? null : fmtComputedNumber(trLength) + 'px';
            } else {
              trPart = canonicalMathValue(trToken);
            }
          } else {
            var trNumeric = numericToken(trToken);
            if (trNumeric !== null) {
              var trNumber = Number(trNumeric[1]);
              var trUnit = trNumeric[2]!.toLowerCase();
              if (trUnit === '%') trPart = fmtNum(trNumber) + '%';
              else {
                var trPx = evaluateLengthText(trToken, flexCtx, element);
                trPart = trPx === null ? null : fmtComputedNumber(trPx) + 'px';
              }
            }
          }
          if (trPart === null) {
            computedParts = [];
            break;
          }
          computedParts.push(trPart);
        }
        if (computedParts.length === translateTokens.length && computedParts.length > 0) {
          var computedTranslate = computedParts[0]!;
          if (computedParts.length === 2) {
            if (computedParts[1] !== '0px') computedTranslate += ' ' + computedParts[1];
          } else if (computedParts.length === 3) {
            if (computedParts[2] === '0px') {
              if (computedParts[1] !== '0px') computedTranslate += ' ' + computedParts[1];
            } else {
              computedTranslate += ' ' + computedParts[1] + ' ' + computedParts[2];
            }
          }
          items[translatePosition]!.value = computedTranslate;
        }
      }
    }
  }
  var gridRowsPosition = find(items, 'grid-template-rows');
  if (gridRowsPosition !== -1) {
    var gridRowsRaw = String(items[gridRowsPosition]!.value).trim();
    var gridRowsFlex = evaluateFlexNumber(gridRowsRaw, flexCtx, element);
    if (gridRowsFlex !== null) {
      items[gridRowsPosition]!.value = fmtNum(gridRowsFlex) + 'fr';
    }
  }
  var transformPosition = find(items, 'transform');
  if (transformPosition !== -1 && element.namespaceURI !== SVG_NS) {
    var computedTransform = parseTransformList(items[transformPosition]!.value, 'computed');
    if (computedTransform !== null) items[transformPosition]!.value = computedTransform;
  }
  var webkitTransformPosition = find(items, '-webkit-transform');
  if (webkitTransformPosition !== -1 && element.namespaceURI !== SVG_NS) {
    var webkitComputedTransform = parseTransformList(
      items[webkitTransformPosition]!.value,
      'computed',
      true,
    );
    if (webkitComputedTransform !== null) {
      items[webkitTransformPosition]!.value = webkitComputedTransform;
    }
  }
  var resolvedBgImage = find(items, 'background-image');
  if (resolvedBgImage !== -1) {
    var computedBgImage = computeBackgroundImageValue(
      String(items[resolvedBgImage]!.value),
      flexCtx,
      element,
    );
    items[resolvedBgImage]!.value = absolutizeCssUrls(computedBgImage, element);
  }
  // The user agent stylesheet forces `overflow: hidden !important` on a
  // marquee, so an author rule or inline style cannot change it.
  if (
    element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
    String(element.localName).toLowerCase() === 'marquee'
  ) {
    var overflowNames = ['overflow', 'overflow-x', 'overflow-y'];
    var sawOverflow = false;
    for (var overflowIndex = 0; overflowIndex < overflowNames.length; overflowIndex++) {
      var overflowPosition = find(items, overflowNames[overflowIndex]!);
      if (overflowPosition !== -1) {
        items[overflowPosition]!.value = 'hidden';
        sawOverflow = true;
      }
    }
    if (!sawOverflow) {
      items.push({ name: 'overflow', value: 'hidden', important: true } as StyleItem);
    }
  }
}
