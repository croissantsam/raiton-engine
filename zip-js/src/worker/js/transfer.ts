import { host as zipHost } from 'zip:host';

// A FileList is a Proxy over the files of an input, so V8 refuses to clone it
// before the host serializer is asked. A message that fails to clone because
// of a FileList is prepared again: each FileList becomes a plain marker object
// that the host serializer writes as a host object (kind 4).
function fileListItems(value: object): unknown[] | null {
  var lookup = (zipHost as unknown as Record<string, unknown>)['__zipFileListItems'];
  if (typeof lookup !== 'function') return null;
  var items = (lookup as (value: object) => unknown)(value);
  return Array.isArray(items) ? (items as unknown[]) : null;
}

var CLAIMED_PORTS = new WeakSet<object>();

/// Reports whether a value is a transferable platform object: a MessagePort,
/// an ImageBitmap or an OffscreenCanvas of any realm of this isolate.
export function isTransferablePlatformObject(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (isMessagePort(value)) return true;
  var tag = Object.prototype.toString.call(value);
  return tag === '[object ImageBitmap]' || tag === '[object OffscreenCanvas]';
}

/// Rejects a MessagePort that was already transferred.
export function checkTransferPort(value: unknown): void {
  if (isMessagePort(value) && CLAIMED_PORTS.has(value as object)) {
    throw new globalThis.DOMException('The object cannot be transferred.', 'DataCloneError');
  }
}

/// Marks the MessagePorts of a successful postMessage as transferred.
export function commitTransferPorts(ports: unknown[]): void {
  for (var index = 0; index < ports.length; index += 1) {
    if (isMessagePort(ports[index])) CLAIMED_PORTS.add(ports[index] as object);
  }
}

/// Reports whether a value is a MessagePort of any realm of this isolate.
export function isMessagePort(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  var peers = (zipHost as unknown as Record<string, unknown>)['__zipMessagePortPeers'] as
    | WeakMap<object, unknown>
    | undefined;
  if (peers !== undefined && peers !== null && peers.has(value as object)) return true;
  if (Object.prototype.toString.call(value) !== '[object MessagePort]') return false;
  return typeof (value as { postMessage?: unknown }).postMessage === 'function';
}

function visit(value: unknown, seen: Map<object, unknown>, ports: unknown[]): unknown {
  if (value === null || typeof value !== 'object') return value;
  var existing = seen.get(value as object);
  if (existing !== undefined) return existing;
  var at = ports.indexOf(value);
  if (at >= 0) {
    var portMarker: Record<string, unknown> = { __zipPortIndex: at };
    seen.set(value as object, portMarker);
    return portMarker;
  }
  var items = fileListItems(value as object);
  if (items !== null) {
    var tagged: Record<string, unknown> = {};
    seen.set(value as object, tagged);
    tagged['__zipFileList'] = items.map(function (item) {
      return visit(item, seen, ports);
    });
    return tagged;
  }
  if (Array.isArray(value)) {
    var copy: unknown[] = [];
    seen.set(value, copy);
    for (var index = 0; index < value.length; index += 1) {
      if (index in value) copy[index] = visit(value[index], seen, ports);
    }
    return copy;
  }
  var proto = Object.getPrototypeOf(value);
  // A plain object of any realm has a prototype whose own prototype is null.
  if (proto !== null && Object.getPrototypeOf(proto) !== null) return value;
  var plain: Record<string, unknown> = {};
  seen.set(value as object, plain);
  var keys = Object.keys(value as object);
  for (var index = 0; index < keys.length; index += 1) {
    var key = keys[index]!;
    plain[key] = visit((value as Record<string, unknown>)[key], seen, ports);
  }
  return plain;
}

/// Returns a copy of one message value with its FileList objects and its
/// transferred ports replaced by markers.
export function prepareCloneMessage(value: unknown, ports?: unknown[]): unknown {
  return visit(value, new Map<object, unknown>(), ports === undefined ? [] : ports);
}

function makeFileList(items: unknown[]): unknown {
  var make = (zipHost as unknown as Record<string, unknown>)['__zipMakeFileList'];
  if (typeof make === 'function') {
    return (make as (items: unknown[]) => unknown)(items);
  }
  // A realm without the FileList class keeps the marker, so it survives the
  // trip back to a realm that has one.
  var marker: Record<string, unknown> = {};
  marker['__zipFileList'] = items;
  return marker;
}

function restore(value: unknown, seen: Map<object, unknown>, ports: unknown[]): unknown {
  if (value === null || typeof value !== 'object') return value;
  var existing = seen.get(value as object);
  if (existing !== undefined) return existing;
  var record = value as Record<string, unknown>;
  if (
    Object.prototype.hasOwnProperty.call(value, '__zipPortIndex') &&
    typeof record['__zipPortIndex'] === 'number'
  ) {
    var index = record['__zipPortIndex'] as number;
    if (index >= 0 && index < ports.length) return ports[index];
  }
  if (
    Object.prototype.hasOwnProperty.call(value, '__zipFileList') &&
    Array.isArray(record['__zipFileList'])
  ) {
    var rebuilt = makeFileList(record['__zipFileList'] as unknown[]);
    seen.set(value as object, rebuilt);
    return rebuilt;
  }
  if (Array.isArray(value)) {
    seen.set(value, value);
    for (var index = 0; index < value.length; index += 1) {
      if (index in value) value[index] = restore(value[index], seen, ports);
    }
    return value;
  }
  var proto = Object.getPrototypeOf(value);
  // A plain object of any realm has a prototype whose own prototype is null.
  if (proto !== null && Object.getPrototypeOf(proto) !== null) return value;
  seen.set(value as object, value);
  var keys = Object.keys(value as object);
  for (var index = 0; index < keys.length; index += 1) {
    var key = keys[index]!;
    record[key] = restore(record[key], seen, ports);
  }
  return value;
}

/// Rebuilds the FileList objects and the transferred ports of one received
/// message value.
export function restoreFileLists(value: unknown, ports?: unknown[]): unknown {
  return restore(value, new Map<object, unknown>(), ports === undefined ? [] : ports);
}

/// Reports whether a clone error names a FileList.
export function cloneNeedsFileList(error: unknown): boolean {
  var message =
    error && (error as { message?: unknown }).message !== undefined
      ? String((error as { message?: unknown }).message)
      : '';
  return message.indexOf('FileList') >= 0;
}
