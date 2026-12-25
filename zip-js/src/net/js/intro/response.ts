import type { ResponseInitBag, ResponseInitLike } from './types';
import { appendHeader, combinedValue, fillList, headersFor } from './headers';
import { bodyContentType, bodySource, toByteString } from './bytes';
import { attachBody, bodyStream, installBody, responseRecord, streamUnusable } from './body';
import { REQUESTS, RESPONSES } from './state';
import type { BodyRecord, HeadersLike, ResponseState } from './types';
import { documentBaseUrl } from './guards';
import { Request } from './request';
// -------------------------------------------------------------- Response --

export var STATUS_TEXT = {
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  204: 'No Content',
  206: 'Partial Content',
  301: 'Moved Permanently',
  302: 'Found',
  303: 'See Other',
  304: 'Not Modified',
  307: 'Temporary Redirect',
  308: 'Permanent Redirect',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  408: 'Request Timeout',
  410: 'Gone',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  425: 'Too Early',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

export function Response(this: object, body?: unknown, init?: ResponseInitLike | null) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'Response': use 'new'");
  }
  init = init === undefined || init === null ? {} : init;
  var status = init.status === undefined ? 200 : Number(init.status);
  if (!Number.isInteger(status) || status < 200 || status > 599) {
    throw new RangeError('The status of a Response is outside 200 to 599');
  }
  var state = { list: [], guard: 'response' };
  if (init.headers !== undefined) {
    fillList(state, init.headers);
  }
  var text = init.statusText === undefined ? '' : toByteString(init.statusText);
  if (/[\r\n]/.test(text)) {
    throw new TypeError('Status text must not contain CR or LF');
  }
  var nullBody = status === 204 || status === 205 || status === 304;
  if (nullBody && body !== undefined && body !== null) {
    throw new TypeError('Response with a null body status cannot have a body');
  }
  // A body with a content type of its own gives the response that type,
  // unless the caller set one.
  var impliedType = false;
  if (body !== undefined && body !== null) {
    var implied = bodyContentType(body);
    if (implied !== null && combinedValue(state.list, 'content-type') === null) {
      appendHeader(state, 'content-type', implied);
      impliedType = true;
    }
  }
  var noBody = nullBody || body === undefined || body === null;
  var source = noBody ? { buffer: null, stream: null } : bodySource(body);
  if (source.stream !== null && source.stream !== undefined && streamUnusable(source.stream)) {
    throw new TypeError('The body stream is disturbed or locked');
  }
  RESPONSES.set(this, {
    status: status,
    statusText: text,
    type: 'default',
    url: '',
    redirected: false,
    nullBody: noBody,
    state: state,
    bodyUsed: false,
    impliedType: impliedType,
    buffer: source.buffer,
    stream: source.stream,
  });
  attachBody(this, RESPONSES.get(this)!);
}

// One Response object for a host record.
export function responseFor(record: ResponseState): object {
  var response = Object.create(Response.prototype);
  RESPONSES.set(response, record);
  // The body mixin reads the record through `__zipBody`; without it `text()`
  // reads an empty body and `json()` throws.
  attachBody(response, record);
  record.headers = headersFor(record.state) as HeadersLike;
  return response;
}

// One Response of the static methods, with its immutable empty list.
export function staticResponse(record: ResponseState): object {
  var response = Object.create(Response.prototype);
  RESPONSES.set(response, record);
  attachBody(response, record);
  return response;
}

