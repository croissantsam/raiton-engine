// Lazy prototype getters and host path hooks of the SVG geometry domain.
//
// A read of one of the prototype methods installs the whole geometry domain
// once and then returns the real method. A method the bindings already define
// is left alone. The host hooks wake the same domain when style or animation
// code reads a path helper before the domain is installed.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface LazyHost {
    __zipInstallSvgGeometryLazy: () => void;
  }

  var host = zipHost as unknown as LazyHost;

  function lazyGetter(proto: Record<string, unknown>, name: string, conditional: boolean): void {
    if (!proto || typeof proto !== 'object') return;
    var old = Object.getOwnPropertyDescriptor(proto, name);
    if (old !== undefined) {
      if (conditional) return;
    }
    var getter = function (this: unknown): unknown {
      try {
        Reflect.deleteProperty(proto, name);
      } catch (error) {}
      host.__zipInstallSvgGeometryLazy();
      var descriptor = Object.getOwnPropertyDescriptor(proto, name);
      if (descriptor !== undefined) {
        if ('value' in descriptor) return descriptor.value;
        if (typeof descriptor.get === 'function') return descriptor.get.call(this);
      }
      return undefined;
    };
    try {
      Object.defineProperty(proto, name, {
        configurable: true,
        enumerable: true,
        get: getter,
      });
    } catch (error) {}
  }

  function install(owner: string, names: readonly string[], conditional: boolean): void {
    var constructor = (globalThis as unknown as Record<string, unknown>)[owner] as
      | { prototype?: Record<string, unknown> }
      | undefined;
    var proto = constructor && constructor.prototype;
    if (!proto) return;
    for (var index = 0; index < names.length; index++) {
      lazyGetter(proto, names[index]!, conditional);
    }
  }

  install(
    'Element',
    [
      'getBoundingClientRect',
      'getClientRects',
      'offsetParent',
      'offsetTop',
      'offsetLeft',
      'offsetWidth',
      'offsetHeight',
      'clientWidth',
      'clientHeight',
      'clientLeft',
      'clientTop',
    ],
    false,
  );
  install(
    'Element',
    ['scrollTop', 'scrollLeft', 'scrollWidth', 'scrollHeight', 'scrollIntoView'],
    true,
  );
  install('Document', ['caretPositionFromPoint'], true);
  install('SVGSVGElement', ['checkIntersection', 'checkEnclosure', 'getIntersectionList'], false);
  install('SVGGraphicsElement', ['getBBox', 'getCTM', 'getScreenCTM'], false);
  install(
    'SVGGeometryElement',
    ['isPointInFill', 'isPointInStroke', 'getTotalLength', 'getPointAtLength'],
    false,
  );
  install('SVGPathElement', ['getPathData', 'setPathData', 'getPathSegmentAtLength'], false);
  install(
    'SVGTextContentElement',
    [
      'getNumberOfChars',
      'getComputedTextLength',
      'getSubStringLength',
      'getStartPositionOfChar',
      'getEndPositionOfChar',
      'getExtentOfChar',
      'getRotationOfChar',
      'getCharNumAtPosition',
      'selectSubString',
    ],
    false,
  );

  function lazy(name: string): void {
    var record = zipHost as unknown as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(record, name)) return;
    Object.defineProperty(record, name, {
      configurable: true,
      get: function (): unknown {
        try {
          Reflect.deleteProperty(record, name);
        } catch (error) {}
        if (typeof host.__zipInstallSvgGeometryLazy === 'function') {
          host.__zipInstallSvgGeometryLazy();
        }
        return record[name];
      },
      set: function (value: unknown): void {
        Object.defineProperty(record, name, {
          value: value,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      },
    });
  }
  lazy('__zipSvgPathSpecifiedString');
  lazy('__zipSvgPathAbsoluteString');
})();
