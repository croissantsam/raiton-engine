import { host as zipHost } from 'zip:host';
import type { CustomCallback, CustomDefinition, CustomNode, CustomRegistryRecord } from './types';
import {
  BUILTIN,
  CTOR_DEFS,
  GLOBAL,
  REGISTRIES,
  activateLocal,
  isValidName,
  recordOf,
  setGlobalRegistry,
  syntaxError,
} from './state';
import { callCallback, collectUpgrades, upgrade } from './upgrade';

export function CustomElementRegistry(this: object) {
  if (new.target === undefined) {
    throw new TypeError("Class constructor CustomElementRegistry cannot be invoked without 'new'");
  }
  var record: CustomRegistryRecord = {
    registry: this,
    definitions: new Map<string, CustomDefinition>(),
    constructors: new Map<unknown, CustomDefinition>(),
    waiting: new Map<string, ((ctor: unknown) => void)[]>(),
    roots: new Set<CustomNode>(),
  };
  REGISTRIES.set(this, record);
}
Object.defineProperty(CustomElementRegistry.prototype, Symbol.toStringTag, {
  value: 'CustomElementRegistry',
  configurable: true,
});

CustomElementRegistry.prototype.define = function define(
  this: object,
  name: unknown,
  constructor: unknown,
  options?: unknown,
) {
  if (arguments.length < 2) {
    throw new TypeError("Failed to execute 'define': 2 arguments required.");
  }
  var record = recordOf(this);
  var key = String(name);
  if (!isValidName(key)) {
    throw syntaxError("'" + key + "' is not a valid custom element name");
  }
  if (typeof constructor !== 'function') {
    throw new TypeError('The constructor is not callable');
  }
  if (record.definitions.has(key)) {
    throw new DOMException("the name '" + key + "' is already defined", 'NotSupportedError');
  }
  if (record.constructors.has(constructor)) {
    throw new DOMException('the constructor is already registered', 'NotSupportedError');
  }
  var extendsName = null;
  if (options !== undefined && options !== null) {
    var ext = (options as Record<string, unknown>)['extends'];
    if (ext !== undefined) {
      var extName = String(ext);
      if (BUILTIN[extName] !== true) {
        throw new DOMException(
          "'" + extName + "' is not a valid built-in element to extend",
          'NotSupportedError',
        );
      }
      extendsName = extName;
    }
  }
  var prototype = (constructor as { prototype: unknown }).prototype;
  if (prototype === null || (typeof prototype !== 'object' && typeof prototype !== 'function')) {
    throw new TypeError('The constructor has no prototype');
  }
  function callback(name: string): CustomCallback | null {
    var value = (prototype as Record<string, unknown>)[name];
    return typeof value === 'function' ? (value as CustomCallback) : null;
  }
  var observed: string[] = [];
  var observedRaw = (constructor as { observedAttributes?: unknown }).observedAttributes;
  if (observedRaw !== undefined && observedRaw !== null) {
    if (typeof observedRaw !== 'object' && typeof observedRaw !== 'function') {
      throw new TypeError('observedAttributes is not a sequence');
    }
    var iterable = observedRaw as {
      [Symbol.iterator]?: () => Iterator<unknown>;
      length?: unknown;
    };
    var makeIterator = iterable[Symbol.iterator];
    if (typeof makeIterator === 'function') {
      var iterator = makeIterator.call(iterable);
      for (;;) {
        var step = iterator.next();
        if (step.done === true) break;
        var entry = String(step.value);
        if (observed.indexOf(entry) === -1) observed.push(entry);
      }
    } else {
      var observedLength = Number(iterable.length);
      if (!isFinite(observedLength) || observedLength < 0) {
        throw new TypeError('observedAttributes has no valid length');
      }
      for (var observedIndex = 0; observedIndex < observedLength; observedIndex++) {
        var item = String((observedRaw as Record<number, unknown>)[observedIndex]);
        if (observed.indexOf(item) === -1) observed.push(item);
      }
    }
  }
  var definition: CustomDefinition = {
    name: key,
    ctor: constructor as CustomDefinition['ctor'],
    extends: extendsName,
    registry: this,
    callbacks: {
      connected: callback('connectedCallback'),
      disconnected: callback('disconnectedCallback'),
      connectedMove: callback('connectedMoveCallback'),
      attributeChanged: callback('attributeChangedCallback'),
      adopted: callback('adoptedCallback'),
    },
    observed: observed,
  };
  activateLocal();
  record.definitions.set(key, definition);
  record.constructors.set(constructor, definition);
  CTOR_DEFS.set(constructor, definition);
  if (extendsName !== null && typeof zipHost.__zipCustomElementDefineNote === 'function') {
    zipHost.__zipCustomElementDefineNote(key, extendsName);
  }

  // Upgrade the elements that already exist in the document, or in a shadow
  // root whose registry this one is.
  var found: CustomNode[] = [];
  if (this === GLOBAL) {
    collectUpgrades(globalThis.document as unknown as CustomNode, definition, this, found);
  }
  record.roots.forEach(function (this: object, root: CustomNode) {
    collectUpgrades(root, definition, this, found);
  }, this);
  var upgraded = [];
  for (var index = 0; index < found.length; index++) {
    var element = found[index]!;
    if (upgrade(element, definition, this) === true) {
      upgraded.push(element);
    }
  }
  for (var second = 0; second < upgraded.length; second++) {
    var connected = upgraded[second]!;
    if (connected.isConnected === true) {
      callCallback(definition.callbacks.connected, connected);
    }
  }

  var waiting = record.waiting.get(key);
  if (waiting !== undefined) {
    record.waiting.delete(key);
    for (var waiter = 0; waiter < waiting.length; waiter++) {
      waiting[waiter]!(constructor);
    }
  }
};

CustomElementRegistry.prototype.get = function get(this: object, name: unknown) {
  var record = recordOf(this);
  var definition = record.definitions.get(String(name));
  return definition === undefined ? undefined : definition.ctor;
};

CustomElementRegistry.prototype.getName = function getName(this: object, constructor: unknown) {
  var record = recordOf(this);
  var definition = record.constructors.get(constructor);
  return definition === undefined ? null : definition.name;
};

CustomElementRegistry.prototype.whenDefined = function whenDefined(this: object, name: unknown) {
  var record = recordOf(this);
  var key = String(name);
  if (!isValidName(key)) {
    return Promise.reject(syntaxError("'" + key + "' is not a valid custom element name"));
  }
  var defined = record.definitions.get(key);
  if (defined !== undefined) {
    return Promise.resolve(defined.ctor);
  }
  return new Promise(function (resolve: (value: unknown) => void) {
    var waiting = record.waiting.get(key);
    if (waiting === undefined) {
      waiting = [];
      record.waiting.set(key, waiting);
    }
    waiting.push(resolve);
  });
};

setGlobalRegistry(new (CustomElementRegistry as unknown as new () => object)());
