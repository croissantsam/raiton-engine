// Prototype methods of the SVG list classes.

import { host as zipHost } from 'zip:host';
import { accessor, define, namedFunction } from './list-dom';
import {
  listState,
  publicAppendItem,
  publicClear,
  publicConsolidate,
  publicGetItem,
  publicInitialize,
  publicInsertItemBefore,
  publicRemoveItem,
  publicReplaceItem,
  synchronize,
} from './list-state';

export function defineListMethods(prototype: object, kind: string): void {
  accessor(prototype, 'numberOfItems', function (this: unknown) {
    var state = listState(this);
    synchronize(state);
    return state.items.length;
  });
  accessor(prototype, 'length', function (this: unknown) {
    var state = listState(this);
    synchronize(state);
    return state.items.length;
  });
  define(prototype, 'clear', function (this: unknown) {
    publicClear(this);
  });
  define(prototype, 'initialize', function (this: unknown, value: unknown) {
    if (arguments.length < 1) throw new TypeError('initialize needs 1 argument.');
    return publicInitialize(this, value);
  });
  define(prototype, 'getItem', function (this: unknown, index: unknown) {
    if (arguments.length < 1) throw new TypeError('getItem needs 1 argument.');
    return publicGetItem(this, index);
  });
  define(prototype, 'insertItemBefore', function (this: unknown, value: unknown, index: unknown) {
    if (arguments.length < 2) throw new TypeError('insertItemBefore needs 2 arguments.');
    return publicInsertItemBefore(this, value, index);
  });
  define(prototype, 'replaceItem', function (this: unknown, value: unknown, index: unknown) {
    if (arguments.length < 2) throw new TypeError('replaceItem needs 2 arguments.');
    return publicReplaceItem(this, value, index);
  });
  define(prototype, 'removeItem', function (this: unknown, index: unknown) {
    if (arguments.length < 1) throw new TypeError('removeItem needs 1 argument.');
    return publicRemoveItem(this, index);
  });
  define(prototype, 'appendItem', function (this: unknown, value: unknown) {
    if (arguments.length < 1) throw new TypeError('appendItem needs 1 argument.');
    return publicAppendItem(this, value);
  });
  if (kind === 'transform') {
    define(prototype, 'consolidate', function (this: unknown) {
      return publicConsolidate(this);
    });
    define(prototype, 'createSVGTransformFromMatrix', function (this: unknown) {
      listState(this);
      var matrix = arguments.length > 0 ? arguments[0] : undefined;
      return zipHost.__zipSvgMakeTransform(matrix);
    });
  }
}
