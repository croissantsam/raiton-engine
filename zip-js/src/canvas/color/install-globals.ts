import {
  CSSHSL,
  CSSRGB,
  ImageBitmap,
  ImageBitmapRenderingContext,
  OffscreenCanvas,
  OffscreenCanvasRenderingContext2D,
  installCanvasMethods,
  installCanvasReset,
  lockInterface,
} from './canvases';
import { CanvasRenderingContext2D } from './context';
import { CanvasFilter, CanvasGradient, CanvasPattern } from './filter-layer';
import { host as zipHost } from 'zip:host';
import { ImageData } from './image-data';
import { Path2D } from './text-path';

export function installGlobals(): void {
  // WebIDL requires a TypeError when a call omits a required argument. The
  // methods below read their arguments loosely, so the count check sits in
  // front of them and covers every prototype that carries the method.
  (function enforceRequiredArguments() {
    var required: Record<string, number> = {
      scale: 2,
      rotate: 1,
      translate: 2,
      transform: 6,
      setTransform: 6,
      createLinearGradient: 4,
      createRadialGradient: 6,
      createPattern: 2,
      clearRect: 4,
      fillRect: 4,
      strokeRect: 4,
      moveTo: 2,
      lineTo: 2,
      quadraticCurveTo: 4,
      bezierCurveTo: 6,
      arcTo: 5,
      rect: 4,
      arc: 5,
      isPointInPath: 2,
      drawFocusRing: 3,
      fillText: 3,
      strokeText: 3,
      measureText: 1,
      drawImage: 3,
      getImageData: 4,
      putImageData: 3,
      addColorStop: 2,
    };
    function wrap(prototype: object) {
      for (var name in required) {
        var descriptor = Object.getOwnPropertyDescriptor(prototype, name);
        if (descriptor === undefined || typeof descriptor.value !== 'function') continue;
        var original = descriptor.value as Function & { __zipRequiredArguments?: boolean };
        if (original.__zipRequiredArguments === true) continue;
        var count = required[name]!;
        var wrapped = (function (method: Function, methodName: string, needed: number) {
          return function (this: unknown) {
            // setTransform() with no argument is the overload that resets the
            // transform; one to five arguments are not a valid overload.
            if (methodName === 'setTransform' && arguments.length === 0) {
              return method.apply(this, arguments);
            }
            if (arguments.length < needed) {
              throw new TypeError(
                "Failed to execute '" +
                  methodName +
                  "': " +
                  needed +
                  ' arguments required, but only ' +
                  arguments.length +
                  ' present.',
              );
            }
            return method.apply(this, arguments);
          };
        })(original, name, count);
        Object.defineProperty(wrapped, '__zipRequiredArguments', { value: true });
        Object.defineProperty(wrapped, 'length', { value: count, configurable: true });
        descriptor.value = wrapped;
        Object.defineProperty(prototype, name, descriptor);
      }
    }
    wrap(CanvasRenderingContext2D.prototype);
    wrap(CanvasGradient.prototype);
  })();

  if (typeof HTMLCanvasElement === 'function') {
    installCanvasMethods(HTMLCanvasElement.prototype);
  }

  installCanvasMethods(Element.prototype);

  installCanvasReset();

  (function copyContextMembers() {
    var source = CanvasRenderingContext2D.prototype;
    var target = OffscreenCanvasRenderingContext2D.prototype;
    function copy(name: PropertyKey) {
      if (name === 'constructor') return;
      var descriptor = Object.getOwnPropertyDescriptor(source, name);
      if (descriptor === undefined) return;
      var copied: PropertyDescriptor = descriptor;
      // WebIDL gives every interface its own accessor function objects, so
      // the offscreen interface wraps the getter and setter of the element
      // context instead of sharing the same functions.
      if (descriptor.get !== undefined || descriptor.set !== undefined) {
        var wrapper: PropertyDescriptor = {
          enumerable: descriptor.enumerable === true,
          configurable: descriptor.configurable === true,
        };
        if (descriptor.get !== undefined) {
          const getter = descriptor.get;
          wrapper.get = function (this: unknown) {
            return getter.call(this);
          };
        }
        if (descriptor.set !== undefined) {
          const setter = descriptor.set;
          wrapper.set = function (this: unknown, value: unknown) {
            setter.call(this, value);
          };
        }
        copied = wrapper;
      }
      Object.defineProperty(target, name, copied);
    }
    Object.getOwnPropertyNames(source).forEach(copy);
    Object.getOwnPropertySymbols(source).forEach(copy);
    Object.defineProperty(target, Symbol.toStringTag, {
      value: 'OffscreenCanvasRenderingContext2D',
      configurable: true,
    });
  })();

  (globalThis as unknown as Record<string, unknown>)['CanvasRenderingContext2D'] =
    CanvasRenderingContext2D;

  (globalThis as unknown as Record<string, unknown>)['OffscreenCanvasRenderingContext2D'] =
    OffscreenCanvasRenderingContext2D;

  (globalThis as unknown as Record<string, unknown>)['CanvasFilter'] = CanvasFilter;

  Object.defineProperty(CSSRGB.prototype, Symbol.toStringTag, {
    value: 'CSSRGB',
    configurable: true,
  });

  Object.defineProperty(CSSHSL.prototype, Symbol.toStringTag, {
    value: 'CSSHSL',
    configurable: true,
  });

  if (typeof globalThis.CSSRGB !== 'function') {
    (globalThis as unknown as Record<string, unknown>)['CSSRGB'] = CSSRGB;
  }

  if (typeof globalThis.CSSHSL !== 'function') {
    (globalThis as unknown as Record<string, unknown>)['CSSHSL'] = CSSHSL;
  }

  (globalThis as unknown as Record<string, unknown>)['CanvasGradient'] = CanvasGradient;

  (globalThis as unknown as Record<string, unknown>)['CanvasPattern'] = CanvasPattern;

  (globalThis as unknown as Record<string, unknown>)['ImageData'] = ImageData;
  (zipHost as unknown as Record<string, unknown>)['__zipImageDataPrototype'] = ImageData.prototype;

  (globalThis as unknown as Record<string, unknown>)['Path2D'] = Path2D;

  (globalThis as unknown as Record<string, unknown>)['ImageBitmap'] = ImageBitmap;

  (globalThis as unknown as Record<string, unknown>)['ImageBitmapRenderingContext'] =
    ImageBitmapRenderingContext;

  (globalThis as unknown as Record<string, unknown>)['OffscreenCanvas'] = OffscreenCanvas;

  lockInterface(CanvasRenderingContext2D, 'CanvasRenderingContext2D');

  lockInterface(OffscreenCanvasRenderingContext2D, 'OffscreenCanvasRenderingContext2D');

  lockInterface(CanvasGradient, 'CanvasGradient');

  lockInterface(CanvasPattern, 'CanvasPattern');

  lockInterface(ImageData, 'ImageData');

  lockInterface(Path2D, 'Path2D');

  lockInterface(ImageBitmap, 'ImageBitmap');

  lockInterface(ImageBitmapRenderingContext, 'ImageBitmapRenderingContext');

  lockInterface(OffscreenCanvas, 'OffscreenCanvas');

  // A parsed canvas keeps Element.prototype, so the interface tag comes from a
  // getter there. Other elements still have no tag and keep [object Object].
  if (
    typeof Element === 'function' &&
    typeof Element.prototype === 'object' &&
    (Element.prototype as unknown as Record<PropertyKey, unknown>)[Symbol.toStringTag]! ===
      undefined
  ) {
    Object.defineProperty(Element.prototype, Symbol.toStringTag, {
      configurable: true,
      get: function () {
        if (
          this &&
          this.nodeType === 1 &&
          this.localName === 'canvas' &&
          this.namespaceURI === 'http://www.w3.org/1999/xhtml'
        ) {
          return 'HTMLCanvasElement';
        }
        return undefined;
      },
    });
  }
}
