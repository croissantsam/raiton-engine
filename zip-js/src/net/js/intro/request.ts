import type { RequestInitLike } from './types';
import {
  CACHE_MODES,
  CREDENTIALS_MODES,
  FORBIDDEN_METHODS,
  NORMALIZED_METHODS,
  REDIRECT_MODES,
  REFERRER_POLICIES,
  REQUEST_MODES,
  REQUEST_PRIORITIES,
  TOKEN,
  documentBaseUrl,
  pageUrl,
} from './guards';
import type { AbortSignalLike, BodySource, HeaderState, HeadersLike, RequestState } from './types';
import { convertPrivateToken } from './private-token';
import type { PrivateTokenRecord } from './private-token';
import { REQUESTS } from './state';
import { cloneSignal } from './fetch-helpers';
import { appendHeader, combinedValue, fillList, headersFor } from './headers';
import { bodyContentType, bodySource } from './bytes';
import { streamUnusable } from './body';
import { attachBody } from './body';
// --------------------------------------------------------------- Request --

// Parses the URL of a Request against the base URL of the page.
export function parseRequestUrl(input: unknown): string {
  var base = documentBaseUrl();
  var url;
  try {
    url = base === '' ? new globalThis.URL(String(input)) : new globalThis.URL(String(input), base);
  } catch (error) {
    throw new TypeError("Invalid URL: '" + String(input) + "'");
  }
  if (url.username !== '' || url.password !== '') {
    throw new TypeError('Request URL must not include credentials');
  }
  return url.href;
}

