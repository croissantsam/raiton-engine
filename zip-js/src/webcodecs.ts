// The `ImageDecoder` interface subset.
(function () {
  'use strict';

  interface DecoderState {
    data: unknown;
    type: string;
  }

  function ImageDecoder(this: { __zipImageDecoderInit?: DecoderState }, init: unknown) {
    if (new.target === undefined) {
      throw new TypeError("Failed to construct 'ImageDecoder': use 'new'");
    }
    if (init === undefined || init === null || typeof init !== 'object') {
      throw new TypeError('ImageDecoderInit is required');
    }
    var bag = init as { data?: unknown; type?: unknown };
    if (bag.data === undefined || bag.data === null) {
      throw new TypeError('ImageDecoderInit.data is required');
    }
    if (typeof bag.type !== 'string') {
      throw new TypeError('ImageDecoderInit.type is required');
    }
    Object.defineProperty(this, '__zipImageDecoderInit', {
      value: { data: bag.data, type: bag.type },
      writable: true,
      configurable: true,
    });
  }
  Object.defineProperty(ImageDecoder, 'length', { value: 1, configurable: true });
  Object.defineProperty(ImageDecoder.prototype, 'constructor', {
    value: ImageDecoder,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(ImageDecoder.prototype, Symbol.toStringTag, {
    value: 'ImageDecoder',
    configurable: true,
  });
  Object.defineProperty(ImageDecoder.prototype, 'type', {
    get: function (this: { __zipImageDecoderInit: DecoderState }) {
      return this.__zipImageDecoderInit.type;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(ImageDecoder.prototype, 'track', {
    get: function () {
      return { animated: false, frameCount: 0, repetitionCount: 0 };
    },
    enumerable: true,
    configurable: true,
  });
  ImageDecoder.isTypeSupported = function isTypeSupported(_type: unknown) {
    return Promise.resolve(false);
  };
  ImageDecoder.prototype.close = function close() {};
  (globalThis as unknown as { ImageDecoder: unknown }).ImageDecoder = ImageDecoder;
})();
