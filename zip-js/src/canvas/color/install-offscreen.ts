import {
  BITMAP_CONTEXTS,
  BITMAP_DATA,
  CONTEXTS,
  DETACHED_OFFSCREENS,
  IMAGEBITMAP_DATA,
  OFFSCREEN_DATA,
  domError,
  encodePng,
  ensureSurface,
} from './canvas-state';
import {
  ImageBitmap,
  ImageBitmapRenderingContext,
  OffscreenCanvas,
  bitmapTainted,
  createImageBitmapInstance,
  enforcedUnsignedLong,
  resetOwnerContext,
  surfaceSnapshot,
} from './canvases';
import type { CanvasOwner } from './color-base';
import { requestContext } from './context';
import { hasOpenLayer } from './filter-layer';

export function installOffscreen(): void {
  Object.defineProperty(ImageBitmapRenderingContext.prototype, 'canvas', {
    get: function () {
      var data = BITMAP_DATA.get(this);
      if (data === undefined) throw new TypeError('Illegal invocation');
      return data.owner;
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(ImageBitmap.prototype, 'width', {
    get: function () {
      var info = IMAGEBITMAP_DATA.get(this);
      return info === undefined ? 0 : info.width;
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(ImageBitmap.prototype, 'height', {
    get: function () {
      var info = IMAGEBITMAP_DATA.get(this);
      return info === undefined ? 0 : info.height;
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(ImageBitmapRenderingContext.prototype, 'transferFromImageBitmap', {
    value: function transferFromImageBitmap(this: object, bitmap: unknown) {
      var data = BITMAP_DATA.get(this);
      if (data === undefined) throw new TypeError('Illegal invocation');
      if (arguments.length < 1) {
        throw new TypeError("Failed to execute 'transferFromImageBitmap': 1 argument required");
      }
      if (bitmap !== null && !(bitmap instanceof ImageBitmap)) {
        throw new TypeError('the image bitmap is not an ImageBitmap');
      }
      if (bitmap === null) {
        data.presentation = null;
        return;
      }
      // The transfer moves the pixels out of the source bitmap and detaches
      // it: its width and height read 0 and a second transfer throws.
      var info = IMAGEBITMAP_DATA.get(bitmap);
      if (info === undefined) {
        throw domError('InvalidStateError', 'the image bitmap is closed');
      }
      IMAGEBITMAP_DATA.delete(bitmap);
      data.presentation = info;
      if (info.clean === false) data.clean = false;
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(ImageBitmap.prototype, 'close', {
    value: function close(this: object) {
      IMAGEBITMAP_DATA.delete(this);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(OffscreenCanvas.prototype, 'width', {
    get: function (this: CanvasOwner) {
      var info = OFFSCREEN_DATA.get(this);
      if (info === undefined) throw new TypeError('Illegal invocation');
      if (DETACHED_OFFSCREENS.has(this)) return 0;
      return info.width;
    },
    set: function (this: CanvasOwner, value: unknown) {
      var info = OFFSCREEN_DATA.get(this);
      if (info === undefined) throw new TypeError('Illegal invocation');
      if (DETACHED_OFFSCREENS.has(this)) {
        throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
      }
      info.width = enforcedUnsignedLong(value, 'width');
      resetOwnerContext(this);
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(OffscreenCanvas.prototype, 'height', {
    get: function (this: CanvasOwner) {
      var info = OFFSCREEN_DATA.get(this);
      if (info === undefined) throw new TypeError('Illegal invocation');
      if (DETACHED_OFFSCREENS.has(this)) return 0;
      return info.height;
    },
    set: function (this: CanvasOwner, value: unknown) {
      var info = OFFSCREEN_DATA.get(this);
      if (info === undefined) throw new TypeError('Illegal invocation');
      if (DETACHED_OFFSCREENS.has(this)) {
        throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
      }
      info.height = enforcedUnsignedLong(value, 'height');
      resetOwnerContext(this);
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(OffscreenCanvas.prototype, 'getContext', {
    value: function getContext(this: CanvasOwner, type: unknown, options: unknown) {
      var info = OFFSCREEN_DATA.get(this);
      if (info === undefined) throw new TypeError('Illegal invocation');
      return requestContext(this, type, options, arguments.length, true);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(OffscreenCanvas.prototype, 'transferToImageBitmap', {
    value: function transferToImageBitmap() {
      var info = OFFSCREEN_DATA.get(this);
      if (info === undefined) throw new TypeError('Illegal invocation');
      if (DETACHED_OFFSCREENS.has(this)) {
        throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
      }
      if (hasOpenLayer(this)) {
        throw domError('InvalidStateError', 'a layer is open');
      }
      var bitmapContext = BITMAP_CONTEXTS.get(this);
      if (bitmapContext !== undefined) {
        var bitmapData = BITMAP_DATA.get(bitmapContext);
        var presented = bitmapData === undefined ? null : bitmapData.presentation;
        var clean = bitmapData === undefined || bitmapData.clean !== false;
        if (bitmapData !== undefined) bitmapData.presentation = null;
        if (presented !== null) {
          return createImageBitmapInstance(
            presented.width,
            presented.height,
            presented.data,
            presented.clean !== false && clean,
          );
        }
        var emptyWidth = info.width,
          emptyHeight = info.height;
        if (emptyWidth > 32767 || emptyHeight > 32767 || emptyWidth * emptyHeight > 16777216) {
          return createImageBitmapInstance(0, 0, new Uint8ClampedArray(0), clean);
        }
        return createImageBitmapInstance(
          emptyWidth,
          emptyHeight,
          new Uint8ClampedArray(emptyWidth * emptyHeight * 4),
          clean,
        );
      }
      var ctx = CONTEXTS.get(this);
      if (ctx === undefined) {
        throw domError('InvalidStateError', 'the canvas has no context');
      }
      var width = info.width,
        height = info.height;
      if (width > 32767 || height > 32767 || width * height > 16777216) {
        return createImageBitmapInstance(0, 0, new Uint8ClampedArray(0));
      }
      var pixels = new Uint8ClampedArray(width * height * 4);
      var data = ensureSurface(ctx);
      if (!data.surface.invalid) pixels.set(data.surface.data);
      // Transfer keeps the context state and clears the bitmap to the canvas
      // clear color (transparent black, or opaque black when alpha is off).
      var surfaceBytes = data.surface.data;
      surfaceBytes.fill(0);
      if (data.alpha === false) {
        for (var byte = 3; byte < surfaceBytes.length; byte += 4) surfaceBytes[byte] = 255;
      }
      return createImageBitmapInstance(width, height, pixels);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(OffscreenCanvas.prototype, 'convertToBlob', {
    value: function convertToBlob(this: CanvasOwner, options?: { type?: unknown } | null) {
      var info = OFFSCREEN_DATA.get(this);
      if (info === undefined) throw new TypeError('Illegal invocation');
      if (hasOpenLayer(this)) {
        return Promise.reject(domError('InvalidStateError', 'a layer is open'));
      }
      if (bitmapTainted(this)) {
        return Promise.reject(
          domError('SecurityError', 'the canvas is tainted by a cross-origin image'),
        );
      }
      var ctx2d = CONTEXTS.get(this);
      if (
        ctx2d !== undefined &&
        ctx2d.__zipData !== undefined &&
        ctx2d.__zipData.surface !== undefined &&
        ctx2d.__zipData.surface.tainted === true
      ) {
        return Promise.reject(
          domError('SecurityError', 'the canvas is tainted by a cross-origin image'),
        );
      }
      var type =
        options !== undefined && options !== null && options.type !== undefined
          ? String(options.type).toLowerCase()
          : 'image/png';
      if (type !== 'image/png') type = 'image/png';
      var snapshot = surfaceSnapshot(this);
      var png = encodePng(snapshot.width, snapshot.height, snapshot.data);
      if (typeof globalThis.Blob !== 'function') {
        return Promise.reject(domError('NotSupportedError', 'no Blob constructor'));
      }
      return Promise.resolve(new globalThis.Blob([png as unknown as BlobPart], { type: type }));
    },
    writable: true,
    configurable: true,
  });
}
