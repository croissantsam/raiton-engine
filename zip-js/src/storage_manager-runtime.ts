// Shared state, origin partitioning, usage accounting and interface helpers.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';
import type {
  BucketRecord,
  IdbDatabaseRecord,
  SharedState,
  UsageRecord,
} from './storage_manager-types';

export var host = zipHost as unknown as Record<string, unknown>;
export var shared = host['__zipStorageManagerState'] as SharedState;
if (shared === null || shared === undefined || typeof shared !== 'object') {
  shared = {} as SharedState;
}
if (shared.persisted === null || shared.persisted === undefined) shared.persisted = {};
if (shared.usage === null || shared.usage === undefined) shared.usage = {};
if (shared.buckets === null || shared.buckets === undefined) shared.buckets = {};
if (shared.idb === null || shared.idb === undefined) shared.idb = {};
if (typeof shared.seq !== 'number') shared.seq = 0;

export var ORIGIN_QUOTA = 10 * 1024 * 1024 * 1024;
export var hasDocument = typeof (globalThis as { document?: unknown }).document !== 'undefined';

export function originOfHref(href: string): string {
  try {
    return new URL(href).origin;
  } catch (error) {
    return '';
  }
}

interface Partition {
  key: string;
  origin: string;
  top: string;
  opaque: boolean;
}

export function partition(): Partition {
  var state = windowState(globalThis) as Record<string, unknown>;
  var origin = '';
  var top = '';
  if (origin === '') {
    var read = state['storageAccessContext'];
    if (typeof read === 'function') {
      try {
        var context = (read as () => { topLevelOrigin?: unknown; origin?: unknown })();
        if (context !== null && typeof context === 'object') {
          var contextOrigin = String(context.origin || '');
          var contextTop = String(context.topLevelOrigin || '');
          if (contextOrigin !== '') {
            origin = contextOrigin;
            top = contextTop !== '' ? contextTop : contextOrigin;
          }
        }
      } catch (error) {}
    }
  }
  if (origin === '') {
    var href = '';
    try {
      var locationObject = (globalThis as { location?: { href?: unknown } }).location;
      if (
        locationObject !== undefined &&
        locationObject !== null &&
        typeof locationObject.href === 'string'
      ) {
        href = locationObject.href;
      }
    } catch (error) {}
    if (href === '' && typeof state['realmDocumentUrl'] === 'string') {
      href = state['realmDocumentUrl'] as string;
    }
    origin = href !== '' ? originOfHref(href) : '';
    top = origin;
  }
  var originValue = '';
  try {
    originValue = String((globalThis as { origin?: unknown }).origin || '');
  } catch (error) {}
  var opaque =
    origin === '' ||
    origin === 'null' ||
    top === '' ||
    top === 'null' ||
    originValue === 'null' ||
    state['opaqueOrigin'] === true;
  return {
    key: top + '\u001f' + origin,
    origin: origin,
    top: top,
    opaque: opaque,
  };
}

export function currentKey(): string {
  var part = partition();
  return part.opaque ? '' : part.key;
}

export function detached(): boolean {
  if (!hasDocument) return false;
  try {
    var frame = (globalThis as { frameElement?: { isConnected?: unknown } | null }).frameElement;
    if (frame !== null && frame !== undefined && frame.isConnected === false) return true;
  } catch (error) {}
  return false;
}

export function quotaError(): Error {
  var QuotaError = (globalThis as { QuotaExceededError?: unknown }).QuotaExceededError;
  if (typeof QuotaError === 'function') {
    return new (QuotaError as new (message: string) => Error)('The quota has been exceeded.');
  }
  return new DOMException('The quota has been exceeded.', 'QuotaExceededError');
}

export function unknownError(): Error {
  return new DOMException('The bucket no longer exists.', 'UnknownError');
}

export function securityError(): Error {
  return new DOMException('The operation is insecure.', 'SecurityError');
}

export function usageFor(key: string): UsageRecord {
  var record = shared.usage[key];
  if (record === null || record === undefined) {
    record = {};
    shared.usage[key] = record;
  }
  return record;
}

