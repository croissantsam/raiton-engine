// The `Cache` interface: match, matchAll, add, addAll, put, delete and keys.
import type { SwBridge, SwBridgeInfo, SwCacheEntry, SwCacheRecord } from './00-intro-types';
import {
  defineMethod,
  denied,
  entryBytes,
  entryMatches,
  entryRequestInfo,
  isHttpUrl,
  queryOptions,
  toRequest,
  usageAdd,
} from './00-intro-helpers';
import { addAllInto, fetchForAdd, putInto } from './00-intro-store';

export function createCache(
  record: SwCacheRecord,
  cacheRecords: WeakMap<object, SwCacheRecord>,
): object {
  var cache = Object.create(CACHE_CTORS_CACHE.prototype);
  cacheRecords.set(cache, record);
  return cache as object;
}

// The constructor is installed once per realm; this placeholder keeps the
// exported helper above able to create cache instances.
const CACHE_CTORS_CACHE: { prototype: object } = { prototype: {} };

export function installCache(bridge: SwBridge, cacheRecords: WeakMap<object, SwCacheRecord>): void {
  function Cache() {
    throw new TypeError('Illegal constructor');
  }
  CACHE_CTORS_CACHE.prototype = Cache.prototype;
  Object.defineProperty(Cache.prototype, Symbol.toStringTag, {
    value: 'Cache',
    configurable: true,
  });

  defineMethod(
    Cache.prototype,
    'match',
    function match(this: unknown, request: unknown, options: unknown) {
      var record = cacheRecords.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      if (request === undefined) {
        return Promise.reject(new TypeError('Cache.match requires a request'));
      }
      var query;
      try {
        query = entryRequestInfo(bridge, toRequest(request));
      } catch (error) {
        return Promise.reject(error);
      }
      if (query.method !== 'GET' && query.method !== 'HEAD') {
        return Promise.resolve(undefined);
      }
      var settings = queryOptions(options);
      if (!isHttpUrl(query.url)) {
        return Promise.resolve(undefined);
      }
      for (var index = 0; index < record.entries.length; index++) {
        if (entryMatches(record.entries[index]!, query, settings)) {
          return Promise.resolve(bridge.responseFrom(record.entries[index]!.response));
        }
      }
      return Promise.resolve(undefined);
    },
    1,
  );

  defineMethod(
    Cache.prototype,
    'matchAll',
    function matchAll(this: unknown, request: unknown, options: unknown) {
      var record = cacheRecords.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      if (request === undefined) {
        var all: unknown[] = [];
        for (var index = 0; index < record.entries.length; index++) {
          all.push(bridge.responseFrom(record.entries[index]!.response));
        }
        return Promise.resolve(all);
      }
      var query;
      try {
        query = entryRequestInfo(bridge, toRequest(request));
      } catch (error) {
        return Promise.reject(error);
      }
      if (query.method !== 'GET' && query.method !== 'HEAD') {
        return Promise.resolve([]);
      }
      var settings = queryOptions(options);
      if (!isHttpUrl(query.url)) {
        return Promise.resolve([]);
      }
      var results: unknown[] = [];
      for (var index = 0; index < record.entries.length; index++) {
        if (entryMatches(record.entries[index]!, query, settings)) {
          results.push(bridge.responseFrom(record.entries[index]!.response));
        }
      }
      return Promise.resolve(results);
    },
    0,
  );

  defineMethod(Cache.prototype, 'add', function add(this: unknown, request: unknown) {
    var found = cacheRecords.get(this as object);
    if (found === undefined) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var record = found;
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    if (request === undefined) {
      return Promise.reject(new TypeError('Cache.add requires a request'));
    }
    var parsed: Request;
    var info: SwBridgeInfo;
    try {
      parsed = toRequest(request);
      info = bridge.requestInfo(parsed);
    } catch (error) {
      return Promise.reject(error);
    }
    if (info.method !== 'GET') {
      return Promise.reject(new TypeError('Cache.add requires a GET request'));
    }
    if (!isHttpUrl(info.url)) {
      return Promise.reject(new TypeError('Cache.add requires an HTTP(S) URL'));
    }
    return fetchForAdd(bridge, parsed).then(function (response: Response) {
      return putInto(bridge, record, parsed, response);
    });
  });

  defineMethod(Cache.prototype, 'addAll', function addAll(this: unknown, requests: unknown) {
    var record = cacheRecords.get(this as object);
    if (record === undefined) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var blocked = denied();
    if (blocked !== null) {
      return Promise.reject(blocked);
    }
    return addAllInto(bridge, record, requests);
  });

  defineMethod(
    Cache.prototype,
    'put',
    function put(this: unknown, request: unknown, response: unknown) {
      var record = cacheRecords.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      return putInto(bridge, record, request, response);
    },
  );

  defineMethod(
    Cache.prototype,
    'delete',
    function deleteEntry(this: unknown, request: unknown, options: unknown) {
      var record = cacheRecords.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      if (request === undefined) {
        return Promise.reject(new TypeError('Cache.delete requires a request'));
      }
      var query;
      try {
        query = entryRequestInfo(bridge, toRequest(request));
      } catch (error) {
        return Promise.reject(error);
      }
      if (query.method !== 'GET' && query.method !== 'HEAD') {
        return Promise.resolve(false);
      }
      var settings = queryOptions(options);
      if (!isHttpUrl(query.url)) {
        return Promise.resolve(false);
      }
      var kept: SwCacheEntry[] = [];
      var removed = false;
      var removedBytes = 0;
      for (var index = 0; index < record.entries.length; index++) {
        if (entryMatches(record.entries[index]!, query, settings)) {
          removed = true;
          removedBytes += entryBytes(record.entries[index]!);
        } else {
          kept.push(record.entries[index]!);
        }
      }
      if (removed) {
        record.entries = kept;
        usageAdd(-removedBytes);
      }
      return Promise.resolve(removed);
    },
    1,
  );

  defineMethod(
    Cache.prototype,
    'keys',
    function keys(this: unknown, request: unknown, options: unknown) {
      var record = cacheRecords.get(this as object);
      if (record === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var blocked = denied();
      if (blocked !== null) {
        return Promise.reject(blocked);
      }
      if (request === undefined) {
        var all: unknown[] = [];
        for (var index = 0; index < record.entries.length; index++) {
          all.push(bridge.requestFrom(record.entries[index]!.request));
        }
        return Promise.resolve(all);
      }
      var query;
      try {
        query = entryRequestInfo(bridge, toRequest(request));
      } catch (error) {
        return Promise.reject(error);
      }
      if (query.method !== 'GET' && query.method !== 'HEAD') {
        return Promise.resolve([]);
      }
      var settings = queryOptions(options);
      if (!isHttpUrl(query.url)) {
        return Promise.resolve([]);
      }
      var results: unknown[] = [];
      for (var position = 0; position < record.entries.length; position++) {
        if (entryMatches(record.entries[position]!, query, settings)) {
          results.push(bridge.requestFrom(record.entries[position]!.request));
        }
      }
      return Promise.resolve(results);
    },
    0,
  );

  Object.defineProperty(Cache, 'prototype', { writable: false });
  (globalThis as unknown as { Cache: unknown }).Cache = Cache;
}
