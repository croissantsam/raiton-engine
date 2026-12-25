// WebIDL sequence<T> conversion: read @@iterator once, then call next()
// until it reports done. Each item goes through the converter in order.
// Items are defined as own properties, as CreateArrayFromList does, so an
// accessor on Array.prototype at an index does not intercept the write.
export function toSequence<T>(value: unknown, convert: (item: unknown) => T): T[] {
  if (value === null || value === undefined || typeof value !== 'object') {
    throw new TypeError('The value is not iterable.');
  }
  var carrier = value as { [key: symbol]: unknown };
  var method = carrier[Symbol.iterator];
  if (typeof method !== 'function') {
    throw new TypeError('The value is not iterable.');
  }
  var iterator = (method as (this: unknown) => unknown).call(value);
  if (iterator === null || typeof iterator !== 'object') {
    throw new TypeError('The iterator is not an object.');
  }
  var next = (iterator as { next?: unknown }).next;
  if (typeof next !== 'function') {
    throw new TypeError('The iterator has no next method.');
  }
  var result: T[] = [];
  while (true) {
    var step = (next as (this: unknown) => unknown).call(iterator);
    if (step === null || typeof step !== 'object') {
      throw new TypeError('The iterator result is not an object.');
    }
    var record = step as { done?: unknown; value?: unknown };
    if (record.done) return result;
    Object.defineProperty(result, result.length, {
      value: convert(record.value),
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
}
