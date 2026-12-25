import { host as zipHost } from 'zip:host';
import { decodeUtf8, encodeUtf8, unescapeMultipartName } from './bytes';
import type {
  AbortSignalLike,
  BodyOwner,
  BodyReader,
  BodyReaderResult,
  BodyRecord,
  ChunkReader,
  RequestState,
  ResponseState,
  StreamControllerLike,
  StreamLike,
} from './types';
import { abortReason, cloneSignal } from './fetch-helpers';
import { dispositionParam, mimeTypeFromState, mimeTypeOf } from './guards';
import { defineMethod } from './headers';
import { REQUESTS, RESPONSES } from './state';
// ------------------------------------------------------------------ Body --

// One chunk as bytes: a buffer, a view of one, or a string.
export function chunkBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return encodeUtf8(String(value));
}

// The stream of a body that holds its bytes already: the bytes go out in
// chunks of at most 16 KiB. A body that is a stream keeps that stream.
export function bodyStream(record: BodyRecord): StreamLike | null {
  if (record.stream !== null && record.stream !== undefined) {
    return record.stream;
  }
  if (record.buffer === null || record.buffer === undefined || record.nullBody === true) {
    return null;
  }
  var bytes = record.buffer;
  var offset = 0;
  record.stream = new globalThis.ReadableStream({
    pull: function (controller: StreamControllerLike) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      var end = Math.min(offset + 16 * 1024, bytes.length);
      controller.enqueue(bytes.slice(offset, end));
      offset = end;
    },
  }) as unknown as StreamLike;
  return record.stream;
}

// Marks a byte array so that Promise resolution does not look up a `then`
// the page may have placed on Object.prototype.
export function shieldBytes<T extends Uint8Array>(bytes: T): T {
  try {
    Object.defineProperty(bytes, 'then', {
      value: undefined,
      writable: true,
      configurable: true,
    });
  } catch (error) {}
  return bytes;
}

export function readStream(stream: StreamLike): Promise<Uint8Array> {
  if (typeof stream.getReader !== 'function') {
    return Promise.reject(new TypeError('The body is not a readable stream'));
  }
  var reader: BodyReader;
  try {
    reader = (stream as unknown as ChunkReader).getReader();
  } catch (error) {
    return Promise.reject(error);
  }
  var chunks: Uint8Array[] = [];
  var total = 0;
  function step(): Promise<Uint8Array> {
    return reader.read().then(function (
      result: BodyReaderResult,
    ): Uint8Array | Promise<Uint8Array> {
      if (result.done) {
        var out = new Uint8Array(total);
        var at = 0;
        for (var index = 0; index < chunks.length; index++) {
          out.set(chunks[index]!, at);
          at += chunks[index]!.length;
        }
        if (typeof reader.releaseLock === 'function') {
          reader.releaseLock();
        }
        return shieldBytes(out);
      }
      if (!(result.value instanceof Uint8Array)) {
        if (typeof reader.releaseLock === 'function') {
          reader.releaseLock();
        }
        throw new TypeError('The body stream chunk is not a Uint8Array');
      }
      chunks.push(result.value);
      total += result.value.length;
      return step();
    });
  }
  return step();
}

export function bodyRecord(owner: { __zipBody?: BodyRecord }): BodyRecord {
  return owner.__zipBody === undefined ? ({} as BodyRecord) : owner.__zipBody;
}

export function checkUnused(record: BodyRecord) {
  if (record.bodyUsed === true) {
    throw new TypeError('Body has already been used');
  }
}

// Reports whether a body stream is locked or disturbed.
export function streamUnusable(stream: StreamLike | null | undefined): boolean {
  if (stream === null || stream === undefined) return false;
  if (stream.locked === true) return true;
  return (
    typeof zipHost.__zipReadableDisturbed === 'function' &&
    zipHost.__zipReadableDisturbed(stream) === true
  );
}

// The rejection of a body read whose response signal already aborted. The
// promise is rejected at the call, so a handler attached right after it runs
// before a microtask queued after the call, as the standard requires. A body
// method that chains `then` on this promise would delay that first reaction.
function abortRejection(record: BodyRecord, ignoreSignal?: boolean): Promise<never> | null {
  if (
    ignoreSignal !== true &&
    record.signal !== null &&
    record.signal !== undefined &&
    record.signal.aborted === true
  ) {
    return Promise.reject(abortReason(record.signal));
  }
  return null;
}

