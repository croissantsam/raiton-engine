// The Cache Storage API of a page: caches, CacheStorage and Cache.
//
// Installed in every realm by `zip_js::sw::install`, after `net.js`. The store
// is one plain object shared by every realm of the page: `records` is an array
// of `{ name, entries }` in creation order, and each entry holds a snapshot of
// its request and response (headers, metadata and body as a byte string).

import { host as zipHost } from 'zip:host';
import type { SwBridge, SwCacheRecord, SwCacheStore } from './00-intro-types';
import { installCache } from './00-intro-cache';
import { installCacheStorage } from './00-intro-storage';

(function () {
  'use strict';

  if ((zipHost as unknown as { __zipCacheClasses: unknown }).__zipCacheClasses === true) {
    return;
  }
  (zipHost as unknown as { __zipCacheClasses: boolean }).__zipCacheClasses = true;

  var bridge = zipHost.__zipNetBridge as unknown as SwBridge;
  var store = zipHost.__zipCacheStore as unknown as SwCacheStore;
  if (bridge === undefined || store === undefined) {
    return;
  }
  if (!Array.isArray(store.records)) {
    store.records = [];
  }

  var CACHE_RECORDS = new WeakMap<object, SwCacheRecord>();
  installCache(bridge, CACHE_RECORDS);
  installCacheStorage(bridge, store, CACHE_RECORDS);
})();