Object.defineProperty(Response, 'error', {
  value: function error() {
    return staticResponse({
      status: 0,
      statusText: '',
      type: 'error',
      url: '',
      redirected: false,
      nullBody: true,
      state: { list: [], guard: 'immutable' },
      bodyUsed: false,
      buffer: null,
      stream: null,
    });
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(Response, 'redirect', {
  value: function redirect(url: unknown, status?: unknown) {
    var code = status === undefined ? 302 : Number(status);
    if (code !== 301 && code !== 302 && code !== 303 && code !== 307 && code !== 308) {
      throw new RangeError("Invalid redirect status: '" + status + "'");
    }
    var parsed;
    try {
      parsed = new globalThis.URL(String(url), documentBaseUrl() || undefined);
    } catch (error) {
      throw new TypeError("Invalid URL: '" + String(url) + "'");
    }
    if (parsed.username !== '' || parsed.password !== '') {
      throw new TypeError('Redirect URL must not include credentials');
    }
    return staticResponse({
      status: code,
      statusText: '',
      type: 'default',
      url: '',
      redirected: false,
      nullBody: true,
      state: { list: [['location', parsed.href]], guard: 'response' },
      bodyUsed: false,
      buffer: null,
      stream: null,
    });
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(Response, 'json', {
  value: function json(data: unknown, init?: ResponseInitBag | null) {
    var serialized = JSON.stringify(data);
    if (serialized === undefined) {
      throw new TypeError('The value cannot be serialized as JSON');
    }
    var options: ResponseInitBag = init === undefined || init === null ? {} : init;
    var headers = new (Headers as unknown as new (init?: unknown) => HeadersLike)(options.headers);
    if (!headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }
    var copy: ResponseInitBag = {};
    for (var key in options) {
      if (Object.prototype.hasOwnProperty.call(options, key)) {
        copy[key] = options[key];
      }
    }
    copy.headers = headers;
    return new (Response as unknown as new (body?: unknown, init?: ResponseInitBag) => object)(
      serialized,
      copy,
    );
  },
  writable: true,
  configurable: true,
});

Object.defineProperty(Response.prototype, 'status', {
  get: function (this: object) {
    return responseRecord(this).status;
  },
  configurable: true,
});
Object.defineProperty(Response.prototype, 'statusText', {
  get: function (this: object) {
    return responseRecord(this).statusText;
  },
  configurable: true,
});
Object.defineProperty(Response.prototype, 'ok', {
  get: function (this: object) {
    var status = responseRecord(this).status;
    return status >= 200 && status <= 299;
  },
  configurable: true,
});
Object.defineProperty(Response.prototype, 'headers', {
  get: function (this: object) {
    var record = responseRecord(this);
    if (record.headers === undefined) {
      record.headers = headersFor(record.state) as HeadersLike;
    }
    return record.headers;
  },
  configurable: true,
});
Object.defineProperty(Response.prototype, 'url', {
  get: function (this: object) {
    return responseRecord(this).url;
  },
  configurable: true,
});
Object.defineProperty(Response.prototype, 'redirected', {
  get: function (this: object) {
    return responseRecord(this).redirected;
  },
  configurable: true,
});
Object.defineProperty(Response.prototype, 'type', {
  get: function (this: object) {
    return responseRecord(this).type;
  },
  configurable: true,
});
Object.defineProperty(Response.prototype, Symbol.toStringTag, {
  value: 'Response',
  configurable: true,
});

// A body hangs off one record; the mixin reads `__zipBody`.
installBody(Request.prototype);
installBody(Response.prototype);

// A response whose status or method forbids a body, or a request with no
// body, answers null. Any other body is a `ReadableStream`.
Object.defineProperty(Response.prototype, 'body', {
  get: function (this: object) {
    var record = responseRecord(this);
    if (record.nullBody === true) {
      return null;
    }
    var stream = bodyStream(record);
    if (
      record.bodyUsed === true &&
      stream !== null &&
      stream.locked !== true &&
      typeof stream.getReader === 'function'
    ) {
      try {
        stream.getReader();
      } catch (error) {}
    }
    return stream;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'body', {
  get: function (this: object) {
    var record = REQUESTS.get(this)!;
    if (record.buffer === null && (record.stream === null || record.stream === undefined)) {
      return null;
    }
    return bodyStream(record);
  },
  configurable: true,
});
