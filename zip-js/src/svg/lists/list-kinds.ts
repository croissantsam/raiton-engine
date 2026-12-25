// Item adapters for each kind of SVG list.

import { host as zipHost } from 'zip:host';
import type { ListItem, ListKind } from './list-types';
import {
  formatNumber,
  parseLengthList,
  parseNumberList,
  parsePointList,
  parseStringList,
  parseTransformList,
} from './list-grammar';

export var KINDS: Record<string, ListKind> = {
  number: {
    parse: parseNumberList,
    constructor: function () {
      return globalThis.SVGNumber as unknown as new (...args: unknown[]) => object;
    },
    make: function (value: unknown) {
      return zipHost.__zipSvgMakeNumber(value) as ListItem;
    },
    write: function (item: ListItem, value: unknown) {
      zipHost.__zipSvgNumberWriteRaw(item, value);
    },
    clone: function (item: ListItem) {
      return zipHost.__zipSvgNumberClone(item) as ListItem;
    },
    bind: function (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) {
      zipHost.__zipSvgNumberBind(item, guard, changed);
    },
    format: function (item: ListItem) {
      return formatNumber(zipHost.__zipSvgNumberRead(item) as number);
    },
  },
  length: {
    parse: parseLengthList,
    constructor: function () {
      return globalThis.SVGLength as unknown as new (...args: unknown[]) => object;
    },
    make: function (value: unknown) {
      return zipHost.__zipSvgMakeLength(value) as ListItem;
    },
    write: function (item: ListItem, value: unknown) {
      zipHost.__zipSvgLengthWriteRaw(item, value);
    },
    clone: function (item: ListItem) {
      return zipHost.__zipSvgLengthClone(item) as ListItem;
    },
    bind: function (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) {
      zipHost.__zipSvgLengthBind(item, guard, changed);
    },
    format: function (item: ListItem) {
      return String(item.valueAsString);
    },
  },
  point: {
    parse: parsePointList,
    constructor: function () {
      return globalThis.SVGPoint as unknown as new (...args: unknown[]) => object;
    },
    make: function (value: unknown) {
      return zipHost.__zipSvgMakePoint(
        (value as { x: unknown; y: unknown }).x,
        (value as { x: unknown; y: unknown }).y,
      ) as ListItem;
    },
    write: function (item: ListItem, value: unknown) {
      zipHost.__zipSvgPointWriteRaw(item, value);
    },
    clone: function (item: ListItem) {
      return zipHost.__zipSvgPointClone(item) as ListItem;
    },
    bind: function (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) {
      zipHost.__zipSvgPointBind(item, guard, changed);
    },
    format: function (item: ListItem) {
      var point = zipHost.__zipSvgPointRead(item) as { x: number; y: number };
      return formatNumber(point.x) + ',' + formatNumber(point.y);
    },
  },
  transform: {
    parse: parseTransformList,
    constructor: function () {
      return globalThis.SVGTransform as unknown as new (...args: unknown[]) => object;
    },
    make: function (value: unknown) {
      var item = zipHost.__zipSvgMakeTransform() as ListItem;
      zipHost.__zipSvgTransformWriteRaw(item, value);
      return item;
    },
    write: function (item: ListItem, value: unknown) {
      zipHost.__zipSvgTransformWriteRaw(item, value);
    },
    clone: function (item: ListItem) {
      return zipHost.__zipSvgTransformClone(item) as ListItem;
    },
    bind: function (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) {
      zipHost.__zipSvgTransformBind(item, guard, changed);
    },
    format: function (item: ListItem) {
      var raw = zipHost.__zipSvgTransformRead(item) as {
        a: number;
        b: number;
        c: number;
        d: number;
        e: number;
        f: number;
      };
      return (
        'matrix(' + [raw.a, raw.b, raw.c, raw.d, raw.e, raw.f].map(formatNumber).join(',') + ')'
      );
    },
  },
  string: {
    parse: parseStringList,
  } as ListKind,
};
