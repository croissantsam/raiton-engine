import { EventTarget } from './dispatch';
import { Event } from './event';
import type { FileReaderInstance, FileReaderConstructor } from './types';

export function FileReader(this: FileReaderInstance) {
  if (!(this instanceof (FileReader as unknown as FileReaderConstructor))) {
    throw new TypeError("Failed to construct 'FileReader': constructor requires 'new'.");
  }
  this.readyState = 0;
  this.result = null;
  this.error = null;
  this.onload = null;
  this.onerror = null;
  this.onloadend = null;
}
FileReader.prototype = Object.create(EventTarget.prototype) as FileReaderInstance;
Object.defineProperty(FileReader.prototype, 'constructor', {
  value: FileReader,
  writable: true,
  configurable: true,
});
FileReader.EMPTY = 0;
FileReader.LOADING = 1;
FileReader.DONE = 2;
FileReader.prototype.EMPTY = 0;
FileReader.prototype.LOADING = 1;
FileReader.prototype.DONE = 2;
export function fileReaderBytes(value: unknown): Uint8Array {
  if (
    value &&
    typeof globalThis.Blob === 'function' &&
    typeof (globalThis.Blob as unknown as { __bytes?: unknown }).__bytes === 'function'
  ) {
    try {
      return (globalThis.Blob as unknown as { __bytes: (value: unknown) => Uint8Array }).__bytes(
        value,
      );
    } catch (error) {}
  }
  if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return new Uint8Array(0);
}
export function fileReaderFinish(reader: FileReaderInstance, result: unknown) {
  void Promise.resolve().then(() => {
    reader.result = result;
    reader.readyState = FileReader.DONE;
    var loadEvent = new Event('load');
    if (typeof reader.onload === 'function') {
      reader.onload(loadEvent);
    }
    var target = reader as unknown as { dispatchEvent?: (event: unknown) => void };
    if (typeof target.dispatchEvent === 'function') {
      target.dispatchEvent(loadEvent);
    }
    var endEvent = new Event('loadend');
    if (typeof reader.onloadend === 'function') {
      reader.onloadend(endEvent);
    }
    if (typeof target.dispatchEvent === 'function') {
      target.dispatchEvent(endEvent);
    }
  });
}
FileReader.prototype.readAsText = function readAsText(
  this: FileReaderInstance,
  blob: unknown,
  label: unknown,
) {
  var bytes = fileReaderBytes(blob);
  var text;
  if (typeof globalThis.TextDecoder === 'function') {
    text = new globalThis.TextDecoder('utf-8').decode(bytes);
  } else {
    text = '';
    for (var index = 0; index < bytes.length; index++) {
      text += String.fromCharCode(bytes[index]!);
    }
  }
  fileReaderFinish(this, text);
};
FileReader.prototype.readAsArrayBuffer = function readAsArrayBuffer(
  this: FileReaderInstance,
  blob: unknown,
) {
  var bytes = fileReaderBytes(blob);
  fileReaderFinish(this, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
};
FileReader.prototype.readAsBinaryString = function readAsBinaryString(
  this: FileReaderInstance,
  blob: unknown,
) {
  var bytes = fileReaderBytes(blob);
  var text = '';
  for (var index = 0; index < bytes.length; index++) {
    text += String.fromCharCode(bytes[index]!);
  }
  fileReaderFinish(this, text);
};
FileReader.prototype.readAsDataURL = function readAsDataURL(
  this: FileReaderInstance,
  blob: unknown,
) {
  var bytes = fileReaderBytes(blob);
  var binary = '';
  for (var index = 0; index < bytes.length; index++) {
    binary += String.fromCharCode(bytes[index]!);
  }
  var type =
    blob && typeof (blob as { type?: unknown }).type === 'string'
      ? (blob as { type: string }).type
      : '';
  fileReaderFinish(this, 'data:' + type + ';base64,' + globalThis.btoa(binary));
};
FileReader.prototype.abort = function abort(this: FileReaderInstance) {
  this.readyState = FileReader.DONE;
  this.result = null;
};
(globalThis as unknown as { FileReader: unknown }).FileReader = FileReader;
