import { host as zipHost } from 'zip:host';
import type { CustomNode } from './types';
import { CONSTRUCTING, CTOR_DEFS, STATES } from './state';

// `super()` inside an upgrade returns the element that is being upgraded,
// and a direct `new HTMLElement()` is an illegal constructor.

export var NativeHTMLElement = globalThis.HTMLElement;
export function HTMLElement() {
  if (new.target === undefined || new.target === HTMLElement) {
    throw new TypeError('Illegal constructor');
  }
  if (CONSTRUCTING !== null && CONSTRUCTING.ctor === new.target && CONSTRUCTING.used === false) {
    CONSTRUCTING.used = true;
    Object.setPrototypeOf(CONSTRUCTING.element, CONSTRUCTING.def.ctor.prototype);
    return CONSTRUCTING.element;
  }
  var definition = CTOR_DEFS.get(new.target);
  if (definition === undefined) {
    throw new TypeError('Illegal constructor');
  }
  var localName = definition.extends !== null ? definition.extends : definition.name;
  var element =
    typeof zipHost.__zipCustomCreate === 'function'
      ? (zipHost.__zipCustomCreate(localName) as unknown as CustomNode)
      : undefined;
  if (element === undefined || element === null) {
    throw new TypeError('Illegal constructor');
  }
  if (definition.extends !== null) {
    element.setAttribute('is', definition.name);
  }
  STATES.set(element, {
    state: 'custom',
    def: definition,
    registry: definition.registry,
    connected: false,
  });
  Object.setPrototypeOf(element, definition.ctor.prototype);
  return element;
}
Object.defineProperty(HTMLElement, 'name', { value: 'HTMLElement', configurable: true });
Object.defineProperty(HTMLElement, 'length', { value: 0, configurable: true });
HTMLElement.prototype = NativeHTMLElement.prototype;
export var hasInstance = Object.getOwnPropertyDescriptor(NativeHTMLElement, Symbol.hasInstance);
if (hasInstance !== undefined) {
  // A parsed element keeps `Element.prototype`, so the interface check of
  // `HTMLElement` must still read the node kind when `this` is the wrapper
  // below. A subclass keeps the prototype-chain check.
  Object.defineProperty(HTMLElement, Symbol.hasInstance, {
    value: function (this: unknown, value: unknown) {
      if (this === HTMLElement || this === NativeHTMLElement) {
        return hasInstance!.value.call(NativeHTMLElement, value);
      }
      return Function.prototype[Symbol.hasInstance].call(this, value);
    },
    configurable: true,
  });
}
Object.defineProperty(HTMLElement.prototype, 'constructor', {
  value: HTMLElement,
  writable: true,
  configurable: true,
});
(globalThis as unknown as { HTMLElement: unknown }).HTMLElement = HTMLElement;
// The HTML element interface objects inherit HTMLElement. Point them at the
// wrapper so `Object.getPrototypeOf(HTMLDivElement) === HTMLElement`.
var globalRecord = globalThis as unknown as Record<string, unknown>;
Object.getOwnPropertyNames(globalThis).forEach(function (name) {
  var value = globalRecord[name];
  if (
    typeof value === 'function' &&
    value !== HTMLElement &&
    Object.getPrototypeOf(value) === NativeHTMLElement
  ) {
    Object.setPrototypeOf(value, HTMLElement);
  }
});

// A custom element is not an HTMLUnknownElement.
export var Unknown = globalThis.HTMLUnknownElement;
if (Unknown !== undefined && Unknown !== null) {
  var unknownInstance = Object.getOwnPropertyDescriptor(Unknown, Symbol.hasInstance);
  if (unknownInstance !== undefined && typeof unknownInstance.value === 'function') {
    var previousInstance = unknownInstance.value;
    Object.defineProperty(Unknown, Symbol.hasInstance, {
      value: function (this: unknown, value: CustomNode) {
        var state = STATES.get(value);
        if (state !== undefined && state.state === 'custom') {
          return false;
        }
        return previousInstance.call(this, value);
      },
      configurable: true,
    });
  }
}

// Backs `super()` in a class that extends a built-in HTML interface. The
// interface constructor calls this with the derived constructor and its tag.
