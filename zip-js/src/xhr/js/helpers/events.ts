import { host as zipHost } from 'zip:host';
import type { XhrState, ZipXhrGlobals, ZipXhrRequest } from './types';
import { ACTIVE, stateOf } from './state';
import { fireUpload } from './upload';
import { XMLHttpRequest } from './xhr';
import { hasTrustedEvent, makeTrustedEvent } from '../../../shared/trusted-event';
import { windowState } from '../../../shared/window-state';

export function headerValue(state: XhrState, name: string): [string, string] | null {
  for (var index = 0; index < state.headers_sent.length; index++) {
    if (state.headers_sent[index]![0].toLowerCase() === name) {
      return state.headers_sent[index]!;
    }
  }
  return null;
}

export function responseHeader(state: XhrState, name: string): string | null {
  for (var index = 0; index < state.headers.length; index++) {
    if (state.headers[index]![0].toLowerCase() === name) {
      return state.headers[index]![1];
    }
  }
  return null;
}

// The body is one code point per byte over the host bridge, so an
// `arraybuffer` view keeps the bytes the server sent.
export function bytesOf(text: string): Uint8Array {
  var bytes = new Uint8Array(text.length);
  for (var index = 0; index < text.length; index++) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}

// The bytes back to the one-code-point-per-byte text of the bridge.
export function textOfBytes(bytes: Uint8Array): string {
  var text = '';
  for (var offset = 0; offset < bytes.length; offset += 8192) {
    text += String.fromCharCode.apply(
      null,
      bytes.subarray(offset, offset + 8192) as unknown as number[],
    );
  }
  return text;
}

// An object URL names a blob of this realm, so the request never reaches the
// host: the bytes come from the blob.
export function objectUrlOf(url: unknown): unknown {
  if (typeof url !== 'string' || url.slice(0, 5) !== 'blob:') {
    return undefined;
  }
  if (typeof zipHost.__zipObjectUrl !== 'function') {
    return undefined;
  }
  return zipHost.__zipObjectUrl(url);
}

// The one range of a `Range` header, or `null` when Fetch answers with a
// network error: another unit, several ranges or a start past the end.
export function rangeOf(value: unknown, size: number): { start: number; end: number } | null {
  var text = String(value).replace(/[ \t]/g, '');
  if (text.slice(0, 6).toLowerCase() !== 'bytes=') {
    return null;
  }
  var spec = text.slice(6);
  if (spec.indexOf(',') >= 0) {
    return null;
  }
  var dash = spec.indexOf('-');
  if (dash < 0) {
    return null;
  }
  var startText = spec.slice(0, dash);
  var endText = spec.slice(dash + 1);
  var digits = /^[0-9]+$/;
  if (startText === '' && endText === '') {
    return null;
  }
  if (startText === '') {
    if (!digits.test(endText)) {
      return null;
    }
    var suffix = Number(endText);
    if (suffix === 0 || size === 0) {
      return null;
    }
    return { start: Math.max(size - suffix, 0), end: size - 1 };
  }
  if (!digits.test(startText)) {
    return null;
  }
  var start = Number(startText);
  var end;
  if (endText === '') {
    end = size - 1;
  } else {
    if (!digits.test(endText)) {
      return null;
    }
    end = Number(endText);
  }
  if (start >= size || end < start) {
    return null;
  }
  return { start: start, end: Math.min(end, size - 1) };
}

// The answer of an object URL: the whole blob, or the one range it holds.
export function blobAnswer(
  bytes: Uint8Array,
  type: unknown,
  range: unknown,
): { status: number; statusText: string; headers: string; text: string } | null {
  var size = bytes.length;
  var contentType = typeof type === 'string' ? type : '';
  var flat = 'Content-Type\u0000' + contentType + '\n';
  if (range === null) {
    flat += 'Content-Length\u0000' + size + '\n';
    return { status: 200, statusText: 'OK', headers: flat, text: textOfBytes(bytes) };
  }
  var part = rangeOf(range, size);
  if (part === null) {
    return null;
  }
  var slice = bytes.subarray(part.start, part.end + 1);
  flat += 'Content-Length\u0000' + slice.length + '\n';
  flat += 'Content-Range\u0000bytes ' + part.start + '-' + part.end + '/' + size + '\n';
  return {
    status: 206,
    statusText: 'Partial Content',
    headers: flat,
    text: textOfBytes(slice),
  };
}

export function parseFlatHeaders(flat: unknown): [string, string][] {
  var list: [string, string][] = [];
  if (typeof flat !== 'string' || flat === '') {
    return list;
  }
  var rows = flat.split('\n');
  for (var index = 0; index < rows.length; index++) {
    var split = rows[index]!.indexOf('\u0000');
    if (split === -1) {
      continue;
    }
    list.push([rows[index]!.slice(0, split), rows[index]!.slice(split + 1)]);
  }
  return list;
}

// A state change is an `Event`; a transfer event is a `ProgressEvent` that
// carries the bytes the request moved. The page checks both with
// `instanceof`, so they come from the event classes of the realm.

export var PROGRESS: Record<string, boolean> = {
  loadstart: true,
  progress: true,
  load: true,
  error: true,
  abort: true,
  loadend: true,
  timeout: true,
};

