import { host as zipHost } from 'zip:host';
import {
  BITMAP_CONTEXTS,
  BITMAP_DATA,
  CONTEXTS,
  IMAGEBITMAP_DATA,
  OFFSCREEN_DATA,
  PLACEHOLDERS,
  bytesToBase64,
  contextData,
  domError,
  encodePng,
  ensureSurface,
  ownerSize,
  resetCanvasState,
} from './canvas-state';
import type { CanvasContextLike, CanvasData, CanvasOwner, SurfaceData } from './color-base';
import { requestContext } from './context';
import { hasOpenLayer } from './filter-layer';

// --- ImageBitmap and OffscreenCanvas ---

export function ImageBitmap() {
  throw new TypeError('Illegal constructor');
}

export function ImageBitmapRenderingContext() {
  throw new TypeError('Illegal constructor');
}

export function newBitmapRenderingContext(owner: CanvasOwner): CanvasContextLike {
  var ctx = Object.create(ImageBitmapRenderingContext.prototype);
  var data = { owner: owner, presentation: null, clean: true };
  BITMAP_DATA.set(ctx, data);
  BITMAP_CONTEXTS.set(owner, ctx);
  return ctx;
}

export function createImageBitmapInstance(
  width: number,
  height: number,
  data: Uint8ClampedArray,
  clean?: boolean,
) {
  var bitmap = Object.create(ImageBitmap.prototype);
  var info = { width: width, height: height, data: data, clean: clean !== false };
  IMAGEBITMAP_DATA.set(bitmap, info);
  return bitmap;
}

// The bitmaprenderer canvas is not origin-clean once it consumed a bitmap
// that was not origin-clean. The flag never goes back to true on that canvas.
export function bitmapTainted(owner: CanvasOwner): boolean {
  var ctx = BITMAP_CONTEXTS.get(owner);
  if (ctx === undefined) return false;
  var data = BITMAP_DATA.get(ctx);
  return data !== undefined && data.clean === false;
}

export function OffscreenCanvas(this: Record<string, unknown>, width: unknown, height: unknown) {
  if (!(this instanceof OffscreenCanvas)) {
    throw new TypeError("Failed to construct 'OffscreenCanvas': use new");
  }
  if (arguments.length < 2) {
    throw new TypeError("Failed to construct 'OffscreenCanvas': 2 arguments required");
  }
  OFFSCREEN_DATA.set(this, {
    width: enforcedUnsignedLong(width, 'width'),
    height: enforcedUnsignedLong(height, 'height'),
  });
  Object.defineProperty(this, '__zipOffscreen', { value: true });
}

// An IDL unsigned long with [EnforceRange]: out-of-range and non-finite values
// throw a TypeError, and a finite value is truncated toward zero.
export function enforcedUnsignedLong(value: unknown, name: string): number {
  var number = Number(value);
  if (!isFinite(number)) throw new TypeError('the ' + name + ' is out of range');
  number = number < 0 ? Math.ceil(number) : Math.floor(number);
  if (number < 0 || number > 4294967295) {
    throw new TypeError('the ' + name + ' is out of range');
  }
  return number;
}

export function resetOwnerContext(owner: CanvasOwner) {
  var bitmap = BITMAP_CONTEXTS.get(owner);
  if (bitmap !== undefined) {
    var bitmapData = BITMAP_DATA.get(bitmap);
    if (bitmapData !== undefined) bitmapData.presentation = null;
    return;
  }
  var ctx = CONTEXTS.get(owner);
  if (ctx === undefined) return;
  var data = CONTEXT_DATA_OF(ctx);
  var size = ownerSize(owner);
  resetCanvasState(data, size[0]!, size[1]!);
  data.stack = [];
}

export function bitmapPresentation(owner: CanvasOwner): SurfaceData | null {
  var ctx = BITMAP_CONTEXTS.get(owner);
  if (ctx === undefined) return null;
  var data = BITMAP_DATA.get(ctx);
  var size = ownerSize(owner);
  if (data !== undefined && data.presentation !== null) {
    var info = data.presentation;
    return {
      width: info.width,
      height: info.height,
      data: info.data,
      clean: info.clean !== false && data.clean !== false,
    };
  }
  if (size[0]! < 0 || size[1]! < 0) return null;
  var blank = new Uint8ClampedArray(size[0]! * size[1]! * 4);
  return {
    width: size[0]!,
    height: size[1]!,
    data: blank,
    clean: data === undefined ? true : data.clean !== false,
  };
}

