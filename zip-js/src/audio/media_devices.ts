// The accessor that wakes the mediaDevices surface on first use.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface AudioHost {
    __zipAudioEnsure?: () => void;
  }

  var host = zipHost as unknown as AudioHost;
  var navValue = (globalThis as unknown as { navigator?: Record<string, unknown> }).navigator;
  if (navValue === undefined || navValue === null) {
    try {
      var created: Record<string, unknown> = {
        userAgent: 'Zip/0.1',
        platform: '',
        language: 'en',
        languages: ['en'],
      };
      navValue = created;
      Object.defineProperty(globalThis, 'navigator', {
        value: created,
        writable: true,
        configurable: true,
      });
    } catch (error) {
      return;
    }
  }
  var nav = navValue as Record<string, unknown>;
  var current = Object.getOwnPropertyDescriptor(nav, 'mediaDevices');
  if (current !== undefined && current.value !== undefined && current.value !== null) {
    return;
  }
  function ensure(): void {
    if (typeof host.__zipAudioEnsure === 'function') {
      host.__zipAudioEnsure();
    }
  }
  var getter = function (): unknown {
    ensure();
    var desc = Object.getOwnPropertyDescriptor(nav, 'mediaDevices');
    if (desc && desc.get === getter) {
      return undefined;
    }
    return nav['mediaDevices'];
  };
  Object.defineProperty(nav, 'mediaDevices', {
    get: getter,
    set: function (value: unknown) {
      Object.defineProperty(nav, 'mediaDevices', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  });
})();