// The bytes of one body, read once. A body that is a stream is drained.
// A response or request with no body at all keeps `bodyUsed` false. A
// request body ignores the abort signal of the request: an aborted request
// can still be read, while a response aborted mid-fetch rejects.
export function bodyBytes(record: BodyRecord, ignoreSignal?: boolean): Promise<Uint8Array> {
  var rejected = abortRejection(record, ignoreSignal);
  if (rejected !== null) {
    return rejected;
  }
  if (record.bodyUsed === true) {
    return Promise.reject(new TypeError('Body has already been used'));
  }
  var hasBody =
    record.nullBody !== true &&
    ((record.stream !== null && record.stream !== undefined) ||
      (record.buffer !== null && record.buffer !== undefined));
  if (record.stream !== null && record.stream !== undefined && streamUnusable(record.stream)) {
    return Promise.reject(new TypeError('The body stream is disturbed or locked'));
  }
  if (hasBody) {
    record.bodyUsed = true;
  }
  if (record.stream !== null && record.stream !== undefined) {
    try {
      return readStream(record.stream);
    } catch (error) {
      return Promise.reject(error);
    }
  }
  if (record.buffer === null || record.buffer === undefined || record.nullBody === true) {
    return Promise.resolve(shieldBytes(new Uint8Array(0)));
  }
  // `slice` keeps the realm that made the bytes, so a method called from
  // another realm still returns an array of the receiver's realm.
  return Promise.resolve(shieldBytes(record.buffer.slice(0)));
}

// The boundary parameter of a multipart Content-Type. A quoted value takes
// backslash escapes, and an empty value does not count, so a later
// `boundary` parameter can supply the name.
export function boundaryOf(type: string): string | null {
  var index = type.indexOf(';');
  while (index !== -1) {
    index += 1;
    while (index < type.length && /[\t\n\r ]/.test(type[index]!)) index += 1;
    var nameStart = index;
    while (index < type.length && type[index] !== '=' && type[index] !== ';') index += 1;
    var name = type.slice(nameStart, index).trim().toLowerCase();
    if (type[index] !== '=') {
      index = type.indexOf(';', index);
      continue;
    }
    index += 1;
    while (index < type.length && /[\t\n\r ]/.test(type[index]!)) index += 1;
    var value = '';
    if (type[index] === '"') {
      index += 1;
      while (index < type.length) {
        var character = type[index];
        index += 1;
        if (character === '\\' && index < type.length) {
          value += type[index];
          index += 1;
        } else if (character === '"') {
          break;
        } else {
          value += character;
        }
      }
    } else {
      var valueStart = index;
      while (index < type.length && type[index] !== ';') index += 1;
      value = type.slice(valueStart, index).trim();
    }
    if (name === 'boundary' && value !== '') {
      return value;
    }
    index = type.indexOf(';', index);
  }
  return null;
}