export function Request(this: object, input: unknown, init?: RequestInitLike | null) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'Request': use 'new'");
  }
  init = init === undefined || init === null ? {} : init;
  var url;
  var method = 'GET';
  var mode = 'cors';
  var keepalive = false;
  var redirect = 'follow';
  var referrer = '';
  var referrerPolicy = '';
  var cache = 'default';
  var credentials = 'same-origin';
  var duplex = 'half';
  var integrity = '';
  var signal: AbortSignalLike | undefined = undefined;
  var inputRecord: RequestState | null = null;
  if (input instanceof Request) {
    var from = REQUESTS.get(input)!;
    inputRecord = from;
    url = from.url;
    method = from.method;
    mode = from.mode;
    keepalive = from.keepalive === true;
    redirect = from.redirect;
    referrer = from.referrer;
    referrerPolicy = from.referrerPolicy;
    cache = from.cache;
    credentials = from.credentials;
    duplex = from.duplex === undefined ? 'half' : from.duplex;
    integrity = from.integrity === undefined ? '' : from.integrity;
    signal = cloneSignal(from.signal) as AbortSignalLike | undefined;
  } else {
    url = parseRequestUrl(input);
  }
  if (init.window !== undefined && init.window !== null) {
    throw new TypeError('RequestInit: window is not supported');
  }
  if (init.keepalive !== undefined) {
    keepalive = Boolean(init.keepalive);
  }
  if (init.method !== undefined) {
    var rawMethod = String(init.method);
    var upperMethod = rawMethod.toUpperCase();
    method = NORMALIZED_METHODS[upperMethod] === true ? upperMethod : rawMethod;
  }
  if (method === '' || !TOKEN.test(method)) {
    throw new TypeError("Invalid method: '" + method + "'");
  }
  if (FORBIDDEN_METHODS[method.toUpperCase()] === true) {
    throw new TypeError("Forbidden method: '" + method + "'");
  }
  if (init.mode !== undefined) {
    mode = String(init.mode);
  }
  if (REQUEST_MODES[mode] !== true || mode === 'navigate') {
    throw new TypeError("Invalid mode: '" + mode + "'");
  }
  if (mode === 'no-cors' && method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
    throw new TypeError("'" + method + "' is not allowed in no-cors mode");
  }
  // Hyperlink auditing sets the ping headers directly on the request, outside
  // the guard that a page request has.
  var internalPing = (init as unknown as Record<string, unknown>)['__zipPing'] === true;
  var state: HeaderState = {
    list: [],
    guard: mode === 'no-cors' && !internalPing ? 'request-no-cors' : 'request',
  };
  if (init.headers !== undefined) {
    fillList(state, init.headers);
  } else if (inputRecord !== null) {
    for (var headerIndex = 0; headerIndex < inputRecord.state.list.length; headerIndex++) {
      appendHeader(
        state,
        inputRecord.state.list[headerIndex]![0],
        inputRecord.state.list[headerIndex]![1],
      );
    }
  }
  // A Request built from another Request takes its body, and the source is
  // then used, as the standard says. A failed construction leaves the input
  // request untouched.
  var body: BodySource = { buffer: null, stream: null };
  var transferFrom: RequestState | null = null;
  if (init.body !== undefined) {
    body = bodySource(init.body);
  } else if (inputRecord !== null) {
    if (inputRecord.bodyUsed === true || streamUnusable(inputRecord.stream)) {
      throw new TypeError('Body has already been used');
    }
    if (inputRecord.buffer !== null && inputRecord.buffer !== undefined) {
      body = { buffer: inputRecord.buffer, stream: null };
    } else if (inputRecord.stream !== null && inputRecord.stream !== undefined) {
      body = { buffer: null, stream: inputRecord.stream };
    }
    if (body.stream !== null || body.buffer !== null) {
      transferFrom = inputRecord!;
    }
  }
  if (init.duplex !== undefined) {
    duplex = String(init.duplex);
  }
  if (duplex !== 'half') {
    throw new TypeError("Invalid duplex: '" + duplex + "'");
  }
  var hasBody =
    (body.stream !== null && body.stream !== undefined) ||
    (body.buffer !== null && body.buffer !== undefined);
  // A method that carries no body refuses one, and a stream body needs
  // `duplex: 'half'` so the page states what it expects.
  if (hasBody && (method === 'GET' || method === 'HEAD')) {
    throw new TypeError('Request with GET/HEAD method cannot have body');
  }
  if (body.stream !== null && body.stream !== undefined) {
    if (streamUnusable(body.stream)) {
      throw new TypeError('The body stream is disturbed or locked');
    }
    if (init.body !== undefined && init.duplex !== 'half') {
      throw new TypeError('RequestInit: duplex option is required when sending a body');
    }
    if (keepalive) {
      throw new TypeError('A keepalive request cannot have a stream body');
    }
  }
  // A body with a string or a Blob of the standard carries its own content
  // type, unless the page set one or the method sends no body.
  var impliedType = false;
  if (init.body !== undefined && init.body !== null && method !== 'GET' && method !== 'HEAD') {
    var implied = bodyContentType(init.body);
    if (implied !== null && combinedValue(state.list, 'content-type') === null) {
      appendHeader(state, 'content-type', implied);
      impliedType = true;
    }
  }
  if (transferFrom !== null) {
    if (
      body.stream !== null &&
      body.stream !== undefined &&
      body.buffer === null &&
      typeof body.stream.tee === 'function' &&
      transferFrom.buffer === null
    ) {
      var teeBranches = body.stream.tee();
      body.stream = teeBranches[1]!;
    }
    transferFrom.bodyUsed = true;
  }
  if (init.redirect !== undefined) {
    redirect = String(init.redirect);
  }
  if (REDIRECT_MODES[redirect] !== true) {
    throw new TypeError("Invalid redirect mode: '" + redirect + "'");
  }
  if (init.referrer !== undefined) {
    var rawReferrer = String(init.referrer);
    if (rawReferrer === '') {
      referrer = 'no-referrer';
    } else if (rawReferrer === 'about:client') {
      referrer = '';
    } else {
      try {
        referrer = new globalThis.URL(rawReferrer, pageUrl() || undefined).href;
      } catch (error) {
        throw new TypeError("Invalid referrer: '" + rawReferrer + "'");
      }
    }
  }
  // A referrer URL with another origin than the page becomes the client
  // itself, as the standard says. A worklet module import keeps the URL of
  // its importer, which can be cross-origin to the page.
  var keepWorkletReferrer =
    (init as unknown as Record<string, unknown>)['__zipWorkletReferrer'] === true;
  if (!keepWorkletReferrer && referrer !== '' && referrer !== 'no-referrer') {
    var referrerOrigin = null;
    var pageOrigin = null;
    try {
      referrerOrigin = new globalThis.URL(referrer).origin;
      pageOrigin = new globalThis.URL(pageUrl()).origin;
    } catch (error) {}
    if (referrerOrigin === null || pageOrigin === null || referrerOrigin !== pageOrigin) {
      referrer = '';
    }
  }
  if (init.referrerPolicy !== undefined) {
    referrerPolicy = String(init.referrerPolicy);
  }
  if (referrerPolicy !== '' && REFERRER_POLICIES[referrerPolicy] !== true) {
    throw new TypeError("Invalid referrer policy: '" + referrerPolicy + "'");
  }
  if (init.cache !== undefined) {
    cache = String(init.cache);
  }
  if (CACHE_MODES[cache] !== true) {
    throw new TypeError("Invalid cache mode: '" + cache + "'");
  }
  if (init.credentials !== undefined) {
    credentials = String(init.credentials);
  }
  if (CREDENTIALS_MODES[credentials] !== true) {
    throw new TypeError("Invalid credentials mode: '" + credentials + "'");
  }
  if (init.integrity !== undefined) {
    integrity = String(init.integrity);
  }
  if (init.priority !== undefined && REQUEST_PRIORITIES[String(init.priority)] !== true) {
    throw new TypeError("Invalid priority: '" + init.priority + "'");
  }
  // A request that may read only the cache cannot leave its mode alone.
  if (cache === 'only-if-cached' && mode !== 'same-origin') {
    throw new TypeError('only-if-cached requires the same-origin mode');
  }
  if (init.signal === null) {
    signal = undefined;
  } else if (init.signal !== undefined) {
    signal = cloneSignal(init.signal as AbortSignalLike) as AbortSignalLike | undefined;
  }
  if (signal === undefined) {
    // A request always carries a signal, so a page can read one before it
    // decides to abort the request.
    signal =
      typeof AbortController === 'function'
        ? (new AbortController().signal as unknown as AbortSignalLike)
        : undefined;
  }
  // The Private Token dictionary is validated here, where the standard
  // converts every `RequestInit` member. The record keeps it, but the engine
  // sends no token header yet.
  var privateToken: PrivateTokenRecord | undefined = undefined;
  if (init.privateToken !== undefined) {
    privateToken = convertPrivateToken(init.privateToken);
  }
  var record: RequestState = {
    url: url,
    method: method,
    mode: mode,
    keepalive: keepalive,
    redirect: redirect,
    referrer: referrer,
    referrerPolicy: referrerPolicy,
    cache: cache,
    credentials: credentials,
    duplex: duplex,
    integrity: integrity,
    destination: '',
    isReloadNavigation: false,
    isHistoryNavigation: false,
    signal: signal,
    state: state,
    bodyUsed: false,
    nullBody: !hasBody,
    impliedType: impliedType,
    buffer: body.buffer,
    stream: body.stream,
    privateToken: privateToken,
  };
  REQUESTS.set(this, record);
  attachBody(this, record);
}

