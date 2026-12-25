// The bounded IndexedDB surface: open, object stores, transactions and quota.
import {
  quotaError,
  bytesOf,
  createRequest,
  currentKey,
  fire,
  later,
  partition,
  shared,
} from './storage_manager-runtime';
import type { IdbDatabaseRecord, IdbStoreRecord } from './storage_manager-types';

function makeDb(
  namespace: string,
  record: IdbDatabaseRecord,
  quota: { get: () => number | null },
): Record<string, unknown> {
  var db: Record<string, unknown> = {
    name: record.name,
    version: record.version,
    objectStoreNames: {
      contains: function (name: unknown): boolean {
        return Object.prototype.hasOwnProperty.call(record.stores, String(name));
      },
      length: Object.keys(record.stores).length,
    },
    createObjectStore: function createObjectStore(name: unknown, options?: unknown) {
      var storeName = String(name);
      if (Object.prototype.hasOwnProperty.call(record.stores, storeName)) {
        throw new DOMException('The object store already exists.', 'ConstraintError');
      }
      var storeRecord: IdbStoreRecord = { entries: {} };
      record.stores[storeName] = storeRecord;
      record.size += 1024;
      void options;
      return {
        name: storeName,
        autoIncrement: false,
        keyPath: null,
        indexNames: {
          contains: function () {
            return false;
          },
        },
      };
    },
    deleteObjectStore: function deleteObjectStore(name: unknown) {
      var storeName = String(name);
      var removed = record.stores[storeName];
      if (removed !== undefined) {
        var entries = Object.keys(removed.entries);
        for (var index = 0; index < entries.length; index += 1) {
          record.size = Math.max(0, record.size - removed.entries[entries[index]!]!.size);
        }
        record.size = Math.max(0, record.size - 1024);
        Reflect.deleteProperty(record.stores, storeName);
      }
    },
    transaction: function transaction(stores: unknown, mode?: unknown) {
      return makeTransaction(namespace, record, stores, mode, quota);
    },
    close: function close() {},
  };
  void namespace;
  return db;
}

function makeTransaction(
  namespace: string,
  record: IdbDatabaseRecord,
  stores: unknown,
  mode: unknown,
  quota: { get: () => number | null },
): Record<string, unknown> {
  var pending: Array<{
    store: string;
    key: string;
    value: unknown;
    size: number;
    request: Record<string, unknown>;
  }> = [];
  var scheduled = false;
  var finished = false;
  var names: string[] = [];
  if (typeof stores === 'string') {
    names.push(stores);
  } else if (
    stores !== null &&
    stores !== undefined &&
    typeof (stores as { length?: unknown }).length === 'number'
  ) {
    for (var index = 0; index < (stores as { length: number }).length; index += 1) {
      names.push(String((stores as Record<number, unknown>)[index]));
    }
  }
  var txn: Record<string, unknown> = {
    error: null,
    mode: mode === 'readwrite' ? 'readwrite' : 'readonly',
    oncomplete: null,
    onabort: null,
    onerror: null,
    db: null,
    objectStore: function objectStore(name: unknown) {
      var storeName = String(name);
      if (!Object.prototype.hasOwnProperty.call(record.stores, storeName)) {
        throw new DOMException('The object store was not found.', 'NotFoundError');
      }
      return makeObjectStore(storeName);
    },
    abort: function abort() {
      if (finished) return;
      finished = true;
      txn['error'] = new DOMException('The transaction was aborted.', 'AbortError');
      later(function () {
        fire(txn, 'abort', { target: txn, currentTarget: txn });
      });
    },
  };

  function scheduleFlush(): void {
    if (scheduled || finished) return;
    scheduled = true;
    later(flush);
  }

  function flush(): void {
    scheduled = false;
    if (finished) return;
    var simulated = record.size;
    var changed: Record<string, Record<string, number>> = {};
    for (var index = 0; index < pending.length; index += 1) {
      var operation = pending[index]!;
      var storeRecord = record.stores[operation.store];
      if (storeRecord === undefined) continue;
      var previous = storeRecord.entries[operation.key];
      var previousSize = previous !== undefined ? previous.size : 0;
      simulated -= previousSize;
      var changedStore = changed[operation.store];
      if (changedStore === undefined) {
        changedStore = {};
        changed[operation.store] = changedStore;
      }
      var earlier = changedStore[operation.key];
      if (earlier !== undefined) simulated -= earlier;
      simulated += operation.size;
      changedStore[operation.key] = operation.size;
    }
    var limit = quota.get();
    if (limit !== null && limit !== undefined && simulated > limit) {
      finished = true;
      txn['error'] = quotaError();
      for (var errorIndex = 0; errorIndex < pending.length; errorIndex += 1) {
        var request = pending[errorIndex]!.request;
        request['error'] = txn['error'];
        request['readyState'] = 'done';
        fire(request, 'error', { target: request, currentTarget: request });
      }
      later(function () {
        fire(txn, 'error', { target: txn, currentTarget: txn });
        fire(txn, 'abort', { target: txn, currentTarget: txn });
      });
      return;
    }
    finished = true;
    for (var applyIndex = 0; applyIndex < pending.length; applyIndex += 1) {
      var applied = pending[applyIndex]!;
      var targetStore = record.stores[applied.store];
      if (targetStore === undefined) continue;
      targetStore.entries[applied.key] = { size: applied.size, value: applied.value };
      applied.request['result'] = applied.key;
      applied.request['readyState'] = 'done';
      fire(applied.request, 'success', {
        target: applied.request,
        currentTarget: applied.request,
      });
    }
    record.size = simulated;
    later(function () {
      fire(txn, 'complete', { target: txn, currentTarget: txn });
    });
  }

  function makeObjectStore(storeName: string): Record<string, unknown> {
    function add(value: unknown, key?: unknown): Record<string, unknown> {
      var request = createRequest();
      if (finished) {
        request['error'] = new DOMException(
          'The transaction has finished.',
          'TransactionInactiveError',
        );
        request['readyState'] = 'done';
        later(function () {
          fire(request, 'error', { target: request, currentTarget: request });
        });
        return request;
      }
      var entryKey = key === undefined || key === null ? String(pending.length + 1) : String(key);
      pending.push({
        store: storeName,
        key: entryKey,
        value: value,
        size: bytesOf(value),
        request: request,
      });
      scheduleFlush();
      return request;
    }
    return {
      name: storeName,
      add: add,
      put: add,
      get: function get(key: unknown) {
        var request = createRequest();
        later(function () {
          var storeRecord = record.stores[storeName];
          var entry = storeRecord !== undefined ? storeRecord.entries[String(key)] : undefined;
          request['result'] = entry !== undefined ? entry.value : undefined;
          request['readyState'] = 'done';
          fire(request, 'success', { target: request, currentTarget: request });
        });
        return request;
      },
      delete: function remove(key: unknown) {
        var request = createRequest();
        later(function () {
          var storeRecord = record.stores[storeName];
          if (storeRecord !== undefined) {
            var entry = storeRecord.entries[String(key)];
            if (entry !== undefined) {
              record.size = Math.max(0, record.size - entry.size);
              Reflect.deleteProperty(storeRecord.entries, String(key));
            }
          }
          request['readyState'] = 'done';
          fire(request, 'success', { target: request, currentTarget: request });
        });
        return request;
      },
      clear: function clear() {
        var request = createRequest();
        later(function () {
          var storeRecord = record.stores[storeName];
          if (storeRecord !== undefined) {
            var keys = Object.keys(storeRecord.entries);
            for (var index = 0; index < keys.length; index += 1) {
              record.size = Math.max(0, record.size - storeRecord.entries[keys[index]!]!.size);
            }
            storeRecord.entries = {};
          }
          request['readyState'] = 'done';
          fire(request, 'success', { target: request, currentTarget: request });
        });
        return request;
      },
      count: function count() {
        var request = createRequest();
        later(function () {
          var storeRecord = record.stores[storeName];
          request['result'] =
            storeRecord !== undefined ? Object.keys(storeRecord.entries).length : 0;
          request['readyState'] = 'done';
          fire(request, 'success', { target: request, currentTarget: request });
        });
        return request;
      },
    };
  }
  void namespace;
  return txn;
}

