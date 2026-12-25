// Property-definition helpers of the SVG list prototypes.

export function namedFunction(
  name: string,
  length: number,
  body: (this: unknown, ...args: unknown[]) => unknown,
): (...args: unknown[]) => unknown {
  var wrapper = function (this: unknown): unknown {
    return body.apply(this, arguments as unknown as unknown[]);
  };
  Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
  Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
  return wrapper;
}
export function define(target: object, name: string, value: unknown): void {
  if (typeof value === 'function') {
    if (value.name !== name) {
      try {
        Object.defineProperty(value, 'name', { value: name, configurable: true });
      } catch (error) {}
    }
    Object.defineProperty(target, name, {
      value: value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    return;
  }
  Object.defineProperty(target, name, {
    value: value,
    writable: false,
    enumerable: true,
    configurable: false,
  });
}
export function accessor(
  target: object,
  name: string,
  read: (this: unknown, ...args: unknown[]) => unknown,
): void {
  Object.defineProperty(target, name, {
    configurable: true,
    enumerable: true,
    get: namedFunction('get ' + name, 0, read) as unknown as () => unknown,
  });
}
