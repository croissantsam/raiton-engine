// Response header, state and response body attributes of XMLHttpRequest.
import type { ZipXhrRequest } from './types';
import { domException, stateOf } from './state';
import { finalMimeType, serializeMimeType } from './mime';
import { decodedText, jsonText } from './decode';
import { bytesOf } from './events';

export function installResponseAttributes(ctor: { prototype: ZipXhrRequest }): void {
  // Every value of one name is combined with a comma, as a header list does.
  ctor.prototype.getResponseHeader = function getResponseHeader(
    this: ZipXhrRequest,
    name: string,
  ): string | null {
    var state = stateOf(this);
    var wanted = String(name).toLowerCase();
    var values = [];
    for (var index = 0; index < state.headers.length; index++) {
      if (state.headers[index]![0].toLowerCase() === wanted) {
        values.push(state.headers[index]![1]);
      }
    }
    return values.length === 0 ? null : values.join(', ');
  };

  // One line per name, sorted by lowercase name, with every value of that
  // name combined by a comma, as a header list does.
  ctor.prototype.getAllResponseHeaders = function getAllResponseHeaders() {
    var state = stateOf(this);
    var names = [];
    for (var index = 0; index < state.headers.length; index++) {
      var name = state.headers[index]![0].toLowerCase();
      if (names.indexOf(name) === -1) {
        names.push(name);
      }
    }
    names.sort();
    var lines = '';
    for (var sort = 0; sort < names.length; sort++) {
      var ordered = names[sort];
      var values = [];
      for (var other = 0; other < state.headers.length; other++) {
        if (state.headers[other]![0].toLowerCase() === ordered) {
          values.push(state.headers[other]![1]);
        }
      }
      lines += ordered + ': ' + values.join(', ') + '\r\n';
    }
    return lines;
  };

  ['readyState', 'status', 'statusText'].forEach(function (name: string): void {
    Object.defineProperty(ctor.prototype, name, {
      get: function (this: ZipXhrRequest) {
        var state = stateOf(this);
        if (name === 'readyState') return state.readyState;
        if (name === 'status') return state.status;
        return state.statusText;
      },
      configurable: true,
    });
  });

  // `responseText` exists only while the response is text.
  Object.defineProperty(ctor.prototype, 'responseText', {
    get: function (this: ZipXhrRequest) {
      var type = this.__responseType;
      if (type !== undefined && type !== '' && type !== 'text') {
        throw domException('The response is not text', 'InvalidStateError');
      }
      return decodedText(stateOf(this));
    },
    configurable: true,
  });

  Object.defineProperty(ctor.prototype, 'response', {
    get: function (this: ZipXhrRequest) {
      var state = stateOf(this);
      var type = this.__responseType || '';
      if (type === '' || type === 'text') {
        return decodedText(state);
      }
      // Every other type reads the finished response only.
      if (state.readyState !== 4) {
        return null;
      }
      if (type === 'json') {
        try {
          return JSON.parse(jsonText(state));
        } catch (error) {
          return null;
        }
      }
      if (type === 'arraybuffer') {
        return bytesOf(state.text).buffer;
      }
      if (type === 'blob') {
        // The blob carries the final MIME type as written, so a parameter keeps
        // its case; the constructor alone would lowercase the whole type.
        var blob = new Blob([bytesOf(state.text) as unknown as BlobPart], { type: '' });
        (blob as unknown as { __type?: string }).__type = serializeMimeType(finalMimeType(state));
        return blob;
      }
      if (type === 'document') {
        try {
          return this.responseXML;
        } catch (error) {
          return null;
        }
      }
      return null;
    },
    configurable: true,
  });

  // The URL of the response: the last hop of a redirect chain, and the empty
  // string when the response is a network error or there is none yet.
  Object.defineProperty(ctor.prototype, 'responseURL', {
    get: function (this: ZipXhrRequest) {
      var state = stateOf(this);
      // The URL arrives with the headers, so it is readable from
      // HEADERS_RECEIVED on; a network error and the unsent state have none.
      if (state.readyState < 2 || state.failed === true) {
        return '';
      }
      return typeof state.responseUrl === 'string' ? state.responseUrl : '';
    },
    configurable: true,
  });

  // A document response: an HTML or XML final MIME type, parsed by the
  // `DOMParser` of the realm. A type the standard does not accept gives `null`,
  // and an empty response type refuses an HTML document, as the standard does
  // to keep legacy content working.
  Object.defineProperty(ctor.prototype, 'responseXML', {
    get: function (this: ZipXhrRequest) {
      var state = stateOf(this);
      var type = this.__responseType || '';
      if (type !== '' && type !== 'document') {
        throw domException('The response type is not a document', 'InvalidStateError');
      }
      if (state.readyState !== 4 || state.failed === true) {
        return null;
      }
      var mime = finalMimeType(state);
      var essence = mime.type + '/' + mime.subtype;
      var html = essence === 'text/html';
      var xml =
        essence === 'text/xml' ||
        essence === 'application/xml' ||
        mime.subtype.slice(-4) === '+xml';
      if (!html && !xml) {
        return null;
      }
      if (type === '' && html) {
        return null;
      }
      if (state.document !== undefined) {
        return state.document;
      }
      state.document = null;
      if (typeof globalThis.DOMParser !== 'function') {
        return null;
      }
      try {
        var parsed = new globalThis.DOMParser().parseFromString(
          state.text,
          essence as DOMParserSupportedType,
        );
        state.document = parsed;
      } catch (error) {
        state.document = null;
      }
      return state.document;
    },
    configurable: true,
  });
}
