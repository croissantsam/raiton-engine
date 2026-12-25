// StorageBucket and StorageBucketManager.
import {
  ORIGIN_QUOTA,
  currentKey,
  defineAttribute,
  defineInterface,
  defineMethod,
  detached,
  hasDocument,
  nameGetter,
  namespaceSize,
  partition,
  securityError,
  shared,
  unknownError,
} from './storage_manager-runtime';
import { makeIndexedDB } from './storage_manager-idb';
import { createCacheStorageView } from './storage_manager-cache';
import type { BucketRecord } from './storage_manager-types';

function validBucketName(name: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name);
}

function bucketMap(key: string): Record<string, BucketRecord> {
  var map = shared.buckets[key];
  if (map === null || map === undefined) {
    map = {};
    shared.buckets[key] = map;
  }
  return map;
}

var bucketRecords = new WeakMap<object, BucketRecord>();
var bucketCacheStorage = new WeakMap<object, object>();
var bucketFactories = new WeakMap<object, object>();

function recordOf(receiver: unknown): BucketRecord | null {
  if (receiver === null || typeof receiver !== 'object') return null;
  var record = bucketRecords.get(receiver as object);
  return record === undefined ? null : record;
}

function liveRecord(receiver: unknown): BucketRecord | null {
  var record = recordOf(receiver);
  if (record === null) return null;
  if (record.deleted || bucketMap(currentKey())[record.name] !== record) return null;
  return record;
}

function makeBucketHandle(record: BucketRecord): object {
  var handle = Object.create(StorageBucket.prototype) as object;
  bucketRecords.set(handle, record);
  return handle;
}

function bucketUsage(record: BucketRecord): number {
  return Math.max(0, record.cacheBytes) + Math.max(0, namespaceSize(record.id));
}