export function CONTEXT_DATA_OF(ctx: CanvasContextLike): CanvasData {
  return ctx.__zipData as CanvasData;
}

export function surfaceSnapshot(owner: CanvasOwner): SurfaceData {
  var size = ownerSize(owner);
  var ctx = CONTEXTS.get(owner);
  if (ctx !== undefined) {
    var data = ensureSurface(ctx);
    if (
      !data.surface.invalid &&
      data.surface.width === size[0]! &&
      data.surface.height === size[1]!
    ) {
      return {
        width: data.surface.width,
        height: data.surface.height,
        data: data.surface.data,
      };
    }
  }
  var presented = bitmapPresentation(owner);
  if (presented !== null) {
    return { width: presented.width, height: presented.height, data: presented.data };
  }
  var blank = new Uint8ClampedArray(size[0]! * size[1]! * 4);
  if (ctx === undefined && size[0]! * size[1]! <= 16777216) {
    var probe = contextDataFor(owner);
    if (probe === undefined) {
      blank = new Uint8ClampedArray(size[0]! * size[1]! * 4);
    }
  }
  return { width: size[0]!, height: size[1]!, data: blank };
}

export function contextDataFor(owner: CanvasOwner): CanvasData | undefined {
  var ctx = CONTEXTS.get(owner);
  if (ctx === undefined) return undefined;
  return contextData(ctx);
}

// --- HTMLCanvasElement methods and size ---

export function canvasElementOf(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    (value as { localName?: unknown }).localName === 'canvas'
  );
}