export function makeIndexedDB(
  namespace: string,
  quota: { get: () => number | null },
): Record<string, unknown> {
  return {
    open: function open(name: unknown, version?: unknown) {
      var request = createRequest();
      var databaseName = String(name);
      later(function () {
        var dbs = shared.idb[namespace];
        if (dbs === null || dbs === undefined) {
          dbs = {};
          shared.idb[namespace] = dbs;
        }
        var existing = dbs[databaseName];
        var oldVersion = 0;
        if (existing === undefined) {
          var requestedVersion =
            version === undefined || version === null
              ? 1
              : Math.max(1, Math.floor(Number(version)));
          existing = {
            name: databaseName,
            version: isFinite(requestedVersion) && requestedVersion >= 1 ? requestedVersion : 1,
            stores: {},
            size: 0,
          };
          dbs[databaseName] = existing;
        } else {
          oldVersion = existing.version;
        }
        request['result'] = makeDb(namespace, existing, quota);
        if (oldVersion < existing.version) {
          request['readyState'] = 'done';
          fire(request, 'upgradeneeded', {
            target: request,
            currentTarget: request,
            oldVersion: oldVersion,
            newVersion: existing.version,
          });
        }
        request['readyState'] = 'done';
        fire(request, 'success', { target: request, currentTarget: request });
      });
      return request;
    },
    deleteDatabase: function deleteDatabase(name: unknown) {
      var request = createRequest();
      var databaseName = String(name);
      later(function () {
        var dbs = shared.idb[namespace];
        if (dbs !== undefined) {
          Reflect.deleteProperty(dbs, databaseName);
        }
        request['result'] = undefined;
        request['readyState'] = 'done';
        fire(request, 'success', { target: request, currentTarget: request });
      });
      return request;
    },
    databases: function databases() {
      return Promise.resolve([]);
    },
    cmp: function cmp(a: unknown, b: unknown) {
      if ((a as never) < (b as never)) return -1;
      if ((a as never) > (b as never)) return 1;
      return 0;
    },
  };
}

var mainQuota = {
  get: function (): number | null {
    return null;
  },
};

function currentIndexedDB(): Record<string, unknown> {
  var namespace = currentKey();
  if (namespace === '') return makeIndexedDB('opaque', mainQuota);
  return makeIndexedDB(namespace, mainQuota);
}

if ((globalThis as { indexedDB?: unknown }).indexedDB === undefined) {
  var partForIndexedDB = partition();
  if (!partForIndexedDB.opaque) {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: currentIndexedDB(),
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
}
