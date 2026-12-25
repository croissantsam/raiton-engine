//! `DataTransfer`, `DataTransferItem` and `DataTransferItemList`.
//!
//! The feature-module contract is in [`super`]. A transfer owns an ordered
//! store of string and file items; `types` is a frozen array that changes only
//! when the store changes, as the HTML standard says.

use crate::ScriptError;
use crate::bindings::error;
use v8::PinScope;

/// The drag data classes of one realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  if (zipHost.__zipDataTransferClasses === true) {
    return;
  }
  zipHost.__zipDataTransferClasses = true;

  var STORE = new WeakMap();

  function storeOf(transfer) {
    var store = STORE.get(transfer);
    if (store === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return store;
  }

  function normalizeType(type) {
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

  function refresh(transfer) {
    var store = storeOf(transfer);
    var types = store
      .filter(function (item) { return item.kind !== 'file'; })
      .map(function (item) { return item.type; });
    if (store.some(function (item) { return item.kind === 'file'; })) {
      types.push('Files');
    }
    transfer.__types = Object.freeze(types);
    var files = store
      .filter(function (item) { return item.kind === 'file'; })
      .map(function (item) { return item.data; });
    transfer.__files = typeof zipHost.__zipMakeFileList === 'function'
      ? zipHost.__zipMakeFileList(files) : Object.freeze(files);
    var items = transfer.__items;
    for (var index = 0; index < store.length; index++) {
      Object.defineProperty(items, String(index), {
        value: new DataTransferItem(store[index]), enumerable: true, configurable: true
      });
    }
    for (index = store.length; index < items.__length; index++) {
      delete items[String(index)];
    }
    items.__length = store.length;
  }

  function DataTransfer() {
    if (!new.target) {
      throw new TypeError("Failed to construct 'DataTransfer': use 'new'");
    }
    STORE.set(this, []);
    this.__dropEffect = 'none';
    this.__effectAllowed = 'none';
    this.__items = new DataTransferItemList(this);
    this.__length = 0;
    refresh(this);
  }

  Object.defineProperty(DataTransfer.prototype, 'dropEffect', {
    get: function () { return this.__dropEffect; },
    set: function (value) {
      var text = String(value);
      if (text === 'none' || text === 'copy' || text === 'link' || text === 'move') {
        this.__dropEffect = text;
      }
    },
    configurable: true
  });

  Object.defineProperty(DataTransfer.prototype, 'effectAllowed', {
    get: function () { return this.__effectAllowed; },
    set: function (value) {
      var text = String(value);
      if (text === 'none' || text === 'copy' || text === 'copyLink' ||
          text === 'copyMove' || text === 'link' || text === 'linkMove' ||
          text === 'move' || text === 'all' || text === 'uninitialized') {
        this.__effectAllowed = text;
      }
    },
    configurable: true
  });

  Object.defineProperty(DataTransfer.prototype, 'items', {
    get: function () { return this.__items; }, configurable: true
  });

  Object.defineProperty(DataTransfer.prototype, 'types', {
    get: function () { return this.__types; }, configurable: true
  });

  Object.defineProperty(DataTransfer.prototype, 'files', {
    get: function () { return this.__files; }, configurable: true
  });

  DataTransfer.prototype.setData = function setData(format, data) {
    var type = normalizeType(format);
    var text = String(data);
    var store = storeOf(this);
    for (var index = 0; index < store.length; index++) {
      if (store[index].type === type) {
        store[index].data = text;
        store[index].kind = 'string';
        refresh(this);
        return;
      }
    }
    store.push({ kind: 'string', type: type, data: text });
    refresh(this);
  };

  DataTransfer.prototype.getData = function getData(format) {
    var raw = String(format).trim().toLowerCase();
    var type = normalizeType(format);
    var store = storeOf(this);
    for (var index = 0; index < store.length; index++) {
      if (store[index].type === type) {
        if (store[index].kind !== 'string') {
          return '';
        }
        var text = String(store[index].data);
        // The `url` alias keeps only the first URL; `text/uri-list` is whole.
        if (raw === 'url') {
          var lines = text.split(/\r?\n/);
          for (var line = 0; line < lines.length; line++) {
            if (lines[line] !== '' && lines[line].charAt(0) !== '#') {
              return lines[line];
            }
          }
          return '';
        }
        return text;
      }
    }
    return '';
  };

  DataTransfer.prototype.clearData = function clearData(format) {
    var store = storeOf(this);
    if (format === undefined) {
      if (store.length === 0) {
        return;
      }
      store.length = 0;
      refresh(this);
      return;
    }
    var type = normalizeType(format);
    for (var index = store.length - 1; index >= 0; index--) {
      if (store[index].type === type) {
        store.splice(index, 1);
        refresh(this);
        return;
      }
    }
  };

  DataTransfer.prototype.setDragImage = function setDragImage() {};

  Object.defineProperty(DataTransfer.prototype, Symbol.toStringTag, {
    value: 'DataTransfer', configurable: true
  });

  function DataTransferItem(entry) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'DataTransferItem': use 'new'");
    }
    Object.defineProperty(this, '__entry', { value: entry });
  }
  Object.defineProperty(DataTransferItem.prototype, 'kind', {
    get: function () { return this.__entry.kind; }, configurable: true
  });
  Object.defineProperty(DataTransferItem.prototype, 'type', {
    get: function () { return this.__entry.type; }, configurable: true
  });
  DataTransferItem.prototype.getAsString = function getAsString(callback) {
    if (typeof callback !== 'function') {
      throw new TypeError("Failed to execute 'getAsString': the callback is not a function");
    }
    if (this.__entry.kind === 'string') {
      callback(String(this.__entry.data));
    }
  };
  DataTransferItem.prototype.getAsFile = function getAsFile() {
    return this.__entry.kind === 'file' ? this.__entry.data : null;
  };
  Object.defineProperty(DataTransferItem.prototype, Symbol.toStringTag, {
    value: 'DataTransferItem', configurable: true
  });

  function DataTransferItemList(transfer) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'DataTransferItemList': use 'new'");
    }
    Object.defineProperty(this, '__transfer', { value: transfer });
    Object.defineProperty(this, '__length', { value: 0, writable: true });
  }
  Object.defineProperty(DataTransferItemList.prototype, 'length', {
    get: function () { return storeOf(this.__transfer).length; }, configurable: true
  });
  DataTransferItemList.prototype.add = function add(data, type) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'add': 1 argument required");
    }
    var transfer = this.__transfer;
    var store = storeOf(transfer);
    var isFile = typeof File !== 'undefined' && data instanceof File;
    if (arguments.length < 2 && !isFile) {
      throw new TypeError("Failed to execute 'add': 2 arguments required");
    }
    var wanted = normalizeType(arguments.length < 2 ? data.type : type);
    for (var index = 0; index < store.length; index++) {
      if (!isFile && store[index].type === wanted) {
        throw new DOMException('The type is already present', 'NotSupportedError');
      }
    }
    store.push({ kind: isFile ? 'file' : 'string', type: wanted, data: data, enabled: true });
    refresh(transfer);
    return new DataTransferItem(store[store.length - 1]);
  };
  DataTransferItemList.prototype.remove = function remove(index) {
    var transfer = this.__transfer;
    var store = storeOf(transfer);
    var at = Number(index);
    if (!(at >= 0 && at < store.length && Math.floor(at) === at)) {
      return;
    }
    store[at].kind = '';
    store[at].type = '';
    store[at].enabled = false;
    store.splice(at, 1);
    refresh(transfer);
  };
  DataTransferItemList.prototype.clear = function clear() {
    var transfer = this.__transfer;
    var store = storeOf(transfer);
    if (store.length === 0) {
      return;
    }
    store.length = 0;
    refresh(transfer);
  };
  Object.defineProperty(DataTransferItemList.prototype, Symbol.toStringTag, {
    value: 'DataTransferItemList', configurable: true
  });

  globalThis.DataTransfer = DataTransfer;
  globalThis.DataTransferItem = DataTransferItem;
  globalThis.DataTransferItemList = DataTransferItemList;
})
"#;

/// Installs the drag data classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run_with_host(scope, CLASSES)
        .ok_or_else(|| error("cannot install the data transfer classes"))
}
