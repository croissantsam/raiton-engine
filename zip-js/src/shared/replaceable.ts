// WebIDL `[Replaceable]` and the global attributes of the HTML window that act
// like it: the getter reads the live value and a write replaces the accessor
// with an own data property. `Object.defineProperty` throws `TypeError` when
// the property cannot become that data property, as the standard requires.
export function defineReplaceable(
  target: object,
  name: string,
  getter: (this: unknown) => unknown,
): void {
  Object.defineProperty(target, name, {
    get: getter,
    set: function (value: unknown): void {
      Object.defineProperty(target, name, {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  });
}
