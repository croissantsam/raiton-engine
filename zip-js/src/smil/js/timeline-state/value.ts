import type { SmilElement } from './types';
import { BOOLEAN_ATTRIBUTES, validateAnimationValues, valuesInterpolable } from './motion-value';
import { H, SVG_NS, currentTime, isElement, svgRootFor } from './state';
import {
  addAnimationValues,
  byValue,
  interpolateScalar,
  scalePathData,
  splitValues,
} from './animation-values';
import {
  allAnimations,
  animationAttribute,
  baseValue,
  isAnimationElement,
  normalizeName,
  targetOf,
} from './values';
import { animationPhase, intervalAt } from './timeline-graph';
import { computeTransformValue, parseSplinesAttribute, parseTimesAttribute } from './motion';

export function valueAt(
  animation: SmilElement,
  element: SmilElement,
  attr: string,
  base: string,
  time: number,
  root: Element,
): string | null {
  var phase = animationPhase(animation, root, time);
  if (phase === null) return null;
  var info = phase.info;
  var active = phase.active;
  if (!active && !phase.frozen) return null;
  if (animation.localName === 'animateMotion' && attr !== 'transform') return null;
  var progress = 0;
  var iteration = 0;
  var dur = info.dur;
  var total = info.end === Infinity ? Infinity : info.end - info.start;
  var elapsed = Math.max(0, Math.min(time, info.end) - info.start);
  if (isFinite(dur) && dur > 0) {
    if (phase.frozen || (time >= info.end && isFinite(total))) {
      elapsed = isFinite(total) ? total : elapsed;
    }
    var maxIterations = info.repeat.count;
    iteration = Math.floor(elapsed / dur + 1e-12);
    var fraction = elapsed / dur - iteration;
    if (phase.frozen || (time >= info.end && isFinite(total))) {
      if (isFinite(maxIterations) && iteration >= maxIterations) {
        iteration = Math.max(0, Math.ceil(maxIterations) - 1);
        fraction = maxIterations - iteration;
        if (fraction > 1) fraction = 1;
      } else if (fraction === 0 && iteration > 0) {
        iteration -= 1;
        fraction = 1;
      }
    }
    if (
      !isFinite(maxIterations) &&
      info.repeat.repeatDur < Infinity &&
      elapsed >= info.repeat.repeatDur
    ) {
      var rd = info.repeat.repeatDur;
      iteration = Math.floor(rd / dur);
      fraction = rd / dur - iteration;
      if (
        fraction < 1e-9 &&
        iteration > 0 &&
        (phase.frozen || (time >= info.end && isFinite(total)))
      ) {
        iteration -= 1;
        fraction = 1;
      }
    }
    if (fraction < 0) fraction = 0;
    if (fraction > 1 && !isFinite(info.end - info.start)) fraction = 0;
    if (phase.frozen && fraction > 1) fraction = 1;
    var calcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
    var keyTimes = parseTimesAttribute(animation);
    var keySplines = parseSplinesAttribute(animation);
    if (calcMode === 'paced') {
      keyTimes = null;
      keySplines = null;
    }
    if (calcMode === 'spline') {
      if (keySplines === null) return null;
      if (
        keyTimes !== null &&
        keyTimes.length > 1 &&
        (keyTimes[0] !== 0 || keyTimes[keyTimes.length - 1] !== 1)
      )
        return null;
    }
    progress = fraction;
    if (calcMode === 'paced') {
      var pacedValues = splitValues(animation);
      if (pacedValues === null) {
        var pacedFrom = animation.getAttribute('from');
        var pacedTo = animation.getAttribute('to');
        if (pacedFrom !== null && pacedTo !== null) pacedValues = [pacedFrom, pacedTo];
      }
      if (pacedValues !== null && pacedValues.length > 1) {
        var pacedNumbers: number[] = [];
        var pacedOK = true;
        for (var pv = 0; pv < pacedValues.length; pv++) {
          var pnum = Number(String(pacedValues[pv]).trim());
          if (!isFinite(pnum)) {
            pacedOK = false;
            break;
          }
          pacedNumbers.push(pnum);
        }
        if (pacedOK) {
          var pacedDistances: number[] = [];
          var pacedTotal = 0;
          for (var pd = 0; pd < pacedNumbers.length - 1; pd++) {
            var dist = Math.abs(pacedNumbers[pd + 1]! - pacedNumbers[pd]!);
            pacedDistances.push(dist);
            pacedTotal += dist;
          }
          if (pacedTotal > 0) {
            var pacedAcc = 0;
            var pacedIndex = 0;
            var pacedLocal = 0;
            for (var ps = 0; ps < pacedDistances.length; ps++) {
              var pSpan = pacedDistances[ps]! / pacedTotal;
              if (progress <= pacedAcc + pSpan || ps === pacedDistances.length - 1) {
                pacedIndex = ps;
                pacedLocal = pSpan > 0 ? (progress - pacedAcc) / pSpan : 1;
                break;
              }
              pacedAcc += pSpan;
            }
            pacedLocal = Math.max(0, Math.min(1, pacedLocal));
            progress = (pacedIndex + pacedLocal) / (pacedValues.length - 1);
            progress = Math.max(0, Math.min(1, progress));
          }
        }
      }
    }
    if (animation.localName === 'animateTransform' || animation.localName === 'animateMotion') {
      return computeTransformValue(animation, attr, element, base, progress, iteration);
    }
    if (animation.localName === 'set') {
      var to = animation.getAttribute('to');
      return to === null || to === undefined ? null : String(to);
    }
    var values = splitValues(animation);
    if (values === null) {
      var from = animation.getAttribute('from');
      var toAttr = animation.getAttribute('to');
      var by = animation.getAttribute('by');
      if (from !== null && toAttr !== null) values = [from, toAttr];
      else if (from !== null && by !== null) {
        var sum = byValue(from, by, attr, element);
        if (sum === null) return null;
        values = [from, sum];
      } else if (by !== null) {
        var computed = byValue(base, by, attr, element);
        if (computed === null) return null;
        values = [base, computed];
      } else if (toAttr !== null) values = [base, toAttr];
      else return null;
    }
    if (
      (attr === 'd' || attr === 'path') &&
      by! !== null &&
      from! === null &&
      toAttr! === null &&
      values.length === 2 &&
      by! !== null &&
      animation.getAttribute('values') === null
    ) {
      var hasByOnly =
        animation.getAttribute('from') === null &&
        animation.getAttribute('to') === null &&
        animation.getAttribute('values') === null;
      if (hasByOnly) {
        var additiveAttr = (animation.getAttribute('additive') || 'replace').toLowerCase();
        var accumulateAttr = (animation.getAttribute('accumulate') || 'none').toLowerCase();
        if (additiveAttr === 'sum' || accumulateAttr === 'sum') {
          var byAmount = progress + (accumulateAttr === 'sum' ? iteration : 0);
          var scaledBy = scalePathData(by!, byAmount);
          if (scaledBy === null) return null;
          if (additiveAttr === 'sum') return scaledBy;
          var composed = addAnimationValues(base, scaledBy, attr, element);
          return composed === null ? null : composed;
        }
      }
    }
    if (!validateAnimationValues(attr, values, element)) return null;
    if (calcMode === 'spline' && keyTimes === null && values.length > 1) {
      keyTimes = [];
      for (var evenIndex = 0; evenIndex < values.length; evenIndex++) {
        keyTimes.push(evenIndex / (values.length - 1));
      }
    }
    var mode = calcMode;
    var discreteLike =
      mode === 'discrete' ||
      attr === 'class' ||
      attr === 'visibility' ||
      attr === 'display' ||
      attr === 'attributeName' ||
      attr === 'type' ||
      attr === 'marker-end' ||
      attr === 'marker-start' ||
      attr === 'marker-mid';
    if (
      !discreteLike &&
      mode !== 'spline' &&
      values.length >= 2 &&
      !valuesInterpolable(values[0]!, values[1]!, attr, element)
    ) {
      discreteLike = true;
    }
    if (discreteLike) {
      var count = values.length;
      var selected = 0;
      if (keyTimes !== null && keyTimes.length === count) {
        for (var k = 0; k < keyTimes.length; k++) {
          if (progress >= keyTimes[k]!) selected = k;
        }
      } else if (BOOLEAN_ATTRIBUTES[attr] && mode !== 'discrete') {
        selected = Math.max(0, Math.min(count - 1, Math.ceil(progress * count) - 1));
      } else {
        selected = Math.max(0, Math.min(count - 1, Math.floor(progress * count)));
      }
      var discreteValue: string =
        values[selected] === undefined ? values[count - 1]! : values[selected]!;
      if (typeof discreteValue === 'string') discreteValue = discreteValue.trim();
      if (discreteValue === 'inherit') return base;
      if (
        (mode === 'discrete' || discreteLike) &&
        (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum' &&
        iteration > 0
      ) {
        var discreteAcc: string = discreteValue;
        var discreteLast = values[values.length - 1]!;
        for (var dacc = 0; dacc < iteration; dacc++) {
          var summedDiscrete = addAnimationValues(discreteAcc, discreteLast, attr, element);
          if (summedDiscrete === null) break;
          discreteAcc = summedDiscrete;
        }
        discreteValue = discreteAcc;
      }
      return discreteValue;
    }
    if (values.length === 1) return values[0]!;
    if (keyTimes !== null && keyTimes.length === values.length) {
      var left = 0;
      for (var kt = 0; kt < keyTimes.length - 1; kt++) {
        if (progress >= keyTimes[kt]!) left = kt;
      }
      if (progress <= keyTimes[0]!) left = 0;
      var right = Math.min(values.length - 1, left + 1);
      var span = keyTimes[right]! - keyTimes[left]!;
      var local = span > 0 ? (progress - keyTimes[left]!) / span : 1;
      if (keySplines !== null && keySplines[left] !== undefined) {
        local = H.parseEasing('cubic-bezier(' + keySplines[left]!.join(',') + ')')(
          Math.max(0, Math.min(1, local)),
        );
      }
      var interpolated = interpolateScalar(values[left]!, values[right]!, local, attr, element);
      if (
        interpolated !== null &&
        (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum'
      ) {
        var lastValue = values[values.length - 1]!;
        for (var it = 0; it < iteration; it++) {
          interpolated = addAnimationValues(interpolated!, lastValue, attr, element);
        }
      }
      return interpolated;
    }
    var pairIndex = 0;
    if (values.length > 2) {
      var scaledIndex = progress * (values.length - 1);
      pairIndex = Math.min(values.length - 2, Math.max(0, Math.floor(scaledIndex)));
      var local2 = scaledIndex - pairIndex;
      if (local2 < 0) local2 = 0;
      var multi = interpolateScalar(
        values[pairIndex]!,
        values[pairIndex + 1]!,
        local2,
        attr,
        element,
      );
      if (
        multi !== null &&
        (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum'
      ) {
        var multiLast = values[values.length - 1]!;
        for (var multiIt = 0; multiIt < iteration; multiIt++) {
          multi = addAnimationValues(multi!, multiLast, attr, element);
        }
      }
      return multi;
    }
    var scalar = interpolateScalar(values[0]!, values[1]!, progress, attr, element);
    if (
      scalar !== null &&
      (animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum'
    ) {
      var lastScalar = values[values.length - 1]!;
      for (var repeatIndex = 0; repeatIndex < iteration; repeatIndex++) {
        scalar = addAnimationValues(scalar!, lastScalar, attr, element);
      }
    }
    return scalar;
  }
  if (
    !isFinite(dur) &&
    (animation.localName === 'animateTransform' || animation.localName === 'animateMotion')
  ) {
    return computeTransformValue(animation, attr, element, base, 0, 0);
  }
  // No finite simple duration: hold the target value.
  if (animation.localName === 'set') {
    var toValue = animation.getAttribute('to');
    return toValue === null || toValue === undefined ? null : String(toValue);
  }
  var hold = animation.getAttribute('to');
  if (hold !== null && hold !== undefined) return hold;
  var heldValues = splitValues(animation);
  if (heldValues !== null && heldValues.length > 0) return heldValues[heldValues.length - 1]!;
  var fromHold = animation.getAttribute('from');
  if (fromHold !== null) return fromHold;
  return null;
}

export function smilValue(element: SmilElement, name: unknown): string | null {
  if (!isElement(element) || !isAnimationElement || element.namespaceURI !== SVG_NS) {
    // Still search for animations of HTML? SMIL targets SVG elements.
    if (!isElement(element) || element.namespaceURI !== SVG_NS) return null;
  }
  var attr = normalizeName(name);
  var root = svgRootFor(element);
  if (root === null) return null;
  var time = currentTime(root);
  var animations = allAnimations(root);
  var active: { animation: SmilElement; order: number; start: number }[] = [];
  for (var i = 0; i < animations.length; i++) {
    var animation = animations[i]!;
    var target = targetOf(animation);
    if (target !== element) continue;
    var animatedAttr = animationAttribute(animation);
    if (animatedAttr !== attr) {
      if (animation.localName === 'animateMotion' && attr === 'transform') {
        // handled below
      } else {
        continue;
      }
    }
    var intervalInfo = intervalAt(animation, root, time, 0, false);
    active.push({
      animation: animation,
      order: active.length,
      start: intervalInfo === null ? Infinity : intervalInfo.start,
    });
  }
  if (active.length === 0) return null;
  active.sort(function (left, right) {
    if (left.start !== right.start) return left.start - right.start;
    return left.order - right.order;
  });
  var base = baseValue(element, attr);
  var result = null;
  var current = base;
  for (var a = 0; a < active.length; a++) {
    var item = active[a]!.animation;
    var additive = (item.getAttribute('additive') || 'replace').toLowerCase();
    var animationBase = current === '' ? base : current;
    if (additive === 'sum' && attr !== 'transform' && item.localName !== 'animateMotion')
      animationBase = '0';
    var value: string | null = valueAt(item, element, attr, animationBase, time, root);
    if (value === null) continue;
    if (attr === 'transform' && item.localName === 'animateMotion') {
      if (additive === 'sum' && current !== '' && current !== 'none') {
        current = current + ' ' + value;
      } else if (base !== '' && base !== 'none') {
        current = base + ' ' + value;
      } else {
        current = value;
      }
    } else if (attr === 'transform' && additive === 'sum') {
      if (current !== '' && current !== 'none') {
        current = current + ' ' + value;
      } else {
        current = value;
      }
    } else if (
      attr === 'transform' &&
      item.localName === 'animateTransform' &&
      item.getAttribute('by') !== null &&
      item.getAttribute('from') === null &&
      item.getAttribute('to') === null &&
      item.getAttribute('values') === null &&
      current !== '' &&
      current !== 'none'
    ) {
      current = current + ' ' + value;
    } else if (additive === 'sum' && current !== '') {
      var combined = addAnimationValues(current, value, attr, element);
      if (combined === null) continue;
      current = combined;
    } else {
      current = value;
    }
    result = current;
  }
  return result;
}
