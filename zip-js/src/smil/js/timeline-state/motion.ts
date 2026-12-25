import { host as zipHost } from 'zip:host';
import type { SmilElement } from './types';
import { H, XLINK_NS } from './state';
import { computeMotionValue } from './motion-value';
import { findById } from './timeline';
import { parseNumberList } from './values';
import { splitValues } from './animation-values';

export function splineAt(
  progress: number,
  keyTimes: number[] | null,
  keySplines: number[][] | null,
): number {
  if (keyTimes === null || keySplines === null || progress <= keyTimes[0]!) return 0;
  if (progress >= keyTimes[keyTimes.length - 1]!) return 1;
  for (var i = 0; i < keyTimes.length - 1; i++) {
    if (progress >= keyTimes[i]! && progress <= keyTimes[i + 1]!) {
      var span = keyTimes[i + 1]! - keyTimes[i]!;
      var local = span > 0 ? (progress - keyTimes[i]!) / span : 0;
      var spline = keySplines[i];
      if (spline === undefined || spline === null) return local;
      var curve = H.parseEasing('cubic-bezier(' + spline.join(',') + ')');
      return curve(local);
    }
  }
  return progress;
}

export function parseTimesAttribute(animation: SmilElement): number[] | null {
  var text = animation.getAttribute('keyTimes');
  if (text === null || text === undefined) return null;
  var parts = String(text).trim().split(';');
  if (parts.length > 1 && parts[parts.length - 1]!.trim() === '') parts.pop();
  var times: number[] = [];
  for (var i = 0; i < parts.length; i++) {
    var number = Number(parts[i]!.trim());
    if (!isFinite(number)) return null;
    times.push(number);
  }
  return times;
}

export function parseSplinesAttribute(animation: SmilElement): number[][] | null {
  var text = animation.getAttribute('keySplines');
  if (text === null || text === undefined) return null;
  var groups = String(text).trim().split(';');
  if (groups.length > 1 && groups[groups.length - 1]!.trim() === '') groups.pop();
  var result: number[][] = [];
  for (var i = 0; i < groups.length; i++) {
    var parts = groups[i]!.trim().split(/[\s,]+/);
    if (parts.length !== 4) return null;
    var values: number[] = [];
    for (var p = 0; p < 4; p++) {
      var number = Number(parts[p]);
      if (!isFinite(number)) return null;
      values.push(number);
    }
    if (
      values[0]! < 0 ||
      values[0]! > 1 ||
      values[1]! < 0 ||
      values[1]! > 1 ||
      values[2]! < 0 ||
      values[2]! > 1 ||
      values[3]! < 0 ||
      values[3]! > 1
    ) {
      return null;
    }
    result.push(values);
  }
  return result.length === 0 ? null : result;
}

