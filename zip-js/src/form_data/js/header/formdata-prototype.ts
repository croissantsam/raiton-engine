import type { FormDataLike } from './types';
import { entriesOf, usvString, entryValue, FORM_BUILT } from './state';
import { FormData } from './formdata';

export function installFormData(): void {
  FormData.prototype.append = function append(this: object, name: unknown, value: unknown) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to execute 'append': 2 arguments required");
    }
    var filename = arguments.length > 2 ? arguments[2] : undefined;
    entriesOf(this).push([usvString(name), entryValue(value, filename, FORM_BUILT.has(this))]);
  };

  FormData.prototype.delete = function remove(this: object, name: unknown) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'delete': 1 argument required");
    }
    var wanted = String(name);
    var entries = entriesOf(this);
    for (var index = entries.length - 1; index >= 0; index--) {
      if (entries[index]![0] === wanted) {
        entries.splice(index, 1);
      }
    }
  };

  FormData.prototype.get = function get(this: object, name: unknown) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'get': 1 argument required");
    }
    var wanted = String(name);
    var entries = entriesOf(this);
    for (var index = 0; index < entries.length; index++) {
      if (entries[index]![0] === wanted) {
        return entries[index]![1];
      }
    }
    return null;
  };

  FormData.prototype.getAll = function getAll(this: object, name: unknown) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'getAll': 1 argument required");
    }
    var wanted = String(name);
    var entries = entriesOf(this);
    var values: unknown[] = [];
    for (var index = 0; index < entries.length; index++) {
      if (entries[index]![0] === wanted) {
        values.push(entries[index]![1]);
      }
    }
    return values;
  };

  FormData.prototype.has = function has(this: FormDataLike, name: string) {
    if (arguments.length < 1) {
      throw new TypeError("Failed to execute 'has': 1 argument required");
    }
    return this.get(name) !== null;
  };

  FormData.prototype.set = function set(this: object, name: unknown, value: unknown) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to execute 'set': 2 arguments required");
    }
    var filename = arguments.length > 2 ? arguments[2] : undefined;
    var wanted = usvString(name);
    var next = entryValue(value, filename, FORM_BUILT.has(this));
    var entries = entriesOf(this);
    var first = -1;
    for (var index = 0; index < entries.length; index++) {
      if (entries[index]![0] === wanted) {
        if (first < 0) {
          first = index;
        }
      }
    }
    if (first < 0) {
      entries.push([wanted, next]);
      return;
    }
    entries[first]![1] = next;
    for (index = entries.length - 1; index > first; index--) {
      if (entries[index]![0] === wanted) {
        entries.splice(index, 1);
      }
    }
  };

  FormData.prototype.entries = function entries(this: object) {
    var list = entriesOf(this);
    var index = 0;
    return {
      next: function () {
        if (index >= list.length) {
          return { done: true, value: undefined };
        }
        var entry = list[index++]!;
        return { done: false, value: [entry[0], entry[1]] };
      },
      [Symbol.iterator]: function () {
        return this;
      },
    };
  };

  FormData.prototype.keys = function keys() {
    var iterator = this.entries();
    return {
      next: function () {
        var step = iterator.next();
        return step.done ? step : { done: false, value: step.value[0] };
      },
      [Symbol.iterator]: function () {
        return this;
      },
    };
  };

  FormData.prototype.values = function values() {
    var iterator = this.entries();
    return {
      next: function () {
        var step = iterator.next();
        return step.done ? step : { done: false, value: step.value[1] };
      },
      [Symbol.iterator]: function () {
        return this;
      },
    };
  };

  FormData.prototype.forEach = function forEach(this: object, callback: unknown, thisArg: unknown) {
    if (typeof callback !== 'function') {
      throw new TypeError("Failed to execute 'forEach': the callback is not a function");
    }
    var entries = entriesOf(this);
    for (var index = 0; index < entries.length; index++) {
      callback.call(thisArg, entries[index]![1], entries[index]![0], this);
    }
  };

  Object.defineProperty(FormData.prototype, Symbol.iterator, {
    value: FormData.prototype.entries,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(FormData.prototype, Symbol.toStringTag, {
    value: 'FormData',
    configurable: true,
  });

  (globalThis as unknown as { FormData: unknown }).FormData = FormData;
}
