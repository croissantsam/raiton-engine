// The `crypto` global: `crypto.getRandomValues` and the `crypto.subtle`
// operations the Web Crypto cases and the push helpers ask for: SHA-256
// digest, ECDH and ECDSA P-256 key generation and export, ECDH deriveBits,
// ECDSA sign with SHA-256, HKDF deriveBits and AES-GCM encrypt/decrypt.
//
// The primitives live in Rust (`zip-js/src/crypto.rs`) and are reached through
// the private host object. Bytes cross the boundary as a byte string: one
// code point per byte.
import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  interface CryptoHost {
    __zipCrypto?: boolean;
    __zipCryptoRandom?: (length: number) => string;
    __zipCryptoP256Generate?: () => [string, string] | null;
    __zipCryptoP256Public?: (privateBytes: string) => string | undefined;
    __zipCryptoP256Derive?: (privateBytes: string, publicBytes: string) => string | null;
    __zipCryptoP256Validate?: (publicBytes: string) => boolean;
    __zipCryptoP256Sign?: (
      privateBytes: string,
      publicBytes: string,
      message: string,
    ) => string | null;
    __zipCryptoHkdf?: (
      salt: string,
      ikm: string,
      info: string,
      length: number,
    ) => string | undefined;
    __zipCryptoAesGcmDecrypt?: (key: string, nonce: string, ciphertext: string) => string | null;
    __zipCryptoAesGcmEncrypt?: (
      key: string,
      nonce: string,
      plaintext: string,
    ) => string | undefined;
  }

  var host = zipHost as unknown as CryptoHost;
  if (host.__zipCrypto === true) {
    return;
  }
  host.__zipCrypto = true;

  function toBytes(data: unknown): Uint8Array {
    if (data instanceof ArrayBuffer) {
      return new Uint8Array(data);
    }
    if (ArrayBuffer.isView(data)) {
      var view = data as ArrayBufferView;
      return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    }
    throw new TypeError('The data is not a BufferSource');
  }

  function bytesToBinary(bytes: Uint8Array): string {
    var out = '';
    for (var index = 0; index < bytes.length; index += 1) {
      out += String.fromCharCode(bytes[index]!);
    }
    return out;
  }

  function binaryToBytes(text: string): Uint8Array {
    var out = new Uint8Array(text.length);
    for (var index = 0; index < text.length; index += 1) {
      out[index] = text.charCodeAt(index) & 0xff;
    }
    return out;
  }

  function bytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }

  function algorithmName(algorithm: unknown): string {
    if (typeof algorithm === 'string') {
      return algorithm;
    }
    if (
      algorithm !== null &&
      typeof algorithm === 'object' &&
      typeof (algorithm as { name?: unknown }).name === 'string'
    ) {
      return (algorithm as { name: string }).name;
    }
    throw new TypeError('The algorithm is not an AlgorithmIdentifier');
  }

  function algorithmObject(algorithm: unknown): Record<string, unknown> {
    if (algorithm !== null && typeof algorithm === 'object') {
      return algorithm as Record<string, unknown>;
    }
    if (typeof algorithm === 'string') {
      return { name: algorithm };
    }
    throw new TypeError('The algorithm is not an AlgorithmIdentifier');
  }

  function normalized(name: string): string {
    return name.toUpperCase().replace(/-/g, '');
  }

  function unsupported(message: string): Error {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, 'NotSupportedError');
    }
    var error = new Error(message);
    error.name = 'NotSupportedError';
    return error;
  }

  function invalidAccess(message: string): Error {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, 'InvalidAccessError');
    }
    var error = new Error(message);
    error.name = 'InvalidAccessError';
    return error;
  }

  // ---- CryptoKey ----------------------------------------------------------

  interface KeyData {
    kind:
      | 'ecdh-private'
      | 'ecdh-public'
      | 'ecdsa-private'
      | 'ecdsa-public'
      | 'hkdf'
      | 'aes-gcm'
      | 'raw';
    bytes: Uint8Array;
    privateBytes?: Uint8Array;
    publicBytes?: Uint8Array;
    extractable: boolean;
    algorithm: Record<string, unknown>;
    usages: string[];
  }

  var KEY_DATA = new WeakMap<object, KeyData>();

  function makeKey(data: KeyData, type: 'secret' | 'public' | 'private'): object {
    var key = {};
    Object.defineProperty(key, Symbol.toStringTag, {
      value: 'CryptoKey',
      configurable: true,
    });
    Object.defineProperty(key, 'type', {
      value: type,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(key, 'extractable', {
      value: data.extractable,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(key, 'algorithm', {
      value: data.algorithm,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(key, 'usages', {
      value: data.usages.slice(),
      enumerable: true,
      configurable: true,
    });
    KEY_DATA.set(key, data);
    return key;
  }

  function keyDataOf(key: unknown): KeyData {
    if (key === null || typeof key !== 'object') {
      throw new TypeError('The key is not a CryptoKey');
    }
    var data = KEY_DATA.get(key as object);
    if (data === undefined) {
      throw new TypeError('The key is not a CryptoKey');
    }
    return data;
  }

  function rawKey(
    bytes: Uint8Array,
    kind: KeyData['kind'],
    type: 'secret' | 'public' | 'private',
    algorithm: Record<string, unknown>,
    extractable: boolean,
    usages: string[],
  ): object {
    return makeKey(
      {
        kind: kind,
        bytes: bytes,
        extractable: extractable,
        algorithm: algorithm,
        usages: usages,
      },
      type,
    );
  }

  function ecdhGenerate(usages: string[]): { publicKey: object; privateKey: object } {
    var pair = host.__zipCryptoP256Generate ? host.__zipCryptoP256Generate() : null;
    if (pair === null || pair === undefined) {
      throw unsupported('The P-256 key pair could not be generated');
    }
    var privateBytes = binaryToBytes(pair[0]);
    var publicBytes = binaryToBytes(pair[1]);
    var algorithm = { name: 'ECDH', namedCurve: 'P-256' };
    var privateKey = makeKey(
      {
        kind: 'ecdh-private',
        bytes: privateBytes,
        privateBytes: privateBytes,
        publicBytes: publicBytes,
        extractable: false,
        algorithm: algorithm,
        usages: usages,
      },
      'private',
    );
    var publicKey = rawKey(publicBytes, 'ecdh-public', 'public', algorithm, true, []);
    return { publicKey: publicKey, privateKey: privateKey };
  }

  function ecdsaGenerate(usages: string[]): { publicKey: object; privateKey: object } {
    var pair = host.__zipCryptoP256Generate ? host.__zipCryptoP256Generate() : null;
    if (pair === null || pair === undefined) {
      throw unsupported('The P-256 key pair could not be generated');
    }
    var privateBytes = binaryToBytes(pair[0]);
    var publicBytes = binaryToBytes(pair[1]);
    var algorithm = { name: 'ECDSA', namedCurve: 'P-256' };
    var privateKey = makeKey(
      {
        kind: 'ecdsa-private',
        bytes: privateBytes,
        privateBytes: privateBytes,
        publicBytes: publicBytes,
        extractable: false,
        algorithm: algorithm,
        usages: usages,
      },
      'private',
    );
    var publicKey = rawKey(publicBytes, 'ecdsa-public', 'public', algorithm, true, []);
    return { publicKey: publicKey, privateKey: privateKey };
  }

  function subtleGenerateKey(
    algorithm: unknown,
    extractable: boolean,
    usages: unknown,
  ): { publicKey: object; privateKey: object } {
    var obj = algorithmObject(algorithm);
    var name = normalized(String(obj['name'] ?? ''));
    var usageList = Array.isArray(usages) ? (usages as string[]).map(String) : [];
    var keys: { publicKey: object; privateKey: object };
    if (name === 'ECDH') {
      keys = ecdhGenerate(usageList);
    } else if (name === 'ECDSA') {
      keys = ecdsaGenerate(usageList);
    } else {
      throw unsupported('Unsupported generateKey algorithm');
    }
    var publicData = KEY_DATA.get(keys.publicKey)!;
    var privateData = KEY_DATA.get(keys.privateKey)!;
    publicData.extractable = extractable;
    privateData.extractable = extractable;
    return keys;
  }

  function subtleExportKey(format: string, key: unknown): object {
    var data = keyDataOf(key);
    var formatName = String(format).toLowerCase();
    if (formatName !== 'raw') {
      throw unsupported('Only raw export is supported');
    }
    if (!data.extractable) {
      throw invalidAccess('The key is not extractable');
    }
    var bytes: Uint8Array;
    if (data.kind === 'ecdsa-private' || data.kind === 'ecdh-private') {
      throw invalidAccess('A private key cannot be exported raw');
    }
    bytes = data.bytes;
    return bytesToArrayBuffer(bytes);
  }

  function subtleImportKey(
    format: string,
    keyData: unknown,
    algorithm: unknown,
    extractable: boolean,
    usages: unknown,
  ): object {
    if (String(format).toLowerCase() !== 'raw') {
      throw unsupported('Only raw import is supported');
    }
    var bytes = new Uint8Array(toBytes(keyData));
    var obj = algorithmObject(algorithm);
    var name = normalized(String(obj['name'] ?? ''));
    var usageList = Array.isArray(usages) ? (usages as string[]).map(String) : [];
    if (name === 'ECDH') {
      return rawKey(
        bytes,
        'ecdh-public',
        'public',
        { name: 'ECDH', namedCurve: 'P-256' },
        extractable,
        usageList,
      );
    }
    if (name === 'HKDF') {
      return rawKey(bytes, 'hkdf', 'secret', { name: 'HKDF' }, extractable, usageList);
    }
    if (name === 'AESGCM') {
      return rawKey(
        bytes,
        'aes-gcm',
        'secret',
        { name: 'AES-GCM', length: bytes.length * 8 },
        extractable,
        usageList,
      );
    }
    throw unsupported('Unsupported importKey algorithm');
  }

  function subtleDeriveBits(algorithm: unknown, key: unknown, length: number): ArrayBuffer {
    var data = keyDataOf(key);
    var obj = algorithmObject(algorithm);
    var name = normalized(String(obj['name'] ?? ''));
    if (name === 'ECDH') {
      if (data.kind !== 'ecdh-private') {
        throw invalidAccess('ECDH deriveBits needs an ECDH private key');
      }
      var publicData = keyDataOf(obj['public']);
      if (publicData.kind !== 'ecdh-public') {
        throw invalidAccess('ECDH deriveBits needs an ECDH public key');
      }
      var secret =
        host.__zipCryptoP256Derive?.(
          bytesToBinary(data.privateBytes!),
          bytesToBinary(publicData.bytes),
        ) ?? null;
      if (secret === null) {
        throw invalidAccess('The public key is not a valid P-256 point');
      }
      var secretBytes = binaryToBytes(secret);
      var bits = Number(length);
      if (!Number.isFinite(bits) || bits <= 0 || bits > secretBytes.length * 8) {
        throw new TypeError('Invalid deriveBits length');
      }
      return bytesToArrayBuffer(secretBytes.slice(0, bits / 8));
    }
    if (name === 'HKDF') {
      if (data.kind !== 'hkdf') {
        throw invalidAccess('HKDF deriveBits needs an HKDF key');
      }
      var salt =
        obj['salt'] === undefined ? new Uint8Array(0) : new Uint8Array(toBytes(obj['salt']));
      var info =
        obj['info'] === undefined ? new Uint8Array(0) : new Uint8Array(toBytes(obj['info']));
      var bitsValue = Number(length);
      if (!Number.isFinite(bitsValue) || bitsValue <= 0 || bitsValue % 8 !== 0) {
        throw new TypeError('Invalid deriveBits length');
      }
      var out =
        host.__zipCryptoHkdf?.(
          bytesToBinary(salt),
          bytesToBinary(data.bytes),
          bytesToBinary(info),
          bitsValue / 8,
        ) ?? undefined;
      if (out === undefined) {
        throw unsupported('HKDF derivation failed');
      }
      return bytesToArrayBuffer(binaryToBytes(out));
    }
    throw unsupported('Unsupported deriveBits algorithm');
  }

  function subtleSign(algorithm: unknown, key: unknown, data: unknown): ArrayBuffer {
    var dataKey = keyDataOf(key);
    var obj = algorithmObject(algorithm);
    var name = normalized(String(obj['name'] ?? ''));
    if (name !== 'ECDSA') {
      throw unsupported('Unsupported sign algorithm');
    }
    if (dataKey.kind !== 'ecdsa-private') {
      throw invalidAccess('ECDSA sign needs an ECDSA private key');
    }
    var signature =
      host.__zipCryptoP256Sign?.(
        bytesToBinary(dataKey.privateBytes!),
        bytesToBinary(dataKey.publicBytes!),
        bytesToBinary(toBytes(data)),
      ) ?? null;
    if (signature === null) {
      throw invalidAccess('The key pair is invalid');
    }
    return bytesToArrayBuffer(binaryToBytes(signature));
  }

  function subtleEncrypt(algorithm: unknown, key: unknown, data: unknown): ArrayBuffer {
    var obj = algorithmObject(algorithm);
    var name = normalized(String(obj['name'] ?? ''));
    if (name !== 'AESGCM') {
      throw unsupported('Unsupported encrypt algorithm');
    }
    var dataKey = keyDataOf(key);
    if (dataKey.kind !== 'aes-gcm') {
      throw invalidAccess('AES-GCM encrypt needs an AES-GCM key');
    }
    var iv = obj['iv'] === undefined ? new Uint8Array(0) : new Uint8Array(toBytes(obj['iv']));
    var out =
      host.__zipCryptoAesGcmEncrypt?.(
        bytesToBinary(dataKey.bytes),
        bytesToBinary(iv),
        bytesToBinary(toBytes(data)),
      ) ?? undefined;
    if (out === undefined) {
      throw unsupported('AES-GCM encryption failed');
    }
    return bytesToArrayBuffer(binaryToBytes(out));
  }

  function subtleDecrypt(algorithm: unknown, key: unknown, data: unknown): ArrayBuffer {
    var obj = algorithmObject(algorithm);
    var name = normalized(String(obj['name'] ?? ''));
    if (name !== 'AESGCM') {
      throw unsupported('Unsupported decrypt algorithm');
    }
    var dataKey = keyDataOf(key);
    if (dataKey.kind !== 'aes-gcm') {
      throw invalidAccess('AES-GCM decrypt needs an AES-GCM key');
    }
    var iv = obj['iv'] === undefined ? new Uint8Array(0) : new Uint8Array(toBytes(obj['iv']));
    var out =
      host.__zipCryptoAesGcmDecrypt?.(
        bytesToBinary(dataKey.bytes),
        bytesToBinary(iv),
        bytesToBinary(toBytes(data)),
      ) ?? null;
    if (out === null) {
      throw invalidAccess('AES-GCM decryption failed');
    }
    return bytesToArrayBuffer(binaryToBytes(out));
  }

  // ---- SHA-256 (digest) ---------------------------------------------------

  var K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  function rotr(value: number, bits: number): number {
    return (value >>> bits) | (value << (32 - bits));
  }

  function sha256(data: Uint8Array): Uint8Array {
    var length = data.length;
    var paddedLength = ((length + 9 + 63) >> 6) << 6;
    var padded = new Uint8Array(paddedLength);
    padded.set(data);
    padded[length] = 0x80;
    var bitLength = length * 8;
    var high = Math.floor(bitLength / 0x100000000);
    var low = bitLength >>> 0;
    padded[paddedLength - 8] = (high >>> 24) & 0xff;
    padded[paddedLength - 7] = (high >>> 16) & 0xff;
    padded[paddedLength - 6] = (high >>> 8) & 0xff;
    padded[paddedLength - 5] = high & 0xff;
    padded[paddedLength - 4] = (low >>> 24) & 0xff;
    padded[paddedLength - 3] = (low >>> 16) & 0xff;
    padded[paddedLength - 2] = (low >>> 8) & 0xff;
    padded[paddedLength - 1] = low & 0xff;

    var h0 = 0x6a09e667;
    var h1 = 0xbb67ae85;
    var h2 = 0x3c6ef372;
    var h3 = 0xa54ff53a;
    var h4 = 0x510e527f;
    var h5 = 0x9b05688c;
    var h6 = 0x1f83d9ab;
    var h7 = 0x5be0cd19;
    var w = new Uint32Array(64);

    for (var offset = 0; offset < paddedLength; offset += 64) {
      for (var i = 0; i < 16; i++) {
        var at = offset + i * 4;
        w[i] =
          ((padded[at]! << 24) |
            (padded[at + 1]! << 16) |
            (padded[at + 2]! << 8) |
            padded[at + 3]!) >>>
          0;
      }
      for (var i = 16; i < 64; i++) {
        var x = w[i - 15]!;
        var y = w[i - 2]!;
        var s0 = (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
        var s1 = (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10)) >>> 0;
        w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
      }
      var a = h0;
      var b = h1;
      var c = h2;
      var d = h3;
      var e = h4;
      var f = h5;
      var g = h6;
      var h = h7;
      for (var i = 0; i < 64; i++) {
        var s1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        var ch = ((e & f) ^ (~e & g)) >>> 0;
        var t1 = (h + s1 + ch + K[i]! + w[i]!) >>> 0;
        var s0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var t2 = (s0 + maj) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + t1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
      h5 = (h5 + f) >>> 0;
      h6 = (h6 + g) >>> 0;
      h7 = (h7 + h) >>> 0;
    }

    var out = new Uint8Array(32);
    var words = [h0, h1, h2, h3, h4, h5, h6, h7];
    for (var index = 0; index < 8; index++) {
      var value = words[index]!;
      out[index * 4] = (value >>> 24) & 0xff;
      out[index * 4 + 1] = (value >>> 16) & 0xff;
      out[index * 4 + 2] = (value >>> 8) & 0xff;
      out[index * 4 + 3] = value & 0xff;
    }
    return out;
  }

  function subtleDigest(algorithm: unknown, data: unknown): ArrayBufferLike {
    var name = normalized(algorithmName(algorithm));
    if (name !== 'SHA256') {
      throw unsupported('Unsupported digest algorithm');
    }
    return bytesToArrayBuffer(sha256(new Uint8Array(toBytes(data))));
  }

  function getRandomValues<T extends ArrayBufferView | null>(array: T): T {
    if (array === null || array === undefined) {
      throw new TypeError('getRandomValues needs an integer array');
    }
    var view = toBytes(array);
    var random = host.__zipCryptoRandom ? host.__zipCryptoRandom(view.length) : '';
    var bytes = binaryToBytes(random);
    if (bytes.length !== view.length) {
      throw unsupported('Random generation failed');
    }
    view.set(bytes);
    return array;
  }

  // A version 4 RFC 4122 UUID from the host random source.
  function randomUUID(): string {
    var raw = new Uint8Array(16);
    getRandomValues(raw);
    raw[6] = (raw[6]! & 0x0f) | 0x40;
    raw[8] = (raw[8]! & 0x3f) | 0x80;
    var hex = '';
    for (var index = 0; index < 16; index++) {
      var part = raw[index]!.toString(16);
      if (part.length < 2) part = '0' + part;
      hex += part;
      if (index === 3 || index === 5 || index === 7 || index === 9) hex += '-';
    }
    return hex;
  }

  function wrapSync(work: () => unknown): Promise<unknown> {
    return new Promise(function (resolve, reject) {
      try {
        resolve(work());
      } catch (error) {
        reject(error);
      }
    });
  }

  var subtle = {
    digest: function digest(algorithm: unknown, data: unknown): Promise<ArrayBufferLike> {
      return Promise.resolve().then(function () {
        return subtleDigest(algorithm, data);
      });
    },
    generateKey: function generateKey(
      algorithm: unknown,
      extractable: boolean,
      usages: unknown,
    ): Promise<unknown> {
      return wrapSync(function () {
        return subtleGenerateKey(algorithm, extractable === true, usages);
      });
    },
    exportKey: function exportKey(format: string, key: unknown): Promise<ArrayBuffer> {
      return wrapSync(function () {
        return subtleExportKey(format, key);
      }) as Promise<ArrayBuffer>;
    },
    importKey: function importKey(
      format: string,
      keyData: unknown,
      algorithm: unknown,
      extractable: boolean,
      usages: unknown,
    ): Promise<object> {
      return wrapSync(function () {
        return subtleImportKey(format, keyData, algorithm, extractable === true, usages);
      }) as Promise<object>;
    },
    deriveBits: function deriveBits(
      algorithm: unknown,
      key: unknown,
      length: number,
    ): Promise<ArrayBuffer> {
      return wrapSync(function () {
        return subtleDeriveBits(algorithm, key, length);
      }) as Promise<ArrayBuffer>;
    },
    sign: function sign(algorithm: unknown, key: unknown, data: unknown): Promise<ArrayBuffer> {
      return wrapSync(function () {
        return subtleSign(algorithm, key, data);
      }) as Promise<ArrayBuffer>;
    },
    encrypt: function encrypt(
      algorithm: unknown,
      key: unknown,
      data: unknown,
    ): Promise<ArrayBuffer> {
      return wrapSync(function () {
        return subtleEncrypt(algorithm, key, data);
      }) as Promise<ArrayBuffer>;
    },
    decrypt: function decrypt(
      algorithm: unknown,
      key: unknown,
      data: unknown,
    ): Promise<ArrayBuffer> {
      return wrapSync(function () {
        return subtleDecrypt(algorithm, key, data);
      }) as Promise<ArrayBuffer>;
    },
  };

  var cryptoObject = { subtle: subtle, getRandomValues: getRandomValues, randomUUID: randomUUID };
  Object.defineProperty(globalThis, 'crypto', {
    value: cryptoObject,
    configurable: true,
    enumerable: true,
    writable: true,
  });
})();