// Reads one multipart form back into a `FormData`. The boundary comes from
// the Content-Type header, and a body of another type is a TypeError. Lines
// of a boundary take required CRLF, optional transport padding, and only a
// close delimiter may be followed by an epilogue.
export function parseMultipart(bytes: Uint8Array, contentType: unknown): FormData {
  var type = String(contentType || '');
  if (mimeTypeOf(type) !== 'multipart/form-data') {
    throw new TypeError('The body is not multipart/form-data');
  }
  var boundary = boundaryOf(type);
  if (boundary === null) {
    throw new TypeError('The multipart body has no boundary');
  }
  var delimiter = encodeUtf8('--' + boundary);
  function startsAt(at: number, needle: Uint8Array): boolean {
    if (at + needle.length > bytes.length) return false;
    for (var index = 0; index < needle.length; index++) {
      if (bytes[at + index] !== needle[index]) return false;
    }
    return true;
  }
  function nextBoundary(from: number): { index: number; close: boolean; after: number } | null {
    for (var at = from; at + delimiter.length <= bytes.length; at++) {
      if (!startsAt(at, delimiter)) continue;
      if (at !== 0 && !(at >= 2 && bytes[at - 2] === 0x0d && bytes[at - 1] === 0x0a)) {
        continue;
      }
      var suffix = at + delimiter.length;
      while (bytes[suffix] === 0x20 || bytes[suffix] === 0x09) suffix++;
      if (bytes[suffix] === 0x2d && bytes[suffix + 1] === 0x2d) {
        return { index: at, close: true, after: suffix + 2 };
      }
      if (bytes[suffix] === 0x0d && bytes[suffix + 1] === 0x0a) {
        return { index: at, close: false, after: suffix + 2 };
      }
      throw new TypeError('Malformed multipart boundary');
    }
    return null;
  }
  function closeValid(after: number): boolean {
    while (bytes[after] === 0x20 || bytes[after] === 0x09) after++;
    if (after === bytes.length) return true;
    return bytes[after] === 0x0d && bytes[after + 1] === 0x0a;
  }
  var form = new FormData();
  if (bytes.length === 0) {
    return form;
  }
  var first = nextBoundary(0);
  if (first === null) {
    throw new TypeError('The multipart body has no boundary');
  }
  if (first.close) {
    if (!closeValid(first.after)) {
      throw new TypeError('Malformed closing multipart boundary');
    }
    return form;
  }
  var pos = first.after;
  while (true) {
    var split = findHeaderEnd(bytes.subarray(pos));
    if (split.index <= 0) {
      throw new TypeError('Malformed multipart part');
    }
    var headerBytes = bytes.subarray(pos, pos + split.index);
    var contentStart = pos + split.index + split.length;
    var next = nextBoundary(contentStart);
    if (next === null) {
      throw new TypeError('Missing multipart closing boundary');
    }
    var contentEnd = next.index;
    if (
      contentEnd >= contentStart + 2 &&
      bytes[contentEnd - 2] === 0x0d &&
      bytes[contentEnd - 1] === 0x0a
    ) {
      contentEnd -= 2;
    } else if (contentEnd >= contentStart + 1 && bytes[contentEnd - 1] === 0x0a) {
      contentEnd -= 1;
    }
    var content = bytes.subarray(contentStart, Math.max(contentStart, contentEnd));
    var headText = decodeUtf8(headerBytes, true);
    var disposition = '';
    var partType = '';
    var lines = headText.split(/\r?\n/);
    for (var l = 0; l < lines.length; l++) {
      var colon = lines[l]!.indexOf(':');
      if (colon === -1) continue;
      var headerName = lines[l]!.slice(0, colon).trim().toLowerCase();
      if (headerName === 'content-disposition') {
        disposition = lines[l]!.slice(colon + 1).trim();
      } else if (headerName === 'content-type') {
        partType = lines[l]!.slice(colon + 1).trim();
      }
    }
    var nameValue = dispositionParam(disposition, 'name');
    var fileValue = dispositionParam(disposition, 'filename');
    if (nameValue !== null) {
      var name = unescapeMultipartName(nameValue);
      if (fileValue !== null) {
        var filename = unescapeMultipartName(fileValue);
        var fileOptions = { type: partType === '' ? 'text/plain' : partType };
        form.append(name, new File([content.slice(0)], filename, fileOptions), filename);
      } else {
        form.append(name, decodeUtf8(content, true));
      }
    }
    if (next.close) {
      if (!closeValid(next.after)) {
        throw new TypeError('Malformed closing multipart boundary');
      }
      return form;
    }
    pos = next.after;
  }
}

// Parses the bytes of a form body into a FormData.
export function parseFormData(bytes: Uint8Array, contentType: unknown): FormData {
  var type = mimeTypeOf(String(contentType || ''));
  if (type === 'application/x-www-form-urlencoded') {
    var form = new FormData();
    var params = new URLSearchParams(decodeUtf8(bytes, true));
    params.forEach(function (value: string, name: string) {
      form.append(name, value);
    });
    return form;
  }
  return parseMultipart(bytes, contentType);
}

