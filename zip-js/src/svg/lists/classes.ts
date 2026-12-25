// The SVG list classes: length, number, point, string and transform lists.

import { host as zipHost } from 'zip:host';
import { defineListMethods } from './list-methods';
import { installAnimatedList } from './list-reflect';
import { LIST_STATE, REGISTRY, cacheFor, makeList, syncList, synchronize } from './list-state';

zipHost.__zipSvgInterfaceNamed('SVGLengthList');
zipHost.__zipSvgInterfaceNamed('SVGNumberList');
zipHost.__zipSvgInterfaceNamed('SVGPointList');
zipHost.__zipSvgInterfaceNamed('SVGStringList');
zipHost.__zipSvgInterfaceNamed('SVGTransformList');

defineListMethods(globalThis.SVGLengthList.prototype, 'length');
defineListMethods(globalThis.SVGNumberList.prototype, 'number');
defineListMethods(globalThis.SVGPointList.prototype, 'point');
defineListMethods(globalThis.SVGStringList.prototype, 'string');
defineListMethods(globalThis.SVGTransformList.prototype, 'transform');

zipHost.__zipSvgAnimatedLengthList = installAnimatedList(
  globalThis.SVGAnimatedLengthList.prototype,
  'length',
  globalThis.SVGLengthList.prototype,
);
zipHost.__zipSvgAnimatedNumberList = installAnimatedList(
  globalThis.SVGAnimatedNumberList.prototype,
  'number',
  globalThis.SVGNumberList.prototype,
);
zipHost.__zipSvgAnimatedTransformList = installAnimatedList(
  globalThis.SVGAnimatedTransformList.prototype,
  'transform',
  globalThis.SVGTransformList.prototype,
);

zipHost.__zipSvgPointList = function (element: unknown, attr: unknown) {
  return cacheFor(element, 'points:' + attr, function () {
    return makeList('point', globalThis.SVGPointList.prototype, element, attr, false);
  });
};
zipHost.__zipSvgAnimatedPointList = function (element: unknown, attr: unknown) {
  return cacheFor(element, 'animatedPoints:' + attr, function () {
    return makeList('point', globalThis.SVGPointList.prototype, element, attr, true);
  });
};
zipHost.__zipSvgStringList = function (element: unknown, attr: unknown) {
  return cacheFor(element, 'stringList:' + attr, function () {
    return makeList('string', globalThis.SVGStringList.prototype, element, attr, false);
  });
};
zipHost.__zipSvgSyncList = syncList;

zipHost.__zipSvgAttributeChanged = function (element: unknown, name: unknown) {
  var map = REGISTRY.get(element as object);
  if (map === undefined) return;
  var lists = map[String(name).toLowerCase()];
  if (lists === undefined) return;
  var copy = lists.slice();
  for (var index = 0; index < copy.length; index++) {
    synchronize(LIST_STATE.get(copy[index] as unknown as object)!);
  }
};
