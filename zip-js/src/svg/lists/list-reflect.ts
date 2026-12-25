// Reflected list properties and animated list wrappers.

import { accessor } from './list-dom';
import { CACHE, LIST_STATE, cacheFor, makeList, synchronize } from './list-state';

var ANIMATED_LIST_STATE = new WeakMap<object, { base: object; anim: object }>();
export function installAnimatedList(
  prototype: object,
  kind: string,
  listPrototype: object,
): (element: unknown, attr: unknown) => unknown {
  accessor(prototype, 'baseVal', function (this: unknown) {
    var state = ANIMATED_LIST_STATE.get(this as object)!;
    synchronize(LIST_STATE.get(state.base)!);
    return state.base;
  });
  accessor(prototype, 'animVal', function (this: unknown) {
    var state = ANIMATED_LIST_STATE.get(this as object)!;
    synchronize(LIST_STATE.get(state.anim)!);
    return state.anim;
  });
  return function (element: unknown, attr: unknown) {
    var map = CACHE.get(element as object);
    var key = 'animated:' + kind + ':' + attr;
    if (map !== undefined && map[key] !== undefined) return map[key];
    var wrapper = Object.create(prototype) as object;
    var base = makeList(kind, listPrototype, element, attr, false);
    var anim = makeList(kind, listPrototype, element, attr, true);
    ANIMATED_LIST_STATE.set(wrapper, { base: base, anim: anim });
    return cacheFor(element, key, function () {
      return wrapper;
    });
  };
}