// The end of the field lines of one multipart part: CRLF CRLF or LF LF.
export function findHeaderEnd(part: Uint8Array): { index: number; length: number } {
  for (var at = 0; at < part.length; at++) {
    if (
      part[at] === 0x0d &&
      part[at + 1] === 0x0a &&
      part[at + 2] === 0x0d &&
      part[at + 3] === 0x0a
    ) {
      return { index: at, length: 4 };
    }
    if (part[at] === 0x0a && part[at + 1] === 0x0a) {
      return { index: at, length: 2 };
    }
  }
  return { index: -1, length: 0 };
}

export function installBody(prototype: object) {
  defineMethod(prototype, 'text', function text(this: BodyOwner) {
    var record = bodyRecord(this);
    var rejected = abortRejection(record, this instanceof Request);
    if (rejected !== null) return rejected;
    return bodyBytes(record, this instanceof Request).then(
      decodeUtf8 as (bytes: Uint8Array) => string,
    );
  });
  defineMethod(prototype, 'textStream', function textStream(this: BodyOwner) {
    var record = bodyRecord(this);
    if (record.bodyUsed === true) {
      throw new TypeError('Body has already been used');
    }
    var hasBody =
      record.nullBody !== true &&
      ((record.stream !== null && record.stream !== undefined) ||
        (record.buffer !== null && record.buffer !== undefined));
    if (record.stream !== null && record.stream !== undefined && streamUnusable(record.stream)) {
      throw new TypeError('The body stream is disturbed or locked');
    }
    if (!hasBody) {
      return new globalThis.ReadableStream({
        start: function (controller: StreamControllerLike) {
          controller.close();
        },
      });
    }
    record.bodyUsed = true;
    var source = record.stream;
    if (source === null || source === undefined) {
      source = new globalThis.ReadableStream({
        start: function (controller: StreamControllerLike) {
          controller.enqueue((record.buffer as Uint8Array).slice(0));
          controller.close();
        },
      }) as unknown as StreamLike;
    }
    return source.pipeThrough!(new globalThis.TextDecoderStream());
  });
  defineMethod(prototype, 'bytes', function bytes(this: BodyOwner) {
    return bodyBytes(bodyRecord(this), this instanceof Request);
  });
  defineMethod(prototype, 'json', function json(this: BodyOwner) {
    var rejected = abortRejection(bodyRecord(this), this instanceof Request);
    if (rejected !== null) return rejected;
    return this.text().then(function (body: string) {
      return JSON.parse(body);
    });
  });
  defineMethod(prototype, 'arrayBuffer', function arrayBuffer(this: BodyOwner) {
    var record = bodyRecord(this);
    var rejected = abortRejection(record, this instanceof Request);
    if (rejected !== null) return rejected;
    return bodyBytes(record, this instanceof Request).then(function (value: Uint8Array) {
      return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
    });
  });
  defineMethod(prototype, 'blob', function blob(this: BodyOwner) {
    var record = bodyRecord(this);
    var rejected = abortRejection(record, this instanceof Request);
    if (rejected !== null) return rejected;
    var type = record.state === undefined ? '' : mimeTypeFromState(record.state);
    // A body that brought its own content type keeps the type the page sees in
    // its lowercase form, as the Blob constructor lowercases a type.
    if (record.impliedType === true) {
      type = type.toLowerCase();
    }
    // A multipart body keeps the space after the semicolon of its header.
    if (type.indexOf('multipart/form-data;') === 0) {
      type = 'multipart/form-data; ' + type.slice('multipart/form-data;'.length);
    }
    return bodyBytes(record, this instanceof Request).then(function (value: Uint8Array) {
      // The Blob constructor lowercases the type it is given. A body keeps the
      // type as the MIME type serialization wrote it, so a parameter value
      // such as `charset=GBK` keeps its case.
      var blob = new Blob([value as unknown as BlobPart], { type: '' });
      (blob as unknown as { __type?: string }).__type = type;
      return blob;
    });
  });
  defineMethod(prototype, 'formData', function formData(this: BodyOwner) {
    var record = bodyRecord(this);
    var rejected = abortRejection(record, this instanceof Request);
    if (rejected !== null) return rejected;
    var type =
      this.headers && typeof this.headers.get === 'function'
        ? this.headers.get('content-type') || ''
        : '';
    return bodyBytes(record, this instanceof Request).then(function (value: Uint8Array) {
      if (
        value.length === 0 &&
        record.nullBody === true &&
        mimeTypeOf(type) === 'multipart/form-data'
      ) {
        throw new TypeError('The multipart body is missing');
      }
      return parseFormData(value, type);
    });
  });
  defineMethod(prototype, 'clone', function clone(this: BodyOwner) {
    var host = zipHost as unknown as { __zipRealmGlobalOf?: (object: unknown) => unknown };
    if (typeof host.__zipRealmGlobalOf === 'function') {
      var realm = host.__zipRealmGlobalOf(this) as Record<string, unknown> | null;
      if (realm !== null && realm !== undefined && (realm as unknown) !== globalThis) {
        var RequestCtor = realm['Request'];
        var ResponseCtor = realm['Response'];
        var Type =
          typeof RequestCtor === 'function' && this instanceof (RequestCtor as new () => object)
            ? (RequestCtor as { prototype?: { clone?: unknown } })
            : (ResponseCtor as { prototype?: { clone?: unknown } } | undefined);
        var theirs = Type?.prototype?.clone;
        if (typeof theirs === 'function' && theirs !== clone) {
          return (theirs as (this: BodyOwner, ...args: unknown[]) => unknown).apply(
            this,
            arguments as unknown as unknown[],
          );
        }
      }
    }
    var record = recordOfBodyOwner(this);
    var copy = cloneBodyRecord(record);
    var owner = Object.create(Object.getPrototypeOf(this));
    if (this instanceof Request) {
      copy.signal = cloneSignal(record.signal) as AbortSignalLike | undefined;
      REQUESTS.set(owner, copy as RequestState);
    } else {
      RESPONSES.set(owner, copy as ResponseState);
    }
    attachBody(owner, copy);
    return owner;
  });
  Object.defineProperty(prototype, 'bodyUsed', {
    get: function (this: BodyOwner) {
      if (this.__zipBody === undefined) return false;
      if (this.__zipBody.bodyUsed === true) return true;
      var stream = this.__zipBody.stream;
      return (
        stream !== null &&
        stream !== undefined &&
        typeof zipHost.__zipReadableDisturbed === 'function' &&
        zipHost.__zipReadableDisturbed(stream) === true
      );
    },
    configurable: true,
  });
}