Object.defineProperty(Request.prototype, 'url', {
  get: function (this: object) {
    return REQUESTS.get(this)!.url;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'method', {
  get: function (this: object) {
    return REQUESTS.get(this)!.method;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'mode', {
  get: function (this: object) {
    return REQUESTS.get(this)!.mode;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'keepalive', {
  get: function (this: object) {
    return REQUESTS.get(this)!.keepalive === true;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'redirect', {
  get: function (this: object) {
    return REQUESTS.get(this)!.redirect;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'referrer', {
  get: function (this: object) {
    var referrer = REQUESTS.get(this)!.referrer;
    if (referrer === 'no-referrer') return '';
    return referrer === '' ? 'about:client' : referrer;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'referrerPolicy', {
  get: function (this: object) {
    return REQUESTS.get(this)!.referrerPolicy;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'cache', {
  get: function (this: object) {
    return REQUESTS.get(this)!.cache;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'credentials', {
  get: function (this: object) {
    return REQUESTS.get(this)!.credentials;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'integrity', {
  get: function (this: object) {
    return REQUESTS.get(this)!.integrity;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'destination', {
  get: function (this: object) {
    return REQUESTS.get(this)!.destination;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'duplex', {
  get: function (this: object) {
    return REQUESTS.get(this)!.duplex;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'isReloadNavigation', {
  get: function (this: object) {
    return REQUESTS.get(this)!.isReloadNavigation === true;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'isHistoryNavigation', {
  get: function (this: object) {
    return REQUESTS.get(this)!.isHistoryNavigation === true;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'signal', {
  get: function (this: object) {
    return REQUESTS.get(this)!.signal;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, 'headers', {
  get: function (this: object) {
    var record = REQUESTS.get(this)!;
    if (record.headers === undefined) {
      record.headers = headersFor(record.state) as HeadersLike;
    }
    return record.headers;
  },
  configurable: true,
});
Object.defineProperty(Request.prototype, Symbol.toStringTag, {
  value: 'Request',
  configurable: true,
});