function StorageBucket(this: unknown): never {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(StorageBucket.prototype, Symbol.toStringTag, {
  value: 'StorageBucket',
  configurable: true,
});

defineAttribute(StorageBucket.prototype, 'name', function name(this: unknown) {
  var record = recordOf(this);
  if (record === null) throw new TypeError('Illegal invocation');
  return record.name;
});

defineMethod(StorageBucket.prototype, 'persisted', function persisted(this: unknown) {
  var record = recordOf(this);
  if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
  if (liveRecord(this) === null) return Promise.reject(unknownError());
  return Promise.resolve(record.persisted === true);
});

if (hasDocument) {
  defineMethod(StorageBucket.prototype, 'persist', function persist(this: unknown) {
    var record = recordOf(this);
    if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
    if (liveRecord(this) === null) return Promise.reject(unknownError());
    var part = partition();
    if (part.opaque) return Promise.reject(new TypeError('The origin is opaque.'));
    record.persisted = true;
    return Promise.resolve(true);
  });
}

defineMethod(StorageBucket.prototype, 'estimate', function estimate(this: unknown) {
  var record = recordOf(this);
  if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
  if (liveRecord(this) === null) return Promise.reject(unknownError());
  var quota = record.quota !== null ? record.quota : ORIGIN_QUOTA;
  return Promise.resolve({
    usage: bucketUsage(record),
    quota: quota,
    usageDetails: {},
  });
});

defineMethod(StorageBucket.prototype, 'durability', function durability(this: unknown) {
  var record = recordOf(this);
  if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
  if (liveRecord(this) === null) return Promise.reject(unknownError());
  return Promise.resolve(record.durability);
});

defineMethod(StorageBucket.prototype, 'expires', function expires(this: unknown) {
  var record = recordOf(this);
  if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
  if (liveRecord(this) === null) return Promise.reject(unknownError());
  return Promise.resolve(record.expires);
});

defineMethod(
  StorageBucket.prototype,
  'setExpires',
  function setExpires(this: unknown, expires: unknown) {
    var record = recordOf(this);
    if (record === null) return Promise.reject(new TypeError('Illegal invocation'));
    if (expires === undefined) {
      return Promise.reject(
        new TypeError(
          "Failed to execute 'setExpires' on 'StorageBucket': 1 argument required, but only 0 present.",
        ),
      );
    }
    if (liveRecord(this) === null) return Promise.reject(unknownError());
    var value = Number(expires);
    if (!isFinite(value)) return Promise.reject(new TypeError('Invalid expires value'));
    record.expires = value;
    return Promise.resolve(undefined);
  },
);

defineMethod(StorageBucket.prototype, 'getDirectory', function getDirectory() {
  return Promise.reject(new DOMException('The operation is not supported.', 'NotSupportedError'));
});

function bucketFactoryFor(record: BucketRecord): object {
  var existing = bucketFactories.get(record as unknown as object);
  if (existing !== undefined) return existing;
  var factory = makeIndexedDB(record.id, {
    get: function (): number | null {
      return record.quota;
    },
  });
  bucketFactories.set(record as unknown as object, factory);
  return factory;
}

defineAttribute(StorageBucket.prototype, 'indexedDB', function indexedDB(this: unknown) {
  var record = recordOf(this);
  if (record === null) throw new TypeError('Illegal invocation');
  if (liveRecord(this) === null) throw unknownError();
  return bucketFactoryFor(record);
});

defineAttribute(StorageBucket.prototype, 'caches', function caches(this: unknown) {
  var record = recordOf(this);
  if (record === null) throw new TypeError('Illegal invocation');
  if (liveRecord(this) === null) throw unknownError();
  var existing = bucketCacheStorage.get(record as unknown as object);
  if (existing !== undefined) return existing;
  var storage = createCacheStorageView(record);
  bucketCacheStorage.set(record as unknown as object, storage);
  return storage;
});

function StorageBucketManager(this: unknown): never {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(StorageBucketManager.prototype, Symbol.toStringTag, {
  value: 'StorageBucketManager',
  configurable: true,
});

var bucketManager = Object.create(StorageBucketManager.prototype) as object;

function managerRejects(receiver: unknown): Error | null {
  if (receiver !== bucketManager) return new TypeError('Illegal invocation');
  if (detached()) return new TypeError('The frame is detached.');
  if (partition().opaque) return securityError();
  return null;
}

defineMethod(
  StorageBucketManager.prototype,
  'open',
  function open(this: unknown, name: unknown, ...rest: unknown[]) {
    var invalid = managerRejects(this);
    if (invalid !== null) {
      return Promise.reject(invalid);
    }
    if (name === undefined) {
      return Promise.reject(
        new TypeError(
          "Failed to execute 'open' on 'StorageBucketManager': 1 argument required, but only 0 present.",
        ),
      );
    }
    var bucketName = String(name);
    if (!validBucketName(bucketName)) {
      return Promise.reject(new TypeError('Invalid bucket name'));
    }
    var options =
      rest.length > 0 && rest[0] !== undefined && rest[0] !== null
        ? (rest[0] as Record<string, unknown>)
        : {};
    var quotaValue: number | null = null;
    var quotaRaw = options['quota'];
    if (quotaRaw !== undefined) {
      var quotaNumber = Number(quotaRaw);
      if (!isFinite(quotaNumber) || quotaNumber < 1 || quotaNumber > Number.MAX_SAFE_INTEGER) {
        return Promise.reject(new TypeError('Invalid bucket quota'));
      }
      quotaValue = Math.floor(quotaNumber);
    }
    var durabilityRaw = options['durability'];
    var durabilityValue: string | null = null;
    if (durabilityRaw !== undefined) {
      var durabilityText = String(durabilityRaw);
      if (durabilityText !== 'strict' && durabilityText !== 'relaxed') {
        return Promise.reject(new TypeError('Invalid bucket durability'));
      }
      durabilityValue = durabilityText;
    }
    var expiresValue: number | null = null;
    var expiresRaw = options['expires'];
    if (expiresRaw !== undefined) {
      var expiresNumber = Number(expiresRaw);
      if (isFinite(expiresNumber)) expiresValue = expiresNumber;
    }
    var persistedRaw = options['persisted'];
    var key = currentKey();
    var map = bucketMap(key);
    var record = map[bucketName];
    if (record === undefined) {
      shared.seq += 1;
      record = {
        id: key + '|b:' + bucketName + ':' + String(shared.seq),
        name: bucketName,
        quota: quotaValue,
        durability: durabilityValue !== null ? durabilityValue : 'relaxed',
        expires: expiresValue,
        persisted: persistedRaw === true,
        deleted: false,
        cacheBytes: 0,
        caches: {},
      };
      map[bucketName] = record;
    } else {
      if (quotaValue !== null) record.quota = quotaValue;
      if (durabilityValue !== null) record.durability = durabilityValue;
      if (expiresValue !== null) record.expires = expiresValue;
      if (persistedRaw !== undefined) record.persisted = persistedRaw === true;
    }
    return Promise.resolve(makeBucketHandle(record));
  },
);

defineMethod(StorageBucketManager.prototype, 'keys', function keys(this: unknown) {
  var invalid = managerRejects(this);
  if (invalid !== null) return Promise.reject(invalid);
  var map = bucketMap(currentKey());
  var names = Object.keys(map).filter(function (name) {
    return map[name] !== undefined && !map[name]!.deleted;
  });
  names.sort();
  return Promise.resolve(names);
});

var bucketDeleteMethod = function deleteBucket(this: unknown, name: unknown) {
  var invalid = managerRejects(this);
  if (invalid !== null) return Promise.reject(invalid);
  if (name === undefined) {
    return Promise.reject(
      new TypeError(
        "Failed to execute 'delete' on 'StorageBucketManager': 1 argument required, but only 0 present.",
      ),
    );
  }
  var bucketName = String(name);
  if (!validBucketName(bucketName)) {
    return Promise.reject(new TypeError('Invalid bucket name'));
  }
  var map = bucketMap(currentKey());
  var record = map[bucketName];
  if (record !== undefined) {
    record.deleted = true;
    Reflect.deleteProperty(map, bucketName);
  }
  return Promise.resolve(undefined);
};
nameGetter(bucketDeleteMethod, 'delete');
defineMethod(StorageBucketManager.prototype, 'delete', bucketDeleteMethod);

defineInterface('StorageBucketManager', StorageBucketManager);
defineInterface('StorageBucket', StorageBucket);

export { bucketManager };
