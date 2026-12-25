import { host as zipHost } from 'zip:host';
import type { PathGeometry } from './types';
import {
  API,
  geometryPoint,
  geometryTotal,
  invalidState,
  segmentLength,
  startPointOf,
} from './math';
import { pathCommands, setPathData, supportedGeometry } from './path-data';
import { geometryPointAt, segmentCommandAtLength, segmentAt, segmentRangeLength } from './segments';

/** Installs the path length and path data methods on the shared API. */
export function installPathMethods(): void {
  API.geometryPointAt = geometryPointAt;
  API.pathPointAt = function (data: unknown, fraction: unknown) {
    var geometry = zipHost.__zipSvgPathGeometry(data) as PathGeometry | null;
    return geometryPointAt(geometry, fraction);
  };
  (zipHost as unknown as { __zipSvgPathPointAt: unknown }).__zipSvgPathPointAt = API.pathPointAt;
  API.geometryTotal = geometryTotal;
  API.segmentLength = segmentLength;
  API.segmentAt = segmentAt;
  API.segmentRangeLength = segmentRangeLength;

  API.installMethod('getTotalLength', supportedGeometry, function () {
    return geometryTotal(API.shapeGeometry(this));
  });
  API.installMethod('getPointAtLength', supportedGeometry, function (distance: unknown) {
    var geometry = API.shapeGeometry(this);
    if (geometry === null) throw invalidState();
    var total = geometryTotal(geometry);
    var start = startPointOf(geometry);
    if (!(total > 0) && start === null) throw invalidState();
    var amount = Number(distance);
    if (!Number.isFinite(amount)) amount = 0;
    var point = geometryPoint(geometry, amount);
    if (point === null) throw invalidState();
    return zipHost.__zipSvgMakePoint(point.x, point.y);
  });
  API.installMethod(
    'getPathData',
    function (element) {
      return element.localName === 'path';
    },
    function (options: unknown) {
      return pathCommands(this, options);
    },
  );
  API.installMethod(
    'setPathData',
    function (element) {
      return element.localName === 'path';
    },
    function (data: unknown) {
      setPathData(this, data);
    },
  );

  API.installMethod(
    'getPathSegmentAtLength',
    function (element) {
      return element.localName === 'path';
    },
    function (distance: unknown) {
      return segmentCommandAtLength(this, distance);
    },
  );
}
