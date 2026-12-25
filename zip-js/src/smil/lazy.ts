// Lazy installation hooks of the SMIL domain.
//
// The prototype getters install the SMIL engine on the first read of an
// animation method. The ticker bootstraps the domain on window load only when
// the document has an animation element. The path hook on the host object wakes
// the SMIL domain before the style and animation code reads a path helper.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface SmilHost {
    __zipInstallSmilLazy: () => void;
  }

  var host = zipHost as unknown as SmilHost;

  var names = [
    'pauseAnimations',
    'unpauseAnimations',
    'animationsPaused',
    'getCurrentTime',
    'setCurrentTime',
    'beginElement',
    'beginElementAt',
    'endElement',
    'endElementAt',
    'getStartTime',
    'getSimpleDuration',
    'targetElement',
    'getTargetElement',
  ];
  var element = (globalThis as unknown as Record<string, unknown>)['Element'] as
    | { prototype?: Record<string, unknown> }
    | undefined;
  var proto = element && element.prototype;
  if (proto !== undefined && proto !== null && typeof proto === 'object') {
    var target: Record<string, unknown> = proto;
    for (var index = 0; index < names.length; index++) {
      (function (name: string): void {
        var getter = function (this: unknown): unknown {
          try {
            Reflect.deleteProperty(target, name);
          } catch (error) {}
          host.__zipInstallSmilLazy();
          var descriptor = Object.getOwnPropertyDescriptor(target, name);
          if (descriptor !== undefined) {
            if ('value' in descriptor) return descriptor.value;
            if (typeof descriptor.get === 'function') return descriptor.get.call(this);
          }
          return undefined;
        };
        try {
          Object.defineProperty(target, name, {
            configurable: true,
            enumerable: true,
            get: getter,
          });
        } catch (error) {}
      })(names[index]!);
    }
  }

  var symbol = Symbol.for('zip.window.state');
  var state = (globalThis as unknown as Record<symbol, unknown>)[symbol] as
    | Record<string, unknown>
    | undefined;
  if (state === null || state === undefined || typeof state !== 'object') {
    state = {};
    try {
      Object.defineProperty(globalThis, symbol, {
        value: state,
        writable: true,
        configurable: true,
      });
    } catch (error) {
      state = undefined;
    }
  }
  function hasAnimation(document_: unknown): boolean {
    if (
      !document_ ||
      typeof (document_ as { getElementsByTagName?: unknown }).getElementsByTagName !== 'function'
    ) {
      return false;
    }
    var doc = document_ as { getElementsByTagName: (name: string) => { length?: number } | null };
    var animationNames = ['animate', 'set', 'animateMotion', 'animateTransform', 'animateColor'];
    for (var index = 0; index < animationNames.length; index++) {
      var list = doc.getElementsByTagName(animationNames[index]!);
      if (list && typeof list.length === 'number' && list.length > 0) return true;
    }
    return false;
  }
  var bootstrap = function (): void {
    var ensure = host.__zipInstallSmilLazy;
    if (typeof ensure !== 'function') return;
    if (!hasAnimation((globalThis as unknown as { document?: unknown }).document)) return;
    ensure();
    var ticker = state === undefined ? undefined : state['smilScheduleTicker'];
    if (ticker !== bootstrap && typeof ticker === 'function') {
      try {
        (ticker as () => void)();
      } catch (error) {}
    }
  };
  if (state !== undefined) {
    state['smilScheduleTicker'] = bootstrap;
  }

  var hostRecord = zipHost as unknown as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(hostRecord, '__zipSvgInterpolatePathData')) {
    Object.defineProperty(hostRecord, '__zipSvgInterpolatePathData', {
      configurable: true,
      get: function (): unknown {
        try {
          Reflect.deleteProperty(hostRecord, '__zipSvgInterpolatePathData');
        } catch (error) {}
        if (typeof host.__zipInstallSmilLazy === 'function') host.__zipInstallSmilLazy();
        return hostRecord['__zipSvgInterpolatePathData'];
      },
      set: function (value: unknown): void {
        Object.defineProperty(hostRecord, '__zipSvgInterpolatePathData', {
          value: value,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      },
    });
  }
})();
