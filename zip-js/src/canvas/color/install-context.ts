import { contextData, ensureSurface } from './canvas-state';
import type { ImageSourceData } from './canvas-state';
import type { CanvasOwner } from './color-base';
import {
  CanvasRenderingContext2D,
  defineAccessor,
  defineMethod,
  paintValue,
  setPaint,
} from './context';
import { elementImageEntry } from './element-image';
import { setImageNaturalSizeReader } from '../../shared/image-natural-size';

export function installContext(): void {
  setImageNaturalSizeReader(function (element: unknown) {
    var entry = elementImageEntry(element as CanvasOwner);
    if (entry.status !== 'ready' || entry.image === null) return null;
    return {
      width: (entry.image as ImageSourceData).width,
      height: (entry.image as ImageSourceData).height,
    };
  });

  Object.defineProperty(CanvasRenderingContext2D.prototype, Symbol.toStringTag, {
    value: 'CanvasRenderingContext2D',
    configurable: true,
  });

  defineAccessor(
    'canvas',
    function () {
      return contextData(this).owner;
    },
    function () {},
    true,
  );

  defineMethod('getContextAttributes', function getContextAttributes() {
    var data = ensureSurface(this);
    var settings = data.settings;
    var alpha = data.alpha !== false;
    if (settings === undefined) {
      return {
        alpha: alpha,
        colorSpace: 'srgb',
        desynchronized: false,
        willReadFrequently: false,
        colorType: 'unorm8',
        toneMapping: { mode: 'standard' },
      };
    }
    return {
      alpha: alpha,
      colorSpace: settings.colorSpace,
      desynchronized: settings.desynchronized === true,
      willReadFrequently: settings.willReadFrequently === true,
      colorType: settings.colorType === 'float16' ? 'float16' : 'unorm8',
      toneMapping: { mode: settings.toneMapping === 'extended' ? 'extended' : 'standard' },
    };
  });

  defineAccessor(
    'fillStyle',
    function () {
      return paintValue(ensureSurface(this).state.fill);
    },
    function (value) {
      setPaint(this, 'fill', value);
    },
    true,
  );

  defineAccessor(
    'strokeStyle',
    function () {
      return paintValue(ensureSurface(this).state.stroke);
    },
    function (value) {
      setPaint(this, 'stroke', value);
    },
    true,
  );
}
