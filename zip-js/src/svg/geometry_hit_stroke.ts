// SVG stroke hit testing: isPointInStroke.
import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  interface SvgPoint {
    x: number;
    y: number;
  }
  type SvgMatrix = [number, number, number, number, number, number];
  interface SvgSegment {
    type: string;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    cx: number;
    cy: number;
    c1x: number;
    c1y: number;
    c2x: number;
    c2y: number;
    rx: number;
    ry: number;
    theta1: number;
    delta: number;
    cosPhi: number;
    sinPhi: number;
  }
  interface SvgSubpath {
    segments?: SvgSegment[];
    closed?: boolean;
  }
  interface SvgStrokeGeometry {
    box?: { x: number; y: number } | null;
    subpaths?: SvgSubpath[];
  }
  interface SvgDash {
    values: number[];
    period: number;
    offset: number;
  }
  interface SvgSegmentInfo {
    distance: number;
    t: number;
    along: number;
    interior: boolean;
  }
  interface SvgStrokeConfig {
    half: number;
    linecap: string;
    linejoin: string;
    miterLimit: number;
    dash: SvgDash | null;
    dashScale: number;
    tolerance: number;
  }
  interface SvgStrokeElement {
    nodeType?: number;
    namespaceURI?: string | null;
    localName?: string;
    parentNode?: SvgStrokeElement | null;
    getAttribute(name: string): string | null;
  }
  interface SvgStrokeAPI {
    SVG_NS: string;
    parseNumberText(text: unknown, basis?: number): number | null;
    hitSupported: (value: unknown) => boolean;
    hitProperty: (element: unknown, name: string, fallback: string) => string;
    hitReadPoint: (value: unknown) => SvgPoint | null;
    hitPointSegmentDistanceSquared: (point: SvgPoint, a: SvgPoint, b: SvgPoint) => number;
    segmentLength(segment: SvgSegment): number;
    segmentRangeLength(segment: SvgSegment, start: number, end: number): number;
    segmentAt(segment: SvgSegment, t: number): SvgPoint;
    viewportSize(element: unknown): { width: number; height: number };
    screenMatrixFor?: (element: unknown) => SvgMatrix | null;
    elementTransform(element: unknown): SvgMatrix | null;
    multiplyMatrix(first: SvgMatrix, second: SvgMatrix): SvgMatrix;
    geometryTotal(geometry: SvgStrokeGeometry): number;
    installMethod(
      name: string,
      supported: (value: unknown) => boolean,
      method: (this: SvgStrokeElement, value: unknown) => boolean,
    ): void;
    shapeGeometry(element: unknown): SvgStrokeGeometry | null;
    pointInStrokeElement: (element: SvgStrokeElement, point: SvgPoint) => boolean;
    pointInStrokeArea: (element: SvgStrokeElement, point: SvgPoint) => boolean;
  }
  var API = zipHost.__zipSvgGeometryAPI as unknown as SvgStrokeAPI;
  var SVG_NS = API.SVG_NS;
  var parseNumberText = API.parseNumberText;
  var supported = API.hitSupported;
  var property = API.hitProperty;
  var readPoint = API.hitReadPoint;
  var pointSegmentDistanceSquared = API.hitPointSegmentDistanceSquared;
  var TWO_PI = 2 * Math.PI;

  function tangentAt(segment: SvgSegment, t: number): SvgPoint {
    if (segment.type === 'line') {
      return { x: segment.x1 - segment.x0, y: segment.y1 - segment.y0 };
    }
    if (segment.type === 'quad') {
      var u = 1 - t;
      return {
        x: 2 * u * (segment.cx - segment.x0) + 2 * t * (segment.x1 - segment.cx),
        y: 2 * u * (segment.cy - segment.y0) + 2 * t * (segment.y1 - segment.cy),
      };
    }
    if (segment.type === 'cubic') {
      var w = 1 - t;
      return {
        x:
          3 * w * w * (segment.c1x - segment.x0) +
          6 * w * t * (segment.c2x - segment.c1x) +
          3 * t * t * (segment.x1 - segment.c2x),
        y:
          3 * w * w * (segment.c1y - segment.y0) +
          6 * w * t * (segment.c2y - segment.c1y) +
          3 * t * t * (segment.y1 - segment.c2y),
      };
    }
    var angle = segment.theta1 + segment.delta * t;
    var cosA = Math.cos(angle),
      sinA = Math.sin(angle);
    return {
      x: (-segment.rx * sinA * segment.cosPhi - segment.ry * cosA * segment.sinPhi) * segment.delta,
      y: (-segment.rx * sinA * segment.sinPhi + segment.ry * cosA * segment.cosPhi) * segment.delta,
    };
  }
  function unit(vector: SvgPoint, fallback?: SvgPoint): SvgPoint {
    var length = Math.hypot(vector.x, vector.y);
    if (length < 1e-12) {
      vector = fallback || { x: 0, y: 0 };
      length = Math.hypot(vector.x, vector.y);
      if (length < 1e-12) return { x: 0, y: 0 };
    }
    return { x: vector.x / length, y: vector.y / length };
  }
  function directionAt(segment: SvgSegment, t: number): SvgPoint {
    return unit(tangentAt(segment, t), { x: segment.x1 - segment.x0, y: segment.y1 - segment.y0 });
  }
  function positiveModulo(value: number, period: number): number {
    var result = value % period;
    return result < 0 ? result + period : result;
  }
  function isFullArc(segment: SvgSegment): boolean {
    return Math.abs(segment.delta) >= TWO_PI - 1e-7;
  }
  function isCircularArc(segment: SvgSegment): boolean {
    var scale = Math.max(1, Math.abs(segment.rx), Math.abs(segment.ry));
    return Math.abs(segment.rx - segment.ry) <= 1e-9 * scale;
  }
  function lineInfo(segment: SvgSegment, point: SvgPoint): SvgSegmentInfo {
    var dx = segment.x1 - segment.x0,
      dy = segment.y1 - segment.y0;
    var lengthSquared = dx * dx + dy * dy;
    if (!(lengthSquared > 0)) {
      return {
        distance: Math.hypot(point.x - segment.x0, point.y - segment.y0),
        t: 0,
        along: 0,
        interior: false,
      };
    }
    var raw = ((point.x - segment.x0) * dx + (point.y - segment.y0) * dy) / lengthSquared;
    var t = Math.min(1, Math.max(0, raw));
    var x = segment.x0 + dx * t,
      y = segment.y0 + dy * t;
    return {
      distance: Math.hypot(point.x - x, point.y - y),
      t: t,
      along: API.segmentLength(segment) * t,
      interior: raw >= 0 && raw <= 1,
    };
  }
  function circleInfo(segment: SvgSegment, point: SvgPoint): SvgSegmentInfo {
    var dx = point.x - segment.cx,
      dy = point.y - segment.cy;
    var phase = Math.atan2(dy, dx) - segment.theta1;
    phase = segment.delta >= 0 ? positiveModulo(phase, TWO_PI) : -positiveModulo(-phase, TWO_PI);
    var t = Math.min(1, Math.max(0, phase / segment.delta));
    return {
      distance: Math.abs(Math.hypot(dx, dy) - segment.rx),
      t: t,
      along: API.segmentRangeLength(segment, 0, t),
      interior: true,
    };
  }
  function numericInfo(segment: SvgSegment, point: SvgPoint): SvgSegmentInfo {
    var steps = segment.type === 'arc' ? 96 : segment.type === 'cubic' ? 48 : 32;
    function squared(t: number): number {
      var sample = API.segmentAt(segment, t);
      var dx = point.x - sample.x,
        dy = point.y - sample.y;
      return dx * dx + dy * dy;
    }
    var bestIndex = 0,
      best = squared(0);
    for (var index = 1; index <= steps; index++) {
      var value = squared(index / steps);
      if (value < best) {
        best = value;
        bestIndex = index;
      }
    }
    var low = Math.max(0, (bestIndex - 1) / steps);
    var high = Math.min(1, (bestIndex + 1) / steps);
    for (var iteration = 0; iteration < 24; iteration++) {
      var first = low + (high - low) / 3;
      var second = high - (high - low) / 3;
      if (squared(first) < squared(second)) high = second;
      else low = first;
    }
    var t = (low + high) / 2;
    var distanceSquared = squared(t);
    var interior = true;
    if (!isFullArc(segment)) {
      var startSquared = squared(0);
      var endSquared = squared(1);
      if (startSquared <= distanceSquared && startSquared <= endSquared) {
        t = 0;
        distanceSquared = startSquared;
      } else if (endSquared <= distanceSquared) {
        t = 1;
        distanceSquared = endSquared;
      }
      if (t === 0 || t === 1) {
        var closest = API.segmentAt(segment, t);
        var direction = directionAt(segment, t);
        var projection = (point.x - closest.x) * direction.x + (point.y - closest.y) * direction.y;
        interior = t === 0 ? projection >= 0 : projection <= 0;
      }
    }
    return {
      distance: Math.sqrt(distanceSquared),
      t: t,
      along: API.segmentRangeLength(segment, 0, t),
      interior: interior,
    };
  }
  function segmentInfo(segment: SvgSegment, point: SvgPoint): SvgSegmentInfo {
    if (segment.type === 'line') return lineInfo(segment, point);
    if (segment.type === 'arc' && isFullArc(segment) && isCircularArc(segment)) {
      return circleInfo(segment, point);
    }
    return numericInfo(segment, point);
  }

  function normalizedDiagonal(element: unknown): number {
    var viewport = API.viewportSize(element);
    return Math.hypot(viewport.width, viewport.height) / Math.sqrt(2);
  }
  function dashDetails(element: SvgStrokeElement): SvgDash | null {
    var text = property(element, 'stroke-dasharray', 'none');
    if (/^none$/i.test(text)) return null;
    var basis = normalizedDiagonal(element);
    var tokens = text.split(/[\s,]+/).filter(function (item: string) {
      return item !== '';
    });
    if (tokens.length === 0) return null;
    var values: number[] = [];
    for (var index = 0; index < tokens.length; index++) {
      var value = parseNumberText(tokens[index]!, basis);
      if (value === null || !Number.isFinite(value) || value < 0) return null;
      values.push(value);
    }
    if (values.length % 2 === 1) values = values.concat(values);
    var period = 0;
    for (var pos = 0; pos < values.length; pos++) period += values[pos]!;
    if (!(period > 0)) return null;
    var offset = parseNumberText(property(element, 'stroke-dashoffset', '0'), basis);
    return { values: values, period: period, offset: offset === null ? 0 : offset };
  }
  function dashIsOn(dash: SvgDash, distance: number): boolean {
    var position = positiveModulo(distance + dash.offset, dash.period);
    var sum = 0;
    for (var index = 0; index < dash.values.length; index++) {
      var length = dash.values[index]!;
      if (position < sum + length) return index % 2 === 0;
      sum += length;
    }
    return false;
  }
  function transformScale(element: SvgStrokeElement): number {
    if (typeof API.screenMatrixFor === 'function') {
      var screen = API.screenMatrixFor(element)!;
      var screenDet = Math.abs(screen[0] * screen[3] - screen[1] * screen[2]);
      if (screenDet > 1e-12) return Math.sqrt(screenDet);
    }
    var matrix: SvgMatrix = [1, 0, 0, 1, 0, 0];
    var node: SvgStrokeElement | null | undefined = element;
    while (node && node.nodeType === 1 && node.namespaceURI === SVG_NS) {
      var transform = API.elementTransform(node);
      if (transform !== null) matrix = API.multiplyMatrix(matrix, transform);
      if (node.localName === 'svg') break;
      node = node.parentNode;
    }
    var determinant = Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]);
    return determinant > 1e-12 ? Math.sqrt(determinant) : 1;
  }
  function strokeConfig(
    element: SvgStrokeElement,
    geometry: SvgStrokeGeometry,
    ignorePaint?: boolean,
  ): SvgStrokeConfig | null {
    var stroke = property(element, 'stroke', '');
    if (!ignorePaint && (stroke === '' || /^none$/i.test(stroke))) return null;
    var basis = normalizedDiagonal(element);
    var width = parseNumberText(property(element, 'stroke-width', '1'), basis);
    if (width === null) width = 1;
    if (!(width > 0)) return null;
    var half = width / 2;
    if (property(element, 'vector-effect', 'none').toLowerCase() === 'non-scaling-stroke') {
      half /= transformScale(element);
    }
    var linecap = property(element, 'stroke-linecap', 'butt').toLowerCase();
    if (linecap !== 'round' && linecap !== 'square') linecap = 'butt';
    var linejoin = property(element, 'stroke-linejoin', 'miter').toLowerCase();
    if (linejoin !== 'round' && linejoin !== 'bevel') linejoin = 'miter';
    var miterLimit = parseNumberText(property(element, 'stroke-miterlimit', '4'));
    if (miterLimit === null || !(miterLimit >= 1)) miterLimit = 4;
    var dash = dashDetails(element);
    var pathLength = parseNumberText(element.getAttribute('pathLength'));
    var total = API.geometryTotal(geometry);
    var dashScale = 1;
    if (pathLength !== null && pathLength > 0 && total > 0) {
      dashScale = pathLength / total;
    }
    var box = geometry.box;
    var offset = box ? Math.max(Math.abs(box.x), Math.abs(box.y)) : 0;
    return {
      half: half,
      linecap: linecap,
      linejoin: linejoin,
      miterLimit: miterLimit,
      dash: dash,
      dashScale: dashScale,
      tolerance: 1e-7 * Math.max(1, half) + 1e-12 * offset,
    };
  }

  function pointInClosedPolygon(points: SvgPoint[], point: SvgPoint, tolerance: number): boolean {
    var inside = false;
    for (var index = 0; index < points.length; index++) {
      var first = points[index]!;
      var second = points[(index + 1) % points.length]!;
      if (pointSegmentDistanceSquared(point, first, second) <= tolerance * tolerance) {
        return true;
      }
      if (first.y > point.y !== second.y > point.y) {
        var x = first.x + ((point.y - first.y) * (second.x - first.x)) / (second.y - first.y);
        if (point.x < x) inside = !inside;
      }
    }
    return inside;
  }
  function joinHit(
    vertex: SvgPoint,
    entering: SvgPoint,
    leaving: SvgPoint,
    point: SvgPoint,
    config: SvgStrokeConfig,
  ): boolean {
    var cross = entering.x * leaving.y - entering.y * leaving.x;
    if (Math.abs(cross) < 1e-12) return false;
    var half = config.half;
    var side = cross > 0 ? 1 : -1;
    var n1 = { x: entering.y * side, y: -entering.x * side };
    var n2 = { x: leaving.y * side, y: -leaving.x * side };
    var first = { x: vertex.x + n1.x * half, y: vertex.y + n1.y * half };
    var second = { x: vertex.x + n2.x * half, y: vertex.y + n2.y * half };
    if (config.linejoin === 'round') {
      return Math.hypot(point.x - vertex.x, point.y - vertex.y) <= half + config.tolerance;
    }
    var polygon = [vertex, first, second];
    var cosine = Math.max(-1, Math.min(1, -(entering.x * leaving.x + entering.y * leaving.y)));
    var sinHalf = Math.sin(Math.acos(cosine) / 2);
    var ratio = sinHalf > 1e-12 ? 1 / sinHalf : Infinity;
    if (config.linejoin === 'miter' && ratio <= config.miterLimit + 1e-9) {
      var along = ((second.x - first.x) * leaving.y - (second.y - first.y) * leaving.x) / cross;
      var tip = { x: first.x + entering.x * along, y: first.y + entering.y * along };
      polygon = [vertex, first, tip, second];
    }
    return pointInClosedPolygon(polygon, point, config.tolerance);
  }
  function capHit(
    vertex: SvgPoint,
    tangent: SvgPoint,
    outwardSign: number,
    point: SvgPoint,
    config: SvgStrokeConfig,
  ): boolean {
    if (config.linecap === 'butt') return false;
    var dx = point.x - vertex.x,
      dy = point.y - vertex.y;
    var length = Math.hypot(tangent.x, tangent.y);
    if (length < 1e-12) {
      return config.linecap === 'round' && Math.hypot(dx, dy) <= config.half + config.tolerance;
    }
    var ox = (tangent.x / length) * outwardSign;
    var oy = (tangent.y / length) * outwardSign;
    var along = dx * ox + dy * oy;
    if (along < 0) return false;
    var limit = config.half + config.tolerance;
    if (config.linecap === 'square') {
      var perpendicular = Math.abs(dx * oy - dy * ox);
      return along <= limit && perpendicular <= limit;
    }
    return dx * dx + dy * dy <= limit * limit;
  }
  function strokeSubpath(subpath: SvgSubpath, point: SvgPoint, config: SvgStrokeConfig): boolean {
    var segments = subpath.segments || [];
    if (segments.length === 0) return false;
    var cumulative = 0;
    for (var index = 0; index < segments.length; index++) {
      var segment = segments[index]!;
      var info = segmentInfo(segment, point);
      if (info.interior && info.distance <= config.half + config.tolerance) {
        var distance = (cumulative + info.along) * config.dashScale;
        if (config.dash === null || dashIsOn(config.dash, distance)) {
          return true;
        }
      }
      cumulative += API.segmentLength(segment);
    }
    if (config.dash !== null) return false;
    if (!subpath.closed) {
      var firstSegment = segments[0]!;
      var lastSegment = segments[segments.length - 1]!;
      if (
        capHit(
          { x: firstSegment.x0, y: firstSegment.y0 },
          directionAt(firstSegment, 0),
          -1,
          point,
          config,
        )
      ) {
        return true;
      }
      if (
        capHit(
          { x: lastSegment.x1, y: lastSegment.y1 },
          directionAt(lastSegment, 1),
          1,
          point,
          config,
        )
      ) {
        return true;
      }
    }
    for (var join = 0; join < segments.length - 1; join++) {
      var previous = segments[join]!,
        next = segments[join + 1]!;
      if (
        joinHit(
          { x: previous.x1, y: previous.y1 },
          directionAt(previous, 1),
          directionAt(next, 0),
          point,
          config,
        )
      ) {
        return true;
      }
    }
    if (subpath.closed && segments.length > 1) {
      var last = segments[segments.length - 1]!;
      var first = segments[0]!;
      if (
        joinHit(
          { x: last.x1, y: last.y1 },
          directionAt(last, 1),
          directionAt(first, 0),
          point,
          config,
        )
      ) {
        return true;
      }
    }
    return false;
  }
  function pointInStrokeGeometry(
    geometry: SvgStrokeGeometry,
    config: SvgStrokeConfig,
    point: SvgPoint,
  ): boolean {
    var subpaths = geometry.subpaths || [];
    for (var index = 0; index < subpaths.length; index++) {
      if (strokeSubpath(subpaths[index]!, point, config)) return true;
    }
    return false;
  }

  API.installMethod(
    'isPointInStroke',
    supported,
    function (this: SvgStrokeElement, value: unknown) {
      var point = readPoint(value);
      if (point === null) return false;
      var geometry = API.shapeGeometry(this);
      if (geometry === null) return false;
      var config = strokeConfig(this, geometry);
      if (config === null) return false;
      return pointInStrokeGeometry(geometry, config, point);
    },
  );
  API.pointInStrokeElement = function (element: SvgStrokeElement, point: SvgPoint) {
    var geometry = API.shapeGeometry(element);
    if (geometry === null) return false;
    var config = strokeConfig(element, geometry, false);
    if (config === null) return false;
    return pointInStrokeGeometry(geometry, config, point);
  };
  API.pointInStrokeArea = function (element: SvgStrokeElement, point: SvgPoint) {
    var geometry = API.shapeGeometry(element);
    if (geometry === null) return false;
    var config = strokeConfig(element, geometry, true);
    if (config === null) return false;
    return pointInStrokeGeometry(geometry, config, point);
  };
})();
