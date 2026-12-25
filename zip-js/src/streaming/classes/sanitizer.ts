import type { SanitizerLike } from './types';

export function Sanitizer(this: SanitizerLike, config: unknown) {
  if (new.target === undefined) {
    throw new TypeError("Class constructor Sanitizer cannot be invoked without 'new'");
  }
  var source: unknown = config === undefined ? {} : config;
  if (source === null || typeof source !== 'object') {
    throw new TypeError('Sanitizer configuration must be an object');
  }
  var copy: Record<string, unknown> = {};
  for (var key in source) {
    if (Object.prototype.hasOwnProperty.call(source, key)) {
      var value = (source as Record<string, unknown>)[key];
      if (Array.isArray(value)) {
        copy[key] = value.slice();
      } else {
        copy[key] = value;
      }
    }
  }
  this.__zipSanitizerConfig = copy;
}
Object.defineProperty(Sanitizer.prototype, Symbol.toStringTag, {
  value: 'Sanitizer',
  configurable: true,
});
export function listValues(config: Record<string, unknown>, key: string): unknown[] {
  var list = config[key];
  if (!Array.isArray(list)) {
    list = [];
    config[key] = list;
  }
  return list as unknown[];
}
Sanitizer.prototype.removeElement = function removeElement(this: SanitizerLike, name: unknown) {
  var config = this.__zipSanitizerConfig;
  var text = String(name);
  listValues(config!, 'removeElements').push(text);
  return this;
};
Sanitizer.prototype.replaceElementWithChildren = function replaceElementWithChildren(
  this: SanitizerLike,
  name: unknown,
) {
  var config = this.__zipSanitizerConfig;
  listValues(config!, 'replaceWithChildrenElements').push(String(name));
  return this;
};
Sanitizer.prototype.removeAttribute = function removeAttribute(this: SanitizerLike, name: unknown) {
  var config = this.__zipSanitizerConfig;
  listValues(config!, 'removeAttributes').push(String(name));
  return this;
};
(globalThis as unknown as { Sanitizer: unknown }).Sanitizer = Sanitizer;