export function namespaceSize(namespace: string): number {
  var dbs = shared.idb[namespace];
  if (dbs === null || dbs === undefined) return 0;
  var total = 0;
  var names = Object.keys(dbs);
  for (var index = 0; index < names.length; index += 1) {
    total += dbs[names[index]!]!.size;
  }
  return total;
}

export function serviceWorkerUsage(key: string): number {
  var registry = host['__zipSwRegistry'] as { records?: Record<string, unknown> } | undefined;
  if (registry === null || registry === undefined || registry.records === undefined) return 0;
  var records = registry.records;
  var names = Object.keys(records);
  var total = 0;
  for (var index = 0; index < names.length; index += 1) {
    var record = records[names[index]!] as
      | { unregistered?: unknown; storageKey?: unknown; size?: unknown }
      | undefined;
    if (record === null || record === undefined) continue;
    if (record.unregistered === true) continue;
    if (String(record.storageKey || '') !== key) continue;
    total += Number(record.size || 0);
  }
  return total;
}

export function estimateFor(key: string): {
  usage: number;
  quota: number;
  usageDetails: Record<string, number>;
} {
  var record = usageFor(key);
  var caches = Math.max(0, Number(record.caches || 0));
  var indexedDB = Math.max(0, namespaceSize(key));
  var serviceWorkers = Math.max(0, serviceWorkerUsage(key));
  var details: Record<string, number> = {};
  if (caches > 0) details['caches'] = caches;
  if (indexedDB > 0) details['indexedDB'] = indexedDB;
  if (serviceWorkers > 0) details['serviceWorkerRegistrations'] = serviceWorkers;
  var usage = 0;
  var detailNames = Object.keys(details);
  for (var index = 0; index < detailNames.length; index += 1) {
    usage += details[detailNames[index]!]!;
  }
  return { usage: usage, quota: ORIGIN_QUOTA, usageDetails: details };
}

export function defineInterface(name: string, ctor: unknown): void {
  try {
    Object.defineProperty(ctor as object, 'prototype', { writable: false });
  } catch (error) {}
  Object.defineProperty(globalThis, name, {
    value: ctor,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}

export function defineMethod(proto: object, name: string, fn: unknown): void {
  Object.defineProperty(proto, name, {
    value: fn,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export function nameGetter(getter: unknown, name: string): void {
  try {
    if ((getter as { name?: string }).name !== name) {
      Object.defineProperty(getter as object, 'name', { value: name, configurable: true });
    }
  } catch (error) {}
}

export function defineAttribute(proto: object, name: string, getter: unknown): void {
  nameGetter(getter, 'get ' + name);
  Object.defineProperty(proto, name, {
    get: getter as () => unknown,
    enumerable: true,
    configurable: true,
  });
}

export function defineGetterMixin(proto: object | undefined, name: string, getter: unknown): void {
  if (proto === undefined || proto === null) return;
  nameGetter(getter, 'get ' + name);
  Object.defineProperty(proto, name, {
    get: getter as () => unknown,
    enumerable: true,
    configurable: true,
  });
}

// ---- StorageManager -----------------------------------------------------

export function bytesOf(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'object') {
    var sized = value as { size?: unknown; byteLength?: unknown };
    if (typeof sized.size === 'number') return sized.size;
    if (typeof sized.byteLength === 'number') return sized.byteLength;
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(value as ArrayBufferView)) {
      return (value as ArrayBufferView).byteLength;
    }
    try {
      return JSON.stringify(value).length * 2;
    } catch (error) {
      return 0;
    }
  }
  if (typeof value === 'string') return value.length * 2;
  return String(value).length * 2;
}

export function later(callback: () => void): void {
  void Promise.resolve().then(callback);
}

export function fire(target: Record<string, unknown>, name: string, event: unknown): void {
  var handler = target['on' + name];
  if (typeof handler === 'function') {
    try {
      (handler as (event: unknown) => void).call(target, event);
    } catch (error) {}
  }
}

export function createRequest(): Record<string, unknown> {
  return {
    result: undefined,
    error: null,
    readyState: 'pending',
    onsuccess: null,
    onerror: null,
    onupgradeneeded: null,
    onblocked: null,
  };
}