export function recordOfBodyOwner(owner: BodyOwner): BodyRecord {
  if (typeof Request === 'function' && owner instanceof Request) {
    return REQUESTS.get(owner) as RequestState;
  }
  return responseRecord(owner);
}

// A copy of one body record: the bytes are copied, and a body that is a
// stream is teed so the two copies read their own branch.
export function cloneBodyRecord(record: BodyRecord): BodyRecord {
  if (record.bodyUsed === true) {
    throw new TypeError('Body has already been used');
  }
  var copy = {} as BodyRecord;
  var keys = Object.keys(record);
  for (var index = 0; index < keys.length; index++) {
    copy[keys[index]!] = record[keys[index]!];
  }
  copy.buffer =
    record.buffer === null || record.buffer === undefined ? null : new Uint8Array(record.buffer);
  copy.stream = null;
  copy.bodyUsed = false;
  copy.headers = undefined;
  var stream = record.stream;
  if (
    (record.buffer === null || record.buffer === undefined) &&
    stream !== null &&
    stream !== undefined
  ) {
    if (streamUnusable(stream)) {
      throw new TypeError('The body stream is disturbed or locked');
    }
    if (typeof stream.tee !== 'function') {
      throw new TypeError('Cannot clone a stream body');
    }
    var branches = stream.tee();
    record.stream = branches[0]!;
    copy.stream = branches[1]!;
    copy.buffer = null;
  }
  if (record.state !== undefined) {
    var list: [string, string][] = [];
    for (var position = 0; position < record.state.list.length; position++) {
      list.push([record.state.list[position]![0], record.state.list[position]![1]]);
    }
    copy.state = { list: list, guard: record.state.guard };
    if (record.state.names !== undefined) {
      copy.state.names = Object.create(record.state.names) as Record<string, string>;
    }
  }
  return copy;
}

export function responseRecord(response: object): ResponseState {
  var record = RESPONSES.get(response);
  if (record === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return record;
}

export function attachBody(target: object, record: BodyRecord) {
  Object.defineProperty(target, '__zipBody', {
    value: record,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}