export function installCanvasMethods(prototype: object) {
  Object.defineProperty(prototype, 'transferControlToOffscreen', {
    value: function transferControlToOffscreen(this: CanvasOwner) {
      if (!canvasElementOf(this)) return undefined;
      if (PLACEHOLDERS.has(this) || CONTEXTS.has(this) || BITMAP_CONTEXTS.has(this)) {
        throw domError('InvalidStateError', 'the canvas already has a context or placeholder');
      }
      var size = ownerSize(this);
      var offscreen = new (OffscreenCanvas as unknown as new (
        width: number,
        height: number,
      ) => CanvasOwner)(size[0]!, size[1]!);
      PLACEHOLDERS.set(this, offscreen);
      return offscreen;
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(prototype, 'captureStream', {
    value: function captureStream(this: CanvasOwner, rate: unknown) {
      void rate;
      if (!canvasElementOf(this)) return undefined;
      if (typeof globalThis.MediaStream !== 'function') return null;
      var stream = new globalThis.MediaStream();
      var TrackCtor = globalThis.MediaStreamTrack as unknown as
        | { new (kind: string, source: unknown): unknown }
        | undefined;
      if (typeof TrackCtor === 'function') {
        stream.addTrack(new TrackCtor('video', this) as MediaStreamTrack);
      }
      return stream;
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(prototype, 'getContext', {
    value: function getContext(this: CanvasOwner, type: unknown, options: unknown) {
      if (!canvasElementOf(this)) return undefined;
      var host = zipHost as unknown as { __zipRealmGlobalOf?: (object: unknown) => unknown };
      if (typeof host.__zipRealmGlobalOf === 'function') {
        var realm = host.__zipRealmGlobalOf(this) as Record<
          string,
          { prototype?: Record<string, unknown> }
        > | null;
        if (realm !== null && realm !== undefined && (realm as unknown) !== globalThis) {
          var theirProto = realm['HTMLCanvasElement']?.prototype ?? realm['Element']?.prototype;
          var theirs = theirProto !== undefined ? theirProto['getContext'] : undefined;
          if (typeof theirs === 'function' && theirs !== getContext) {
            return (theirs as (this: CanvasOwner, ...args: unknown[]) => unknown).apply(
              this,
              arguments as unknown as unknown[],
            );
          }
        }
      }
      return requestContext(this, type, options, arguments.length);
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(prototype, 'toDataURL', {
    value: function toDataURL(this: CanvasOwner, type: unknown, quality: unknown) {
      if (!canvasElementOf(this)) return undefined;
      if (hasOpenLayer(this)) {
        throw domError('InvalidStateError', 'a layer is open');
      }
      var dataUrlContext = CONTEXTS.get(this);
      if (
        bitmapTainted(this) ||
        (dataUrlContext &&
          dataUrlContext.__zipData &&
          dataUrlContext.__zipData.surface &&
          dataUrlContext.__zipData.surface.tainted)
      ) {
        throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
      }
      var snapshot = surfaceSnapshot(this);
      var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
      void type;
      void quality;
      return 'data:image/png;base64,' + bytesToBase64(png);
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(prototype, 'toBlob', {
    value: function toBlob(this: CanvasOwner, callback: unknown, type: unknown, quality: unknown) {
      if (!canvasElementOf(this)) return undefined;
      if (typeof callback !== 'function') {
        throw new TypeError("Failed to execute 'toBlob': the callback is not a function");
      }
      if (hasOpenLayer(this)) {
        throw domError('InvalidStateError', 'a layer is open');
      }
      var blobContext = CONTEXTS.get(this);
      if (
        bitmapTainted(this) ||
        (blobContext &&
          blobContext.__zipData &&
          blobContext.__zipData.surface &&
          blobContext.__zipData.surface.tainted)
      ) {
        throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
      }
      var owner = this;
      void type;
      void quality;
      void Promise.resolve().then(function () {
        var blob = null;
        try {
          if (typeof globalThis.Blob === 'function') {
            var snapshot = surfaceSnapshot(owner);
            var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
            blob = new globalThis.Blob([png as unknown as BlobPart], { type: 'image/png' });
          }
        } catch (error) {
          blob = null;
        }
        (callback as (blob: unknown) => void)(blob);
      });
      return undefined;
    },
    writable: true,
    configurable: true,
  });
}

// The `width` and `height` accessors come from the HTML reflection table,
// which installs them on `Element.prototype` and reads the tag, so an element
// made by a creator inherits them through `HTMLCanvasElement.prototype`. The
// surface reads the attributes again and resets lazily when they change. A
// write through the property resets the context at once, even when the value
// stays the same, as the canvas standard says.
export function installCanvasReset() {
  ['width', 'height'].forEach(function (name) {
    var descriptor = Object.getOwnPropertyDescriptor(Element.prototype, name);
    if (descriptor === undefined || typeof descriptor.set !== 'function') return;
    Object.defineProperty(Element.prototype, name, {
      configurable: true,
      enumerable: descriptor.enumerable === true,
      get: function () {
        return descriptor!.get!.call(this);
      },
      set: function (value) {
        if (canvasElementOf(this) && PLACEHOLDERS.has(this)) {
          throw domError('InvalidStateError', 'the canvas is a placeholder for an OffscreenCanvas');
        }
        descriptor!.set!.call(this, value);
        if (canvasElementOf(this)) resetOwnerContext(this);
      },
    });
  });
}

// The 2D context of an OffscreenCanvas has its own interface, with the same
// members as the context of a canvas element but its own prototype.
export function OffscreenCanvasRenderingContext2D() {
  throw new TypeError('Illegal constructor');
}

export function CSSRGB(
  this: { r: unknown; g: unknown; b: unknown; alpha: unknown },
  red: unknown,
  green: unknown,
  blue: unknown,
  alpha: unknown,
) {
  if (!(this instanceof CSSRGB)) {
    throw new TypeError("Failed to construct 'CSSRGB': use new");
  }
  this.r = red;
  this.g = green;
  this.b = blue;
  this.alpha = arguments.length < 4 ? 1 : alpha;
}

export function CSSHSL(
  this: { h: unknown; s: unknown; l: unknown; alpha: unknown },
  hue: unknown,
  saturation: unknown,
  lightness: unknown,
  alpha: unknown,
) {
  if (!(this instanceof CSSHSL)) {
    throw new TypeError("Failed to construct 'CSSHSL': use new");
  }
  this.h = hue;
  this.s = saturation;
  this.l = lightness;
  this.alpha = arguments.length < 4 ? 1 : alpha;
}

export function lockInterface(constructor: { prototype: unknown }, name: string) {
  Object.defineProperty(constructor, 'prototype', {
    writable: false,
    enumerable: false,
    configurable: false,
  });
  var prototype = constructor.prototype as Record<PropertyKey, unknown>;
  if (prototype[Symbol.toStringTag]! === undefined) {
    Object.defineProperty(prototype, Symbol.toStringTag, {
      value: name,
      configurable: true,
      writable: false,
      enumerable: false,
    });
  }
}
