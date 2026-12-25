// The Media Capabilities API (`navigator.mediaCapabilities` and
// `MediaCapabilities`).
//
// The IDL surface lives here; the configuration rules are in `config.ts` and
// the fixed capability answers are in `answer.ts`. A realm has one
// `MediaCapabilities` object, returned by the `[SameObject]` getter on
// `Navigator.prototype` and `WorkerNavigator.prototype`, installed after `sw`
// has created the navigator interface.

import { convertDecoding, convertEncoding } from './config';
import { decodingAnswer, encodingAnswer } from './answer';

(function () {
  'use strict';

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  if (globalRecord['MediaCapabilities'] !== undefined) {
    return;
  }

  function MediaCapabilities() {
    throw new TypeError('Illegal constructor');
  }

  Object.defineProperty(MediaCapabilities.prototype, 'constructor', {
    value: MediaCapabilities,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(MediaCapabilities.prototype, Symbol.toStringTag, {
    value: 'MediaCapabilities',
    configurable: true,
  });
  Object.defineProperty(MediaCapabilities, 'prototype', {
    value: MediaCapabilities.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });

  function nameAccessor(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  var capabilities: object = Object.create(MediaCapabilities.prototype) as object;

  function brandCheck(receiver: unknown): object {
    if (receiver !== capabilities) {
      throw new TypeError('Illegal invocation');
    }
    return capabilities;
  }

  async function decodingInfo(
    this: unknown,
    configuration: unknown,
  ): Promise<Record<string, unknown>> {
    brandCheck(this);
    return decodingAnswer(convertDecoding(configuration));
  }

  async function encodingInfo(
    this: unknown,
    configuration: unknown,
  ): Promise<Record<string, unknown>> {
    brandCheck(this);
    return encodingAnswer(convertEncoding(configuration));
  }

  nameAccessor(decodingInfo, 'decodingInfo', 1);
  nameAccessor(encodingInfo, 'encodingInfo', 1);
  Object.defineProperty(MediaCapabilities.prototype, 'decodingInfo', {
    value: decodingInfo,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(MediaCapabilities.prototype, 'encodingInfo', {
    value: encodingInfo,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(globalThis, 'MediaCapabilities', {
    value: MediaCapabilities,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
  if (navigatorObject !== undefined && navigatorObject !== null) {
    var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
    if (navigatorPrototype !== null && navigatorPrototype !== Object.prototype) {
      var getMediaCapabilities = function (this: unknown) {
        if (this !== navigatorObject) {
          throw new TypeError('Illegal invocation');
        }
        return capabilities;
      };
      nameAccessor(getMediaCapabilities, 'get mediaCapabilities', 0);
      Object.defineProperty(navigatorPrototype, 'mediaCapabilities', {
        get: getMediaCapabilities,
        enumerable: true,
        configurable: true,
      });
    }
  }
})();
