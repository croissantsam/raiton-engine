// The bucket view of CacheStorage and Cache.
import { defineMethod, unknownError } from './storage_manager-runtime';
import type { BucketRecord } from './storage_manager-types';

function CacheStorageView(this: unknown): never {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(CacheStorageView.prototype, Symbol.toStringTag, {
  value: 'CacheStorage',
  configurable: true,
});

var cacheStorageRecords = new WeakMap<object, BucketRecord>();

defineMethod(CacheStorageView.prototype, 'open', function open(this: unknown, name: unknown) {
  if (
    this === null ||
    typeof this !== 'object' ||
    cacheStorageRecords.get(this as object) === undefined
  ) {
    return Promise.reject(new TypeError('Illegal invocation'));
  }
  var record = cacheStorageRecords.get(this as object)!;
  if (record.deleted) return Promise.reject(unknownError());
  if (name === undefined) return Promise.reject(new TypeError('CacheStorage.open requires a name'));
  var cacheName = String(name);
  if (record.caches[cacheName] === undefined) record.caches[cacheName] = {};
  var cacheRecord = record.caches[cacheName]!;
  var cache = Object.create(CacheView.prototype) as object;
  cacheViews.set(cache as object, { record: record, cacheName: cacheName, entries: cacheRecord });
  return Promise.resolve(cache);
});

defineMethod(CacheStorageView.prototype, 'has', function has(this: unknown, name: unknown) {
  if (
    this === null ||
    typeof this !== 'object' ||
    cacheStorageRecords.get(this as object) === undefined
  ) {
    return Promise.reject(new TypeError('Illegal invocation'));
  }
  var record = cacheStorageRecords.get(this as object)!;
  return Promise.resolve(Object.prototype.hasOwnProperty.call(record.caches, String(name)));
});

defineMethod(CacheStorageView.prototype, 'delete', function remove(this: unknown, name: unknown) {
  if (
    this === null ||
    typeof this !== 'object' ||
    cacheStorageRecords.get(this as object) === undefined
  ) {
    return Promise.reject(new TypeError('Illegal invocation'));
  }
  var record = cacheStorageRecords.get(this as object)!;
  var cacheName = String(name);
  var entries = record.caches[cacheName];
  if (entries === undefined) return Promise.resolve(false);
  var names = Object.keys(entries);
  for (var index = 0; index < names.length; index += 1) {
    record.cacheBytes = Math.max(0, record.cacheBytes - entries[names[index]!]!);
  }
  Reflect.deleteProperty(record.caches, cacheName);
  return Promise.resolve(true);
});

defineMethod(CacheStorageView.prototype, 'keys', function keys(this: unknown) {
  if (
    this === null ||
    typeof this !== 'object' ||
    cacheStorageRecords.get(this as object) === undefined
  ) {
    return Promise.reject(new TypeError('Illegal invocation'));
  }
  var record = cacheStorageRecords.get(this as object)!;
  return Promise.resolve(Object.keys(record.caches));
});

function CacheView(this: unknown): never {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(CacheView.prototype, Symbol.toStringTag, {
  value: 'Cache',
  configurable: true,
});

var cacheViews = new WeakMap<
  object,
  { record: BucketRecord; cacheName: string; entries: Record<string, number> }
>();

function responseSize(response: unknown): Promise<number> {
  try {
    if (
      response !== null &&
      response !== undefined &&
      typeof (response as { clone?: unknown }).clone === 'function'
    ) {
      var clone = (response as { clone: () => { text?: () => Promise<string> } }).clone();
      if (clone !== null && clone !== undefined && typeof clone.text === 'function') {
        return clone.text().then(function (text: string) {
          return text.length;
        });
      }
    }
  } catch (error) {}
  return Promise.resolve(String(response).length);
}

defineMethod(
  CacheView.prototype,
  'put',
  function put(this: unknown, request: unknown, response: unknown) {
    var view =
      this !== null && typeof this === 'object' ? cacheViews.get(this as object) : undefined;
    if (view === undefined) return Promise.reject(new TypeError('Illegal invocation'));
    var key = String(request);
    if (
      request !== null &&
      typeof request === 'object' &&
      typeof (request as { url?: unknown }).url === 'string'
    ) {
      key = String((request as { url: string }).url);
    }
    return responseSize(response).then(function (size: number) {
      var previous = view!.entries[key] || 0;
      view!.entries[key] = size;
      view!.record.cacheBytes = Math.max(0, view!.record.cacheBytes - previous + size);
    });
  },
);

defineMethod(CacheView.prototype, 'delete', function remove(this: unknown, request: unknown) {
  var view = this !== null && typeof this === 'object' ? cacheViews.get(this as object) : undefined;
  if (view === undefined) return Promise.reject(new TypeError('Illegal invocation'));
  var key = String(request);
  if (
    request !== null &&
    typeof request === 'object' &&
    typeof (request as { url?: unknown }).url === 'string'
  ) {
    key = String((request as { url: string }).url);
  }
  if (!Object.prototype.hasOwnProperty.call(view.entries, key)) return Promise.resolve(false);
  var size = view.entries[key]!;
  Reflect.deleteProperty(view.entries, key);
  view.record.cacheBytes = Math.max(0, view.record.cacheBytes - size);
  return Promise.resolve(true);
});
export function createCacheStorageView(record: BucketRecord): object {
  var storage = Object.create(CacheStorageView.prototype) as object;
  cacheStorageRecords.set(storage, record);
  return storage;
}
