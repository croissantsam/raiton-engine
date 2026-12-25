import {
  IMAGEBITMAP_DATA,
  IMAGE_DATA,
  decodeImageBytes,
  domError,
  ownerSize,
} from './canvas-state';
import type { ImageSourceConstructor, ImageSourceData } from './canvas-state';
import { ImageBitmap, createImageBitmapInstance } from './canvases';
import type { CanvasOwner } from './color-base';
import {
  elementImageEntry,
  isCanvasLike,
  isImageOriginClean,
  snapshotSource,
} from './element-image';
import { hasOpenLayer } from './filter-layer';
import { ImageData } from './image-data';
import type { FontFaceState, PointCtor, PointValues } from './style-shims';

export function installPolyfillsTwo(): void {
  if (typeof globalThis.DOMPoint !== 'function') {
    function DOMPoint(this: PointValues, x: unknown, y: unknown, z: unknown, w: unknown) {
      if (!(this instanceof DOMPoint)) {
        throw new TypeError("Failed to construct 'DOMPoint': use new");
      }
      this.x = x === undefined ? 0 : Number(x);
      this.y = y === undefined ? 0 : Number(y);
      this.z = z === undefined ? 0 : Number(z);
      this.w = w === undefined ? 1 : Number(w);
    }
    (DOMPoint as unknown as Record<string, unknown>)['fromPoint'] = function (other: PointValues) {
      return new (DOMPoint as unknown as PointCtor)(other.x, other.y, other.z, other.w);
    };
    (DOMPoint.prototype as unknown as Record<string, unknown>)['toJSON'] = function (
      this: PointValues,
    ) {
      return { x: this.x, y: this.y, z: this.z, w: this.w };
    };
    (DOMPoint.prototype as unknown as Record<string, unknown>)['matrixTransform'] = function (
      this: PointValues,
      matrix: unknown,
    ) {
      if (arguments.length < 1) {
        throw new TypeError('matrixTransform needs 1 argument.');
      }
      if (matrix === null || typeof matrix !== 'object') {
        throw new TypeError('matrixTransform needs a matrix.');
      }
      var x = Number(this.x),
        y = Number(this.y);
      return new (DOMPoint as unknown as PointCtor)(
        x * Number((matrix as { a?: unknown }).a) +
          y * Number((matrix as { c?: unknown }).c) +
          Number((matrix as { e?: unknown }).e),
        x * Number((matrix as { b?: unknown }).b) +
          y * Number((matrix as { d?: unknown }).d) +
          Number((matrix as { f?: unknown }).f),
        this.z,
        this.w,
      );
    };
    Object.defineProperty(DOMPoint, 'prototype', {
      writable: false,
      enumerable: false,
      configurable: false,
    });
    (globalThis as unknown as Record<string, unknown>)['DOMPoint'] = DOMPoint;
  }

  if (typeof globalThis.createImageBitmap !== 'function') {
    (globalThis as unknown as Record<string, unknown>)['createImageBitmap'] =
      function createImageBitmap(image: unknown) {
        return new Promise(function (resolve, reject) {
          if (image === null || image === undefined) {
            reject(new TypeError('the value is not an image source'));
            return;
          }
          if (isCanvasLike(image as CanvasOwner)) {
            if (hasOpenLayer(image as CanvasOwner)) {
              reject(domError('InvalidStateError', 'the source canvas has an open layer'));
              return;
            }
            var size = ownerSize(image as CanvasOwner);
            var source: ImageSourceData | string | null = snapshotSource(image);
            if (source !== null) {
              var presentedSource = source as ImageSourceData;
              resolve(
                createImageBitmapInstance(
                  presentedSource.width,
                  presentedSource.height,
                  new Uint8ClampedArray(presentedSource.data),
                  presentedSource.clean !== false,
                ),
              );
              return;
            }
            var pixels = new Uint8ClampedArray(size[0]! * size[1]! * 4);
            resolve(createImageBitmapInstance(size[0]!, size[1]!, pixels));
            return;
          }
          if (image instanceof (ImageData as unknown as ImageSourceConstructor)) {
            resolve(
              createImageBitmapInstance(
                image.width,
                image.height,
                new Uint8ClampedArray(image.data),
              ),
            );
            return;
          }
          if (image instanceof (ImageBitmap as unknown as ImageSourceConstructor)) {
            var info = IMAGEBITMAP_DATA.get(image) as ImageSourceData | undefined;
            if (info === undefined) {
              reject(domError('InvalidStateError', 'the image bitmap is closed'));
              return;
            }
            resolve(
              createImageBitmapInstance(
                info.width,
                info.height,
                new Uint8ClampedArray(info.data),
                info.clean !== false,
              ),
            );
            return;
          }
          if (typeof (image as { arrayBuffer?: unknown }).arrayBuffer === 'function') {
            Promise.resolve(
              (image as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer(),
            ).then(
              function (buffer: ArrayBuffer) {
                var bytes = new Uint8Array(buffer);
                var decoded = decodeImageBytes(bytes);
                if (decoded === null) {
                  reject(domError('InvalidStateError', 'the source image could not be decoded'));
                  return;
                }
                resolve(
                  createImageBitmapInstance(
                    decoded.width,
                    decoded.height,
                    new Uint8ClampedArray(decoded.data),
                  ),
                );
              },
              function (error: unknown) {
                reject(error);
              },
            );
            return;
          }
          if (
            (image as CanvasOwner).localName === 'img' ||
            (image as CanvasOwner).localName === 'image'
          ) {
            var cachedEntry = elementImageEntry(image as CanvasOwner);
            if (cachedEntry.status === 'ready' && cachedEntry.image !== null) {
              var cached = cachedEntry.image;
              resolve(
                createImageBitmapInstance(
                  cached.width,
                  cached.height,
                  new Uint8ClampedArray(cached.data),
                  cachedEntry.clean !== false,
                ),
              );
              return;
            }
            var fetchedSource: ImageSourceData | string | null = null;
            try {
              fetchedSource =
                typeof (image as CanvasOwner).getAttribute === 'function'
                  ? (image as CanvasOwner).getAttribute('src')
                  : null;
            } catch (error) {
              fetchedSource = null;
            }
            if (typeof fetchedSource !== 'string' || typeof globalThis.fetch !== 'function') {
              reject(new TypeError('the image is not loaded'));
              return;
            }
            globalThis
              .fetch(fetchedSource)
              .then(function (response) {
                if (!response.ok) throw new TypeError('the image could not be loaded');
                return response.arrayBuffer();
              })
              .then(
                function (buffer: ArrayBuffer) {
                  var decodedImage = decodeImageBytes(new Uint8Array(buffer));
                  if (decodedImage === null) {
                    reject(domError('InvalidStateError', 'the source image could not be decoded'));
                    return;
                  }
                  IMAGE_DATA.set(image, {
                    src: fetchedSource,
                    status: 'ready',
                    image: decodedImage,
                  });
                  var fetchedClean = isImageOriginClean(
                    image as CanvasOwner,
                    fetchedSource as string,
                  );
                  resolve(
                    createImageBitmapInstance(
                      decodedImage.width,
                      decodedImage.height,
                      new Uint8ClampedArray(decodedImage.data),
                      fetchedClean,
                    ),
                  );
                },
                function (error: unknown) {
                  reject(error);
                },
              );
            return;
          }
          reject(new TypeError('the value is not an image source'));
        });
      };
  }

  try {
    var ImageConstructor = function Image(this: unknown, width: unknown, height: unknown) {
      var element = globalThis.document.createElement('img');
      if (width !== undefined) element.setAttribute('width', String(width));
      if (height !== undefined) element.setAttribute('height', String(height));
      // A subclass of the factory function keeps its own prototype.
      var prototype = (new.target as unknown as { prototype?: unknown } | undefined)?.prototype;
      if (
        prototype !== null &&
        (typeof prototype === 'object' || typeof prototype === 'function')
      ) {
        Object.setPrototypeOf(element, prototype);
      }
      return element;
    };
    var htmlImage = (globalThis as unknown as { HTMLImageElement?: { prototype?: object } })
      .HTMLImageElement;
    // `instanceof HTMLImageElement` stays true for a subclass of `Image`:
    // the prototype of the factory is the interface prototype object.
    if (htmlImage !== undefined && htmlImage.prototype !== undefined) {
      ImageConstructor.prototype = htmlImage.prototype;
    }
    (globalThis as unknown as Record<string, unknown>)['Image'] = ImageConstructor;
  } catch (error) {
    // A document that refuses the constructor keeps its own.
  }

  try {
    // The canvas text metrics know the test fonts by family name, so a face
    // that loads is enough for a page to use them.
    if (typeof globalThis.FontFace !== 'function') {
      function FontFace(
        this: FontFaceState,
        family: unknown,
        source: unknown,
        descriptors: unknown,
      ) {
        if (!(this instanceof FontFace)) {
          throw new TypeError("Failed to construct 'FontFace': use new");
        }
        this.family = String(family);
        this.style = 'normal';
        this.weight = 'normal';
        this.stretch = 'normal';
        this.unicodeRange = 'U+0-10FFFF';
        this.variant = 'normal';
        this.featureSettings = 'normal';
        this.variationSettings = 'normal';
        this.display = 'auto';
        this.ascentOverride = 'normal';
        this.descentOverride = 'normal';
        this.lineGapOverride = 'normal';
        if (descriptors !== undefined && descriptors !== null && typeof descriptors === 'object') {
          var names = [
            'style',
            'weight',
            'stretch',
            'unicodeRange',
            'variant',
            'featureSettings',
            'variationSettings',
            'display',
            'ascentOverride',
            'descentOverride',
            'lineGapOverride',
          ];
          for (var index = 0; index < names.length; index++) {
            var value = (descriptors as Record<string, unknown>)[names[index]!]!;
            if (value !== undefined) this[names[index]!] = String(value);
          }
        }
        this.status = 'unloaded';
        var face = this;
        var loaded: Promise<FontFaceState> | null = null;
        Object.defineProperty(this, 'loaded', {
          get: function () {
            if (loaded === null) loaded = face.load();
            return loaded;
          },
          configurable: true,
        });
        Object.defineProperty(this, '__zipSource', {
          value: source === undefined || source === null ? '' : source,
          writable: true,
          configurable: true,
          enumerable: false,
        });
      }
      FontFace.prototype.load = function (this: FontFaceState) {
        this.status = 'loaded';
        return Promise.resolve(this);
      };
      Object.defineProperty(FontFace.prototype, Symbol.toStringTag, {
        value: 'FontFace',
        configurable: true,
      });
      Object.defineProperty(FontFace.prototype, 'loaded', {
        get: function (this: FontFaceState) {
          return Promise.resolve(this);
        },
        configurable: true,
      });
      (globalThis as unknown as Record<string, unknown>)['FontFace'] = FontFace;
    }
  } catch (error) {
    // A document that refuses the constructor keeps its own.
  }

  try {
    if (typeof document === 'object' && document !== null && document.fonts === undefined) {
      (document as unknown as Record<string, unknown>)['fonts'] = {
        status: 'loaded',
        ready: Promise.resolve(),
        check: function () {
          return true;
        },
        load: function () {
          return Promise.resolve([]);
        },
        add: function () {},
        delete: function () {
          return false;
        },
        clear: function () {},
        addEventListener: function () {},
        removeEventListener: function () {},
        dispatchEvent: function () {
          return true;
        },
      };
    }
  } catch (error) {
    // A document that refuses the font set keeps its own.
  }
}
