// `navigator.storage`, `navigator.storageBuckets` and the bounded stores that
// feed their usage numbers.
//
// One state object is shared by every realm of a page through the host
// (`__zipStorageManagerState`). Records are keyed by the storage key (top-level
// origin + document origin) so same-origin frames share them and a cross-site
// window starts at zero. The module owns StorageManager, StorageBucketManager
// and StorageBucket, the `persistent-storage` flag of this API, a minimal
// IndexedDB store (open, deleteDatabase, object stores, transactions, quota
// abort) and the bucket CacheStorage view. Cache Storage and service worker
// registrations live in their own modules and report bytes to this one.
import { windowState } from './shared/window-state';
import {
  currentKey,
  defineGetterMixin,
  defineInterface,
  defineMethod,
  estimateFor,
  hasDocument,
  partition,
  shared,
  usageFor,
} from './storage_manager-runtime';
import type { UsageRecord } from './storage_manager-types';
import './storage_manager-idb';
import { bucketManager } from './storage_manager-bucket';

function StorageManager(this: unknown): never {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(StorageManager.prototype, Symbol.toStringTag, {
  value: 'StorageManager',
  configurable: true,
});

defineMethod(StorageManager.prototype, 'persisted', function persisted(this: unknown) {
  if (!(this instanceof StorageManager)) {
    return Promise.reject(new TypeError('Illegal invocation'));
  }
  var part = partition();
  if (part.opaque) return Promise.reject(new TypeError('The origin is opaque.'));
  return Promise.resolve(shared.persisted[part.key] === true);
});

defineMethod(StorageManager.prototype, 'estimate', function estimate(this: unknown) {
  if (!(this instanceof StorageManager)) {
    return Promise.reject(new TypeError('Illegal invocation'));
  }
  var part = partition();
  if (part.opaque) return Promise.reject(new TypeError('The origin is opaque.'));
  return Promise.resolve(estimateFor(part.key));
});

if (hasDocument) {
  defineMethod(StorageManager.prototype, 'persist', function persist(this: unknown) {
    if (!(this instanceof StorageManager)) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var part = partition();
    if (part.opaque) return Promise.reject(new TypeError('The origin is opaque.'));
    var state = 'prompt';
    try {
      var read = windowState(globalThis)['permissionGet'];
      if (typeof read === 'function') {
        state = String((read as (name: string) => unknown)('persistent-storage') || 'prompt');
      }
    } catch (error) {}
    if (state === 'denied') {
      return Promise.resolve(false);
    }
    shared.persisted[part.key] = true;
    return Promise.resolve(true);
  });
}

defineInterface('StorageManager', StorageManager);
var storageManager = Object.create(StorageManager.prototype) as object;

var navigatorObject = (globalThis as { navigator?: object | null }).navigator;
var navigatorPrototype: object | undefined;
if (hasDocument) {
  var NavigatorCtor = (globalThis as { Navigator?: { prototype?: object } }).Navigator;
  navigatorPrototype = NavigatorCtor !== undefined ? NavigatorCtor.prototype : undefined;
} else {
  var WorkerNavigatorCtor = (globalThis as { WorkerNavigator?: { prototype?: object } })
    .WorkerNavigator;
  navigatorPrototype =
    WorkerNavigatorCtor !== undefined ? WorkerNavigatorCtor.prototype : undefined;
}

function storageGetter(this: unknown): object {
  if (navigatorObject !== undefined && navigatorObject !== null && this !== navigatorObject) {
    throw new TypeError('Illegal invocation');
  }
  return storageManager;
}

function storageBucketsGetter(this: unknown): object {
  if (navigatorObject !== undefined && navigatorObject !== null && this !== navigatorObject) {
    throw new TypeError('Illegal invocation');
  }
  return bucketManager;
}

defineGetterMixin(navigatorPrototype, 'storage', storageGetter);
defineGetterMixin(navigatorPrototype, 'storageBuckets', storageBucketsGetter);
if (navigatorObject !== undefined && navigatorObject !== null) {
  try {
    if (navigatorPrototype === undefined || navigatorPrototype === null) {
      Object.defineProperty(navigatorObject, 'storage', {
        get: storageGetter,
        enumerable: true,
        configurable: true,
      });
      Object.defineProperty(navigatorObject, 'storageBuckets', {
        get: storageBucketsGetter,
        enumerable: true,
        configurable: true,
      });
    }
  } catch (error) {}
}

// ---- helpers for the cache and service worker modules ------------------

var state = windowState(globalThis) as Record<string, unknown>;
state['storageKey'] = function (): string {
  return currentKey();
};
state['storageUsageAdd'] = function (kind: unknown, delta: unknown): void {
  var key = currentKey();
  if (key === '') return;
  var amount = Number(delta);
  if (!isFinite(amount) || amount === 0) return;
  var record = usageFor(key);
  var name = String(kind) as keyof UsageRecord;
  var next = Number(record[name] || 0) + amount;
  record[name] = Math.max(0, next);
};
