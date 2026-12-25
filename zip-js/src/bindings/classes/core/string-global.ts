export function installStringGlobal(): void {
  // Keeps the intrinsic string conversion for script completion values, even
  // after a page overwrites its `String` global.
  Object.defineProperty(globalThis, '__zipString', {
    value: String,
    writable: false,
    enumerable: false,
    configurable: false,
  });
}
