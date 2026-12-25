// Shared helpers and host types of the Push API classes.

export interface NodeBufferLike {
  from(text: string, encoding: string): { toString(encoding: string): string };
}

export interface SubscriptionJson {
  endpoint: string;
  userVisibleOnly: boolean;
  appServerKey: number[] | null;
  p256dh: number[];
  auth: number[];
}

export interface WorkerDataLike {
  realmId?: number;
}

export interface RegistrationRecordLike {
  scope: string;
  active?: WorkerDataLike | null;
  [key: string]: unknown;
}

export interface SwInternalLike {
  registrationRecord?: (wrapper: object) => RegistrationRecordLike | null;
}

export interface PushHost {
  __zipWorkerService?: boolean;
  __zipWorkerUrl?: string;
  __zipWorkerTopLevel?: boolean;
  __zipSwScope?: string;
  __zipSwInternal?: SwInternalLike;
  __zipPushSubscribe?: (
    owner: string,
    origin: string,
    topLevel: boolean,
    userVisibleOnly: boolean,
    hasAppKey: boolean,
    appKey: string,
    workerRealm: number,
  ) => string;
  __zipPushGetSubscription?: (owner: string, workerRealm: number) => string;
  __zipPushUnsubscribe?: (owner: string) => boolean;
  __zipPushSetWorker?: (owner: string, workerRealm: number) => boolean;
}

export var nodeBuffer = (globalThis as unknown as { Buffer?: NodeBufferLike }).Buffer;

export function installInterface(name: string, ctor: unknown, parentCtor: unknown): object {
  var globalObject = globalThis as unknown as Record<string, unknown>;
  var parent = parentCtor as { prototype: object } | null;
  var proto = Object.create(parent === null ? Object.prototype : parent.prototype);
  (ctor as { prototype: object }).prototype = proto;
  Object.defineProperty(ctor, 'prototype', { writable: false });
  if (parent !== null) {
    Object.setPrototypeOf(ctor, parent);
  }
  Object.defineProperty(proto, 'constructor', {
    value: ctor,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(proto, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
  Object.defineProperty(globalObject, name, {
    value: ctor,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  return proto;
}

export function defineGetter(proto: object, name: string, get: () => unknown): void {
  if (get.name !== 'get ' + name) {
    Object.defineProperty(get, 'name', { value: 'get ' + name, configurable: true });
  }
  Object.defineProperty(proto, name, {
    get: get,
    enumerable: true,
    configurable: true,
  });
}

export function defineMethod(
  proto: object,
  name: string,
  method: (...args: unknown[]) => unknown,
  length?: number,
): void {
  if (method.name !== name) {
    Object.defineProperty(method, 'name', { value: name, configurable: true });
  }
  if (length !== undefined && method.length !== length) {
    Object.defineProperty(method, 'length', { value: length, configurable: true });
  }
  Object.defineProperty(proto, name, {
    value: method,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export function domError(name: string, message: string): Error {
  if (typeof globalThis.DOMException === 'function') {
    return new globalThis.DOMException(message, name);
  }
  var error = new Error(message);
  error.name = name;
  return error;
}

export function toBytes(data: unknown): Uint8Array {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    var view = data as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  throw new TypeError('The data is not a BufferSource');
}

export function bytesToBinary(bytes: Uint8Array): string {
  var out = '';
  for (var index = 0; index < bytes.length; index += 1) {
    out += String.fromCharCode(bytes[index]!);
  }
  return out;
}

export function binaryToBytes(text: string): Uint8Array {
  var out = new Uint8Array(text.length);
  for (var index = 0; index < text.length; index += 1) {
    out[index] = text.charCodeAt(index) & 0xff;
  }
  return out;
}

export function toBase64Url(bytes: Uint8Array): string {
  var binary = bytesToBinary(bytes);
  var base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : nodeBuffer!.from(binary, 'binary').toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(text)) {
    throw domError('InvalidCharacterError', 'The string is not valid base64url');
  }
  var body = text.replace(/=+$/, '');
  if (body.length % 4 === 1) {
    throw domError('InvalidCharacterError', 'The string is not valid base64url');
  }
  var base64 = body.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 !== 0) base64 += '=';
  var binary =
    typeof atob === 'function'
      ? atob(base64)
      : nodeBuffer!.from(base64, 'base64').toString('binary');
  return binaryToBytes(binary);
}

export function currentOrigin(): string {
  try {
    var doc = (globalThis as { document?: { URL?: string } }).document;
    var href =
      doc !== undefined && doc !== null && typeof doc.URL === 'string' && doc.URL !== ''
        ? doc.URL
        : (globalThis as { location?: { href?: string } }).location?.href;
    if (typeof href === 'string' && href !== '') {
      return new URL(href).origin;
    }
  } catch (error) {}
  return '';
}

export function isTopLevel(host: PushHost): boolean {
  var topObject = (globalThis as { top?: unknown }).top;
  if (topObject === undefined) return host.__zipWorkerTopLevel === true;
  return topObject === globalThis;
}

export function isSecure(): boolean {
  return (globalThis as unknown as Record<string, unknown>)['isSecureContext'] === true;
}
