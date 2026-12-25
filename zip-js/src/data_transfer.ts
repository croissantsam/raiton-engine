// `DataTransfer`, `DataTransferItem` and `DataTransferItemList`.
//
// A transfer owns an ordered store of string and file items; `types` is a
// frozen array that changes only when the store changes, as the HTML standard
// says.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface DataTransferHost {
    __zipDataTransferClasses?: boolean;
    __zipMakeFileList?: (files: unknown[]) => unknown;
  }

  interface DataTransferItemRecord {
    kind: string;
    type: string;
    data: unknown;
    enabled?: boolean;
  }

  interface DataTransferRecord {
    __dropEffect: string;
    __effectAllowed: string;
    __items: DataTransferItemListRecord;
    __length: number;
    __types?: unknown;
    __files?: unknown;
  }

  interface DataTransferItemListRecord {
    __transfer: DataTransferRecord;
    __length: number;
  }

  interface DataTransferItemInstance {
    __entry: DataTransferItemRecord;
  }

  interface DataTransferItemListInstance extends DataTransferItemListRecord {
    __length: number;
  }

  var host = zipHost as unknown as DataTransferHost;

  if (host.__zipDataTransferClasses === true) {
    return;
  }
  host.__zipDataTransferClasses = true;

  var STORE = new WeakMap<object, DataTransferItemRecord[]>();

  function storeOf(transfer: unknown): DataTransferItemRecord[] {
    var store = STORE.get(transfer as object);
    if (store === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return store;
  }

  function normalizeType(type: unknown): string {
    var text = String(type).trim().toLowerCase();
    var parameter = text.indexOf(';');
    if (parameter >= 0) {
      text = text.slice(0, parameter).trim();
    }
    if (text === 'text') {
      return 'text/plain';
    }
    if (text === 'url') {
      return 'text/uri-list';
    }
    return text;
  }

  function refresh(transfer: DataTransferRecord): void {
    var store = storeOf(transfer);
    var types = store
      .filter(function (item) {
        return item.kind !== 'file';
      })
      .map(function (item) {
        return item.type;
      });
    if (
      store.some(function (item) {
        return item.kind === 'file';
      })
    ) {
      types.push('Files');
    }
    transfer.__types = Object.freeze(types);
    var files = store
      .filter(function (item) {
        return item.kind === 'file';
      })
      .map(function (item) {
        return item.data;
      });
    transfer.__files =
      typeof host.__zipMakeFileList === 'function'
        ? host.__zipMakeFileList(files)
        : Object.freeze(files);
    var items = transfer.__items as DataTransferItemListInstance;
    var DataTransferItemCtor = DataTransferItem as unknown as new (
      entry: DataTransferItemRecord,
    ) => object;
    for (var index = 0; index < store.length; index++) {
      Object.defineProperty(items, String(index), {
        value: new DataTransferItemCtor(store[index]!),
        enumerable: true,
        configurable: true,
      });
    }
    for (index = store.length; index < items.__length; index++) {
      Reflect.deleteProperty(items, String(index));
    }
    items.__length = store.length;
  }

  function DataTransfer(this: unknown): void {
    if (!new.target) {
      throw new TypeError("Failed to construct 'DataTransfer': use 'new'");
    }
    var transfer = this as DataTransferRecord;
    STORE.set(transfer, []);
    transfer.__dropEffect = 'none';
    transfer.__effectAllowed = 'none';
    var DataTransferItemListCtor = DataTransferItemList as unknown as new (
      transfer: DataTransferRecord,
    ) => DataTransferItemListRecord;
    transfer.__items = new DataTransferItemListCtor(transfer);
    transfer.__length = 0;
    refresh(transfer);
  }

  Object.defineProperty(DataTransfer.prototype, 'dropEffect', {
    get: function (this: unknown) {
      return (this as DataTransferRecord).__dropEffect;
    },
    set: function (this: unknown, value: unknown) {
      var text = String(value);
      if (text === 'none' || text === 'copy' || text === 'link' || text === 'move') {
        (this as DataTransferRecord).__dropEffect = text;
      }
    },
    configurable: true,
  });

  Object.defineProperty(DataTransfer.prototype, 'effectAllowed', {
    get: function (this: unknown) {
      return (this as DataTransferRecord).__effectAllowed;
    },
    set: function (this: unknown, value: unknown) {
      var text = String(value);
      if (
        text === 'none' ||
        text === 'copy' ||
        text === 'copyLink' ||
        text === 'copyMove' ||
        text === 'link' ||
        text === 'linkMove' ||
        text === 'move' ||
        text === 'all' ||
        text === 'uninitialized'
      ) {
        (this as DataTransferRecord).__effectAllowed = text;
      }
    },
    configurable: true,
  });

  Object.defineProperty(DataTransfer.prototype, 'items', {
    get: function (this: unknown) {
      return (this as DataTransferRecord).__items;
    },
    configurable: true,
  });

  Object.defineProperty(DataTransfer.prototype, 'types', {
    get: function (this: unknown) {
      return (this as DataTransferRecord).__types;
    },
    configurable: true,
  });

  Object.defineProperty(DataTransfer.prototype, 'files', {
    get: function (this: unknown) {
      return (this as DataTransferRecord).__files;
    },
    configurable: true,
  });

  Object.defineProperty(DataTransfer.prototype, 'setData', {
    value: function setData(this: unknown, format: unknown, data: unknown) {
      var type = normalizeType(format);
      var text = String(data);
      var transfer = this as DataTransferRecord;
      var store = storeOf(transfer);
      for (var index = 0; index < store.length; index++) {
        if (store[index]!.type === type) {
          store[index]!.data = text;
          store[index]!.kind = 'string';
          refresh(transfer);
          return;
        }
      }
      store.push({ kind: 'string', type: type, data: text });
      refresh(transfer);
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(DataTransfer.prototype, 'getData', {
    value: function getData(this: unknown, format: unknown) {
      var raw = String(format).trim().toLowerCase();
      var type = normalizeType(format);
      var store = storeOf(this as DataTransferRecord);
      for (var index = 0; index < store.length; index++) {
        if (store[index]!.type === type) {
          if (store[index]!.kind !== 'string') {
            return '';
          }
          var text = String(store[index]!.data);
          // The `url` alias keeps only the first URL; `text/uri-list` is whole.
          if (raw === 'url') {
            var lines = text.split(/\r?\n/);
            for (var line = 0; line < lines.length; line++) {
              if (lines[line] !== '' && lines[line]!.charAt(0) !== '#') {
                return lines[line];
              }
            }
            return '';
          }
          return text;
        }
      }
      return '';
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(DataTransfer.prototype, 'clearData', {
    value: function clearData(this: unknown, format: unknown) {
      var transfer = this as DataTransferRecord;
      var store = storeOf(transfer);
      if (format === undefined) {
        if (store.length === 0) {
          return;
        }
        store.length = 0;
        refresh(transfer);
        return;
      }
      var type = normalizeType(format);
      for (var index = store.length - 1; index >= 0; index--) {
        if (store[index]!.type === type) {
          store.splice(index, 1);
          refresh(transfer);
          return;
        }
      }
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(DataTransfer.prototype, 'setDragImage', {
    value: function setDragImage() {},
    writable: true,
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(DataTransfer.prototype, Symbol.toStringTag, {
    value: 'DataTransfer',
    configurable: true,
  });

  function DataTransferItem(this: unknown, entry: DataTransferItemRecord): void {
    if (!new.target) {
      throw new TypeError("Failed to construct 'DataTransferItem': use 'new'");
    }
    Object.defineProperty(this, '__entry', { value: entry });
  }
  Object.defineProperty(DataTransferItem.prototype, 'kind', {
    get: function (this: unknown) {
      return (this as DataTransferItemInstance).__entry.kind;
    },
    configurable: true,
  });
  Object.defineProperty(DataTransferItem.prototype, 'type', {
    get: function (this: unknown) {
      return (this as DataTransferItemInstance).__entry.type;
    },
    configurable: true,
  });
  Object.defineProperty(DataTransferItem.prototype, 'getAsString', {
    value: function getAsString(this: unknown, callback: unknown) {
      if (typeof callback !== 'function') {
        throw new TypeError("Failed to execute 'getAsString': the callback is not a function");
      }
      var entry = (this as DataTransferItemInstance).__entry;
      if (entry.kind === 'string') {
        (callback as (text: string) => void)(String(entry.data));
      }
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(DataTransferItem.prototype, 'getAsFile', {
    value: function getAsFile(this: unknown) {
      var entry = (this as DataTransferItemInstance).__entry;
      return entry.kind === 'file' ? entry.data : null;
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(DataTransferItem.prototype, Symbol.toStringTag, {
    value: 'DataTransferItem',
    configurable: true,
  });

  function DataTransferItemList(this: unknown, transfer: DataTransferRecord): void {
    if (!new.target) {
      throw new TypeError("Failed to construct 'DataTransferItemList': use 'new'");
    }
    Object.defineProperty(this, '__transfer', { value: transfer });
    Object.defineProperty(this, '__length', { value: 0, writable: true });
  }
  Object.defineProperty(DataTransferItemList.prototype, 'length', {
    get: function (this: unknown) {
      return storeOf((this as DataTransferItemListInstance).__transfer).length;
    },
    configurable: true,
  });
  Object.defineProperty(DataTransferItemList.prototype, 'add', {
    value: function add(this: unknown, data: unknown, type: unknown) {
      if (arguments.length < 1) {
        throw new TypeError("Failed to execute 'add': 1 argument required");
      }
      var list = this as DataTransferItemListInstance;
      var transfer = list.__transfer;
      var store = storeOf(transfer);
      var FileClass = (globalThis as unknown as { File?: new (...args: never[]) => unknown }).File;
      var isFile = typeof FileClass !== 'undefined' && data instanceof FileClass;
      if (arguments.length < 2 && !isFile) {
        throw new TypeError("Failed to execute 'add': 2 arguments required");
      }
      var wanted = normalizeType(arguments.length < 2 ? (data as { type?: unknown }).type : type);
      for (var index = 0; index < store.length; index++) {
        if (!isFile && store[index]!.type === wanted) {
          throw new DOMException('The type is already present', 'NotSupportedError');
        }
      }
      store.push({ kind: isFile ? 'file' : 'string', type: wanted, data: data, enabled: true });
      refresh(transfer);
      var DataTransferItemCtor = DataTransferItem as unknown as new (
        entry: DataTransferItemRecord,
      ) => object;
      return new DataTransferItemCtor(store[store.length - 1]!);
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(DataTransferItemList.prototype, 'remove', {
    value: function remove(this: unknown, index: unknown) {
      var transfer = (this as DataTransferItemListInstance).__transfer;
      var store = storeOf(transfer);
      var at = Number(index);
      if (!(at >= 0 && at < store.length && Math.floor(at) === at)) {
        return;
      }
      var entry = store[at]!;
      entry.kind = '';
      entry.type = '';
      entry.enabled = false;
      store.splice(at, 1);
      refresh(transfer);
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(DataTransferItemList.prototype, 'clear', {
    value: function clear(this: unknown) {
      var transfer = (this as DataTransferItemListInstance).__transfer;
      var store = storeOf(transfer);
      if (store.length === 0) {
        return;
      }
      store.length = 0;
      refresh(transfer);
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(DataTransferItemList.prototype, Symbol.toStringTag, {
    value: 'DataTransferItemList',
    configurable: true,
  });

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  globalRecord['DataTransfer'] = DataTransfer;
  globalRecord['DataTransferItem'] = DataTransferItem;
  globalRecord['DataTransferItemList'] = DataTransferItemList;
})();