export function makeEvent(type: string, target: unknown, loaded: number, total: number): Event {
  if (!hasTrustedEvent()) {
    return { type: type, target: target, currentTarget: target } as unknown as Event;
  }
  var kind = PROGRESS[type] === true ? 'progress' : 'event';
  return makeTrustedEvent(
    kind,
    type,
    {
      lengthComputable: total > 0,
      loaded: loaded,
      total: total,
    },
    target,
  ) as unknown as Event;
}

// The announced length of a response, or zero when it has no
// `Content-Length`: a ProgressEvent then reports `lengthComputable` false.
export function responseTotal(headers: [string, string][]): number {
  for (var index = 0; index < headers.length; index++) {
    if (headers[index]![0].toLowerCase() === 'content-length') {
      var value = Number(headers[index]![1]);
      return value > 0 && isFinite(value) ? value : 0;
    }
  }
  return 0;
}

export function reportListenerError(error: unknown): void {
  var reportException = windowState(globalThis)['reportException'];
  if (typeof reportException === 'function') {
    (reportException as (...args: unknown[]) => unknown)(error);
  }
}

export function fire(request: ZipXhrRequest, type: string, loaded?: number, total?: number): void {
  var state = stateOf(request);
  var bytes = loaded === undefined ? state.text.length : loaded;
  var event = makeEvent(type, request, bytes, total === undefined ? bytes : total);
  // `XMLHttpRequest` inherits `EventTarget`, so its listeners run through the
  // event system of the realm, as the standard says.
  try {
    request.dispatchEvent(event);
  } catch (error) {
    // A listener that throws has no effect on the rest of the dispatch.
  }
}

export function clearTimeoutTimer(state: XhrState): void {
  if (
    state.timeout_timer !== null &&
    state.timeout_timer !== undefined &&
    typeof globalThis.clearTimeout === 'function'
  ) {
    globalThis.clearTimeout(state.timeout_timer as number | undefined);
  }
  state.timeout_timer = null;
}

// Stops the network request of a page request and forgets its timer.
export function cancelNetwork(request: ZipXhrRequest): void {
  var state = stateOf(request);
  if (state.id >= 0) {
    if (typeof zipHost.__zipFetchCancel === 'function') {
      zipHost.__zipFetchCancel(state.id);
    }
    if (
      (zipHost as unknown as ZipXhrGlobals).__zipXhrPending !== undefined &&
      (zipHost as unknown as ZipXhrGlobals).__zipXhrPending !== null &&
      typeof (zipHost as unknown as ZipXhrGlobals).__zipXhrPending!.delete === 'function'
    ) {
      (zipHost as unknown as { __zipXhrPending: Map<number, unknown> }).__zipXhrPending.delete(
        state.id,
      );
    }
    if (
      (zipHost as unknown as ZipXhrGlobals).__zipXhrParts !== undefined &&
      (zipHost as unknown as ZipXhrGlobals).__zipXhrParts !== null &&
      typeof (zipHost as unknown as ZipXhrGlobals).__zipXhrParts!.delete === 'function'
    ) {
      (zipHost as unknown as { __zipXhrParts: Map<number, unknown> }).__zipXhrParts.delete(
        state.id,
      );
    }
    state.id = -1;
  }
  ACTIVE.delete(request);
  clearTimeoutTimer(state);
}

// A timeout belongs to the request on the wire, so a host that distinguishes
// network timers gets it through its own hook; another host uses the plain
// timer of the page.
export function scheduleTimer(callback: () => void, delay: number): unknown {
  var requestTimer = windowState(globalThis)['requestTimer'];
  if (typeof requestTimer === 'function') {
    return (requestTimer as (callback: () => void, delay: number) => unknown)(callback, delay);
  }
  return globalThis.setTimeout(callback, delay);
}

export function armTimeout(request: ZipXhrRequest, delay: number): void {
  var state = stateOf(request);
  clearTimeoutTimer(state);
  if (!(delay > 0) || typeof globalThis.setTimeout !== 'function') {
    return;
  }
  state.timeout_timer = scheduleTimer(function () {
    var current = stateOf(request);
    if (current !== state || current.sent !== true || current.readyState === 4) {
      return;
    }
    current.timeout_timer = null;
    handleTimeout(request);
  }, delay);
}

export function handleTimeout(request: ZipXhrRequest): void {
  var state = stateOf(request);
  if (state.sent !== true || state.readyState === 4) {
    return;
  }
  cancelNetwork(request);
  state.sent = false;
  state.failed = true;
  state.document = null;
  state.status = 0;
  state.statusText = '';
  state.text = '';
  state.headers = [];
  state.responseUrl = '';
  setReadyState(request, 4);
  if (state.upload_complete !== true) {
    state.upload_complete = true;
    if (state.upload_events === true) {
      fireUpload(request, 'timeout');
      fireUpload(request, 'loadend');
    }
  }
  fire(request, 'timeout');
  fire(request, 'loadend');
}

export function setReadyState(request: ZipXhrRequest, value: number): void {
  stateOf(request).readyState = value;
  fire(request, 'readystatechange');
}
