import { domError, ensureSurface, toInteger } from './canvas-state';
import type { ImageSourceConstructor } from './canvas-state';
import { defineMethod } from './context';
import { ImageDataSettings } from './filter-layer';
import { ImageData, imageDataFrom } from './image-data';

export function installImageData(): void {
  defineMethod('createImageData', function createImageData(first, second, third) {
    ensureSurface(this);
    if (first instanceof (ImageData as unknown as ImageSourceConstructor)) {
      var copySettings = ImageDataSettings(second);
      return imageDataFrom(
        first.width,
        first.height,
        new Uint8ClampedArray(first.width * first.height * 4),
        copySettings.colorSpace,
        copySettings.pixelFormat,
      );
    }
    if (arguments.length < 2) throw new TypeError('2 arguments required');
    var firstNumber = Number(first);
    var secondNumber = Number(second);
    if (!isFinite(firstNumber) || !isFinite(secondNumber)) {
      throw new TypeError('the size is not a finite number');
    }
    var width = Math.abs(toInteger(firstNumber));
    var height = Math.abs(toInteger(secondNumber));
    if (width === 0 || height === 0) throw domError('IndexSizeError', 'the size is zero');
    if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
      throw new RangeError('the image is too large');
    }
    var settings = ImageDataSettings(third);
    return imageDataFrom(
      width,
      height,
      new Uint8ClampedArray(width * height * 4),
      settings.colorSpace,
      settings.pixelFormat,
    );
  });

  defineMethod('getImageData', function getImageData(sx, sy, sw, sh, settings) {
    var data = ensureSurface(this);
    if (data.layer !== null && data.layer !== undefined) {
      throw domError('InvalidStateError', 'a layer is open');
    }
    if (data.surface.invalid) throw domError('InvalidStateError', 'the canvas is too large');
    if (data.surface.tainted)
      throw domError('SecurityError', 'the canvas is tainted by a cross-origin image');
    var values = [];
    for (var i = 0; i < 4; i++) {
      var value = Number(arguments[i]!);
      if (!isFinite(value)) throw new TypeError('the argument is not a finite number');
      values.push(value);
    }
    var startX = toInteger(values[0]!);
    var startY = toInteger(values[1]!);
    var width = toInteger(values[2]!);
    var height = toInteger(values[3]!);
    if (width === 0 || height === 0) throw domError('IndexSizeError', 'the size is zero');
    if (width < 0) {
      startX += width;
      width = -width;
    }
    if (height < 0) {
      startY += height;
      height = -height;
    }
    if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
      throw new TypeError('the image is too large');
    }
    var options = ImageDataSettings(settings);
    var surface = data.surface;
    var bytes = new Uint8ClampedArray(width * height * 4);
    for (var y = 0; y < height; y++) {
      var sourceY = startY + y;
      if (sourceY < 0 || sourceY >= surface.height) continue;
      for (var x = 0; x < width; x++) {
        var sourceX = startX + x;
        if (sourceX < 0 || sourceX >= surface.width) continue;
        var from = (sourceY * surface.width + sourceX) * 4;
        var to = (y * width + x) * 4;
        bytes[to] = surface.data[from]!;
        bytes[to + 1] = surface.data[from + 1]!;
        bytes[to + 2] = surface.data[from + 2]!;
        bytes[to + 3] = surface.data[from + 3]!;
      }
    }
    return imageDataFrom(width, height, bytes, options.colorSpace, options.pixelFormat);
  });

  defineMethod(
    'putImageData',
    function putImageData(image, dx, dy, dirtyX, dirtyY, dirtyWidth, dirtyHeight) {
      var data = ensureSurface(this);
      if (data.layer !== null && data.layer !== undefined) {
        throw domError('InvalidStateError', 'a layer is open');
      }
      if (data.surface.invalid) return;
      if (!(image instanceof (ImageData as unknown as ImageSourceConstructor)))
        throw new TypeError('the argument is not ImageData');
      if (arguments.length < 3) throw new TypeError('3 arguments required');
      function requireFinite(value: unknown): number {
        var number = Number(value);
        if (!isFinite(number)) throw new TypeError('the argument is not a finite number');
        return toInteger(number);
      }
      function optional(value: unknown): number | undefined {
        if (value === undefined) return undefined;
        return requireFinite(value);
      }
      var destX = requireFinite(dx);
      var destY = requireFinite(dy);
      var dirtyXValue = optional(dirtyX);
      var dirtyYValue = optional(dirtyY);
      var dirtyWidthValue = optional(dirtyWidth);
      var dirtyHeightValue = optional(dirtyHeight);
      var width = image.width,
        height = image.height;
      var x0 = 0,
        y0 = 0,
        x1 = width,
        y1 = height;
      if (
        dirtyXValue !== undefined ||
        dirtyYValue !== undefined ||
        dirtyWidthValue !== undefined ||
        dirtyHeightValue !== undefined
      ) {
        var startX = dirtyXValue === undefined ? 0 : dirtyXValue;
        var startY = dirtyYValue === undefined ? 0 : dirtyYValue;
        var spanWidth = dirtyWidthValue === undefined ? width - startX : dirtyWidthValue;
        var spanHeight = dirtyHeightValue === undefined ? height - startY : dirtyHeightValue;
        if (spanWidth < 0) {
          startX += spanWidth;
          spanWidth = -spanWidth;
        }
        if (spanHeight < 0) {
          startY += spanHeight;
          spanHeight = -spanHeight;
        }
        x0 = Math.max(startX, 0);
        y0 = Math.max(startY, 0);
        x1 = Math.min(startX + spanWidth, width);
        y1 = Math.min(startY + spanHeight, height);
      }
      var surface = data.surface;
      for (var y = y0; y < y1; y++) {
        var targetY = destY + y;
        if (targetY < 0 || targetY >= surface.height) continue;
        for (var x = x0; x < x1; x++) {
          var targetX = destX + x;
          if (targetX < 0 || targetX >= surface.width) continue;
          var from = (y * width + x) * 4;
          var to = (targetY * surface.width + targetX) * 4;
          surface.data[to] = image.data[from]!;
          surface.data[to + 1] = image.data[from + 1]!;
          surface.data[to + 2] = image.data[from + 2]!;
          surface.data[to + 3] = image.data[from + 3]!;
        }
      }
    },
  );
}