export function computeTransformValue(
  animation: SmilElement,
  attr: string,
  element: SmilElement,
  base: string,
  progress: number,
  iteration: number,
): string | null {
  if (animation.localName === 'animateMotion')
    return computeMotionValue(animation, element, base, progress, iteration);
  var type = (animation.getAttribute('type') || 'translate').trim();
  if (type === '') type = 'translate';
  var values = splitValues(animation);
  var from = animation.getAttribute('from');
  var to = animation.getAttribute('to');
  var by = animation.getAttribute('by');
  if (values === null) {
    if (from !== null && to !== null) values = [from, to];
    else if (from !== null && by !== null) values = [from, from + ',' + by];
    else if (by !== null) values = ['0', by];
    else if (to !== null) values = ['0', to];
    else return null;
  }
  var calcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
  var keyTimes = parseTimesAttribute(animation);
  var index, local;
  if (calcMode === 'discrete') {
    var count = values.length;
    if (keyTimes === null) {
      index = Math.min(count - 1, Math.floor(progress * count));
      local = 0;
    } else {
      index = 0;
      for (var i = 0; i < keyTimes.length; i++) {
        if (progress >= keyTimes[i]!) index = i;
      }
      if (index >= count) index = count - 1;
      local = 0;
    }
    var chosen = values[index]!;
    var chosenList = parseNumberList(chosen);
    return chosenList === null
      ? null
      : type + '(' + chosenList.map(H.formatNumber).join(', ') + ')';
  }
  var fromList = parseNumberList(values[0]);
  var toList = parseNumberList(values[values.length - 1]);
  if (fromList === null || toList === null || fromList.length !== toList.length) return null;
  var params: number[] = [];
  for (var p = 0; p < fromList.length; p++) {
    var start = fromList[p]!;
    var end = toList[p]!;
    var value = start + (end - start) * progress;
    if ((animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum') {
      value += (end - start) * iteration;
    }
    params.push(value);
  }
  return type + '(' + params.map(H.formatNumber).join(', ') + ')';
}

export function parseMotionPoint(text: string): MotionPoint | null {
  var numbers = parseNumberList(text);
  if (numbers === null || numbers.length < 2) return null;
  return { x: numbers[0]!, y: numbers[1]! };
}

export function motionKeyPointFraction(animation: SmilElement, progress: number) {
  var keyPointsText = animation.getAttribute('keyPoints');
  if (keyPointsText === null || keyPointsText === undefined || String(keyPointsText).trim() === '')
    return progress;
  var rawParts = String(keyPointsText).split(';');
  if (rawParts.length > 1 && rawParts[rawParts.length - 1]!.trim() === '') rawParts.pop();
  var keyPoints: number[] = [];
  for (var i = 0; i < rawParts.length; i++) {
    var number = Number(rawParts[i]!.trim());
    if (!isFinite(number) || number < 0 || number > 1) return progress;
    keyPoints.push(number);
  }
  if (keyPoints.length === 0) return progress;
  if (keyPoints.length === 1) return keyPoints[0]!;
  var keyTimes = parseTimesAttribute(animation);
  if (keyTimes === null || keyTimes.length !== keyPoints.length) {
    keyTimes = [];
    for (var t = 0; t < keyPoints.length; t++) {
      keyTimes.push(t / (keyPoints.length - 1));
    }
  }
  if (keyTimes[0] !== 0 || keyTimes[keyTimes.length - 1] !== 1) return progress;
  var index = 0;
  for (var k = 0; k < keyTimes.length - 1; k++) {
    if (progress >= keyTimes[k]!) index = k;
  }
  var motionMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
  if (motionMode === 'discrete') {
    var discreteIndex = 0;
    for (var dm = 0; dm < keyTimes.length; dm++) {
      if (progress >= keyTimes[dm]!) discreteIndex = dm;
    }
    if (discreteIndex >= keyPoints.length) discreteIndex = keyPoints.length - 1;
    return keyPoints[discreteIndex]!;
  }
  var span = keyTimes[index + 1]! - keyTimes[index]!;
  var local = span > 0 ? (progress - keyTimes[index]!) / span : 1;
  if (local < 0) local = 0;
  if (local > 1) local = 1;
  var position = keyPoints[index]! + (keyPoints[index + 1]! - keyPoints[index]!) * local;
  if (position < 0) position = 0;
  if (position > 1) position = 1;
  return position;
}

export interface MotionPoint {
  x: number;
  y: number;
  angle?: number;
}
export interface SvgGeometryApi {
  shapeGeometry(target: unknown): unknown;
  geometryPointAt(geometry: unknown, progress: number): MotionPoint | null;
}
export function motionPointAt(
  animation: SmilElement,
  progress: number,
  element: SmilElement,
  base: string,
): MotionPoint | null {
  var pathData = animation.getAttribute('path');
  var motionGeometry = null;
  if (pathData === null || pathData === undefined) {
    var mpath =
      typeof animation.querySelector === 'function' ? animation.querySelector('mpath') : null;
    if (mpath !== null) {
      var href = mpath.getAttribute('href');
      if (href === null || href === undefined) {
        href = mpath.getAttributeNS && mpath.getAttributeNS(XLINK_NS, 'href');
      }
      var target = findById(animation, String(href || '').replace(/^#/, ''));
      if (target && typeof target.getAttribute === 'function') {
        pathData = target.getAttribute('d');
        if (pathData === null) pathData = target.getAttribute('path');
        if (
          pathData === null &&
          zipHost.__zipSvgGeometryAPI &&
          typeof (zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryApi).shapeGeometry ===
            'function'
        ) {
          try {
            motionGeometry = (
              zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryApi
            ).shapeGeometry(target);
          } catch (error) {}
        }
      }
    }
  }
  if (motionGeometry !== null) {
    if (
      typeof (zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryApi).geometryPointAt ===
      'function'
    ) {
      return (zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryApi).geometryPointAt(
        motionGeometry,
        progress,
      );
    }
    return null;
  }
  if (pathData !== null && pathData !== undefined) {
    var calcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
    var hasMotionKeyPoints =
      animation.getAttribute('keyPoints') !== null &&
      String(animation.getAttribute('keyPoints')).trim() !== '';
    if (
      calcMode === 'discrete' &&
      !hasMotionKeyPoints &&
      typeof zipHost.__zipSvgPathVertices === 'function'
    ) {
      var vertices = zipHost.__zipSvgPathVertices(String(pathData)) as Array<{
        x: number;
        y: number;
      }>;
      if (vertices.length > 0) {
        var keyTimesDiscrete = parseTimesAttribute(animation);
        var vertexIndex = 0;
        if (keyTimesDiscrete !== null && keyTimesDiscrete.length === vertices.length) {
          for (var kd = 0; kd < keyTimesDiscrete.length; kd++) {
            if (progress >= keyTimesDiscrete[kd]!) vertexIndex = kd;
          }
        } else {
          vertexIndex = Math.min(vertices.length - 1, Math.floor(progress * vertices.length));
        }
        var chosenVertex = vertices[vertexIndex]!;
        var previousVertex = vertices[Math.max(0, vertexIndex - 1)]!;
        var direction =
          (Math.atan2(chosenVertex.y - previousVertex.y, chosenVertex.x - previousVertex.x) * 180) /
          Math.PI;
        return { x: chosenVertex.x, y: chosenVertex.y, angle: direction };
      }
    }
    if (typeof zipHost.__zipSvgPathPointAt === 'function') {
      return zipHost.__zipSvgPathPointAt(
        String(pathData),
        motionKeyPointFraction(animation, progress),
      ) as MotionPoint | null;
    }
    return null;
  }
  var values = splitValues(animation);
  if (values === null) {
    var from = animation.getAttribute('from');
    var to = animation.getAttribute('to');
    var by = animation.getAttribute('by');
    if (from !== null && to !== null) values = [from, to];
    else if (from !== null && by !== null) {
      var startPoint = parseMotionPoint(from),
        deltaPoint = parseMotionPoint(by);
      if (startPoint === null || deltaPoint === null) return null;
      values = [from, startPoint.x + deltaPoint.x + ',' + (startPoint.y + deltaPoint.y)];
    } else if (by !== null) {
      var basePoint = parseMotionPoint(base);
      if (basePoint === null) basePoint = { x: 0, y: 0 };
      var stepPoint = parseMotionPoint(by);
      if (stepPoint === null) return null;
      values = [
        basePoint.x + ',' + basePoint.y,
        basePoint.x + stepPoint.x + ',' + (basePoint.y + stepPoint.y),
      ];
    } else if (to !== null) {
      values = ['0,0', to];
    } else return null;
  }
  var points: MotionPoint[] = [];
  for (var i = 0; i < values.length; i++) {
    var point = parseMotionPoint(values[i]!);
    if (point === null) return null;
    points.push(point);
  }
  if (points.length === 1) return { x: points[0]!.x, y: points[0]!.y, angle: 0 };
  var valuesCalcMode = (animation.getAttribute('calcMode') || 'linear').toLowerCase();
  if (valuesCalcMode === 'discrete') {
    var valuesKeyTimes = parseTimesAttribute(animation);
    var pointIndex = 0;
    if (valuesKeyTimes !== null && valuesKeyTimes.length === points.length) {
      for (var kt = 0; kt < valuesKeyTimes.length; kt++) {
        if (progress >= valuesKeyTimes[kt]!) pointIndex = kt;
      }
    } else {
      pointIndex = Math.min(points.length - 1, Math.floor(progress * points.length));
    }
    var discretePoint = points[pointIndex]!;
    var priorPoint = points[Math.max(0, pointIndex - 1)]!;
    return {
      x: discretePoint.x,
      y: discretePoint.y,
      angle:
        (Math.atan2(discretePoint.y - priorPoint.y, discretePoint.x - priorPoint.x) * 180) /
        Math.PI,
    };
  }
  var scaled = progress * (points.length - 1);
  var index = Math.min(points.length - 2, Math.max(0, Math.floor(scaled)));
  var local = scaled - index;
  var a = points[index]!,
    b = points[index + 1]!;
  var dx = b.x - a.x,
    dy = b.y - a.y;
  return {
    x: a.x + dx * local,
    y: a.y + dy * local,
    angle: (Math.atan2(dy, dx) * 180) / Math.PI,
  };
}
