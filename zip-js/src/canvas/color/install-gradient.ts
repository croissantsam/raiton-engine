import {
  GRADIENT_DATA,
  IMAGEBITMAP_DATA,
  PATTERN_DATA,
  domError,
  ensureSurface,
  ownerSize,
} from './canvas-state';
import type { ImageSourceConstructor } from './canvas-state';
import { ImageBitmap } from './canvases';
import type { CanvasContextLike, CanvasOwner } from './color-base';
import { parseElementColor } from './color-modern';
import type { PaintStop } from './composite';
import { defineMethod } from './context';
import { elementImageEntry, isCanvasLike, snapshotSource } from './element-image';
import {
  CanvasGradient,
  CanvasPattern,
  hasOpenLayer,
  isImageSource,
  matrixFromValue,
  measureArguments,
} from './filter-layer';
import { ImageData } from './image-data';

export function installGradient(): void {
  defineMethod(
    'createLinearGradient',
    function createLinearGradient(
      this: CanvasContextLike,
      x0: unknown,
      y0: unknown,
      x1: unknown,
      y1: unknown,
    ) {
      var values = measureArguments(arguments);
      var gradient = Object.create(CanvasGradient.prototype);
      GRADIENT_DATA.set(gradient, {
        kind: 'linear',
        x0: values[0]!,
        y0: values[1]!,
        x1: values[2]!,
        y1: values[3]!,
        stops: [],
      });
      return gradient;
    },
  );

  defineMethod(
    'createRadialGradient',
    function createRadialGradient(
      this: CanvasContextLike,
      x0: unknown,
      y0: unknown,
      r0: unknown,
      x1: unknown,
      y1: unknown,
      r1: unknown,
    ) {
      var values = measureArguments(arguments);
      if (values[2]! < 0 || values[5]! < 0)
        throw domError('IndexSizeError', 'the radius is negative');
      var gradient = Object.create(CanvasGradient.prototype);
      GRADIENT_DATA.set(gradient, {
        kind: 'radial',
        x0: values[0]!,
        y0: values[1]!,
        r0: values[2]!,
        x1: values[3]!,
        y1: values[4]!,
        r1: values[5]!,
        stops: [],
      });
      return gradient;
    },
  );

  defineMethod(
    'createConicGradient',
    function createConicGradient(
      this: CanvasContextLike,
      startAngle: unknown,
      x: unknown,
      y: unknown,
    ) {
      var values = measureArguments(arguments);
      var gradient = Object.create(CanvasGradient.prototype);
      GRADIENT_DATA.set(gradient, {
        kind: 'conic',
        start: values[0]!,
        x0: values[1]!,
        y0: values[2]!,
        stops: [],
      });
      return gradient;
    },
  );

  Object.defineProperty(CanvasGradient.prototype, 'addColorStop', {
    value: function addColorStop(this: object, offset: unknown, color: unknown) {
      var data = GRADIENT_DATA.get(this);
      if (data === undefined) throw new TypeError('Illegal invocation');
      var number = Number(offset);
      if (!isFinite(number)) throw new TypeError('the offset is not a finite number');
      if (number < 0 || number > 1) throw domError('IndexSizeError', 'the offset is out of range');
      var parsed = parseElementColor(String(color), null);
      if (parsed === null) throw domError('SyntaxError', 'the color is not valid');
      data.stops.push({ offset: number, color: parsed });
      data.stops.sort(function (a: PaintStop, b: PaintStop) {
        return a.offset - b.offset;
      });
    },
    writable: true,
    configurable: true,
  });

  defineMethod(
    'createPattern',
    function createPattern(this: CanvasContextLike, image: unknown, repetition?: unknown) {
      ensureSurface(this);
      if (!isImageSource(image)) throw new TypeError('the image is not an image source');
      var repeat = 'repeat';
      if (arguments.length >= 2 && repetition !== null) {
        var text = String(repetition);
        if (text === '') repeat = 'repeat';
        else if (
          text === 'repeat' ||
          text === 'repeat-x' ||
          text === 'repeat-y' ||
          text === 'no-repeat'
        )
          repeat = text;
        else throw domError('SyntaxError', 'the repetition is not valid');
      }
      var pattern = Object.create(CanvasPattern.prototype);
      var sourceKind = 'image';
      var image_ = null;
      var data = null;
      if (image instanceof (ImageData as unknown as ImageSourceConstructor)) {
        sourceKind = 'data';
        data = { width: image.width, height: image.height, data: image.data };
      } else if (isCanvasLike(image as CanvasOwner)) {
        if (hasOpenLayer(image as CanvasOwner)) {
          throw domError('InvalidStateError', 'the source canvas has an open layer');
        }
        var canvasSize = ownerSize(image as CanvasOwner);
        if (canvasSize[0]! === 0 || canvasSize[1]! === 0) {
          throw domError('InvalidStateError', 'the source canvas is empty');
        }
        // The pattern keeps the pixels the canvas had when the pattern was made,
        // so a later resize or repaint does not change it.
        var canvasSnapshot = snapshotSource(image as CanvasOwner);
        if (canvasSnapshot === null) {
          throw domError('InvalidStateError', 'the source canvas is empty');
        }
        sourceKind = 'data';
        data = {
          width: canvasSnapshot.width,
          height: canvasSnapshot.height,
          data: canvasSnapshot.data,
        };
      } else if (image instanceof ImageBitmap) {
        sourceKind = 'data';
        var info = IMAGEBITMAP_DATA.get(image);
        if (info === undefined || info.width === 0 || info.height === 0) {
          throw domError('InvalidStateError', 'the source bitmap is empty');
        }
        data = { width: info.width, height: info.height, data: info.data };
      } else {
        // An `img`, `image` or `video` element: the pattern keeps the pixels of the
        // element at the time the pattern was made.
        var elementEntry = elementImageEntry(image as CanvasOwner);
        if (elementEntry.status === 'broken') {
          throw domError('InvalidStateError', 'the source image could not be decoded');
        }
        if (
          elementEntry.status !== 'ready' ||
          elementEntry.image!.width === 0 ||
          elementEntry.image!.height === 0
        ) {
          return null;
        }
        sourceKind = 'data';
        data = {
          width: elementEntry.image!.width,
          height: elementEntry.image!.height,
          data: new Uint8ClampedArray(elementEntry.image!.data),
        };
      }
      PATTERN_DATA.set(pattern, {
        kind: sourceKind,
        image: image_,
        data: data,
        repetition: repeat,
        matrix: null,
      });
      return pattern;
    },
  );

  Object.defineProperty(CanvasPattern.prototype, 'setTransform', {
    value: function setTransform(this: object, transform: unknown) {
      var data = PATTERN_DATA.get(this);
      if (data === undefined) throw new TypeError('Illegal invocation');
      data.matrix = matrixFromValue(transform);
    },
    writable: true,
    configurable: true,
  });
}
