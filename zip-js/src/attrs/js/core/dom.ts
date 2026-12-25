import { host as zipHost } from 'zip:host';
import type { ElementLike } from './types';

export function accessor(
  target: object,
  name: PropertyKey,
  get: (this: ElementLike) => unknown,
  set?: (this: ElementLike, value: unknown) => void,
): void {
  var descriptor: PropertyDescriptor = { get: get, enumerable: true, configurable: true };
  if (set) {
    descriptor.set = set;
  }
  Object.defineProperty(target, name, descriptor);
}

export function method(
  target: object,
  name: PropertyKey,
  value: (this: ElementLike, ...args: unknown[]) => unknown,
): void {
  var wrapped = function (this: ElementLike, ...args: unknown[]): unknown {
    var host = zipHost as unknown as { __zipRealmGlobalOf?: (object: unknown) => unknown };
    if (typeof host.__zipRealmGlobalOf === 'function') {
      var realm = host.__zipRealmGlobalOf(this) as Record<
        string,
        { prototype?: Record<PropertyKey, unknown> }
      > | null;
      if (realm !== null && realm !== undefined && (realm as unknown) !== globalThis) {
        var className = (target as { constructor?: { name?: string } }).constructor?.name;
        var theirPrototype = className !== undefined ? realm[className]?.prototype : undefined;
        var theirs = theirPrototype !== undefined ? theirPrototype[name] : undefined;
        if (typeof theirs === 'function' && theirs !== wrapped) {
          return (theirs as (this: ElementLike, ...args: unknown[]) => unknown).apply(this, args);
        }
      }
    }
    return value.apply(this, args);
  };
  try {
    Object.defineProperty(wrapped, 'name', { value: value.name, configurable: true });
  } catch (error) {}
  Object.defineProperty(target, name, {
    value: wrapped,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
