// Pure helpers of the Cache Storage classes: URL and header matching, request
// and response snapshots, abort guards and response validation.
import { windowState } from '../../shared/window-state';
import type {
  SwBridge,
  SwBridgeInfo,
  SwCacheEntry,
  SwRequestInfo,
  SwResponseInfo,
  SwSignalLike,
} from './00-intro-types';

export function isHttpUrl(url: unknown): boolean {
  return /^https?:\/\//i.test(String(url));
}

export function stripFragment(url: unknown): string {
  var at = String(url).indexOf('#');
  return at === -1 ? String(url) : String(url).slice(0, at);
}

export function stripQuery(url: unknown): string {
  var text = stripFragment(url);
  var at = text.indexOf('?');
  return at === -1 ? text : text.slice(0, at);
}

export function headerListValue(list: unknown[][], name: string): string | null {
  var values: unknown[] = [];
  for (var index = 0; index < list.length; index++) {
    if (String(list[index]![0]).toLowerCase() === name) {
      values.push(list[index]![1]);
    }
  }
  return values.length === 0 ? null : values.join(', ');
}

export function varyNames(list: unknown[][]): string[] {
  var vary = headerListValue(list, 'vary');
  if (vary === null) {
    return [];
  }
  var names: string[] = [];
  var parts = vary.split(',');
  for (var index = 0; index < parts.length; index++) {
    var name = parts[index]!.trim().toLowerCase();
    if (name !== '') {
      names.push(name);
    }
  }
  return names;
}

// Reports whether one stored entry matches a query request.
export function entryMatches(
  entry: SwCacheEntry,
  request: SwRequestInfo,
  options: { ignoreSearch?: boolean; ignoreMethod?: boolean; ignoreVary?: boolean },
): boolean {
  if (options.ignoreMethod !== true && entry.request.method !== request.method) {
    return false;
  }
  var left = stripFragment(entry.request.url);
  var right = stripFragment(request.url);
  if (options.ignoreSearch === true) {
    left = stripQuery(left);
    right = stripQuery(right);
  }
  if (left !== right) {
    return false;
  }
  if (options.ignoreVary !== true && entry.response.type !== 'opaque') {
    var names = varyNames(entry.response.headers);
    for (var index = 0; index < names.length; index++) {
      var name = names[index]!;
      if (name === '*') {
        return false;
      }
      var stored = headerListValue(entry.request.headers, name);
      var query = headerListValue(request.headers, name);
      if (stored !== query) {
        return false;
      }
    }
  }
  return true;
}

export function entryRequestInfo(bridge: SwBridge, request: unknown): SwRequestInfo {
  var info = bridge.requestInfo(request);
  return {
    url: info.url,
    method: info.method,
    mode: info.mode,
    keepalive: info.keepalive === true,
    redirect: info.redirect,
    referrer: info.referrer,
    referrerPolicy: info.referrerPolicy,
    cache: info.cache,
    credentials: info.credentials,
    duplex: info.duplex,
    integrity: info.integrity,
    destination: info.destination,
    isReloadNavigation: info.isReloadNavigation === true,
    isHistoryNavigation: info.isHistoryNavigation === true,
    nullBody: info.nullBody === true,
    headers: info.headers.map(function (pair: unknown[]): unknown[] {
      return [pair[0], pair[1]];
    }),
  };
}

export function entryResponseInfo(
  bridge: SwBridge,
  response: unknown,
  body: unknown,
): SwResponseInfo {
  var info = bridge.responseInfo(response);
  var headers: unknown[][] = [];
  for (var index = 0; index < info.headers.length; index++) {
    var name = String(info.headers[index]![0]).toLowerCase();
    if (name === 'set-cookie' || name === 'set-cookie2') {
      continue;
    }
    headers.push([info.headers[index]![0], info.headers[index]![1]]);
  }
  return {
    status: info.status,
    statusText: info.statusText,
    type: info.type,
    url: info.url,
    redirected: info.redirected === true,
    nullBody: info.nullBody === true,
    headers: headers,
    body: body,
  };
}

export function toRequest(input: unknown): Request {
  if (input instanceof Request) {
    return input;
  }
  return new Request(String(input));
}

export function requireRequest(input: unknown): Request | null {
  if (input === undefined) {
    return null;
  }
  return toRequest(input);
}

export function queryOptions(options: unknown): {
  ignoreSearch?: boolean;
  ignoreMethod?: boolean;
  ignoreVary?: boolean;
} {
  if (options === undefined || options === null) {
    return {};
  }
  return {
    ignoreSearch: (options as { ignoreSearch?: unknown }).ignoreSearch === true,
    ignoreMethod: (options as { ignoreMethod?: unknown }).ignoreMethod === true,
    ignoreVary: (options as { ignoreVary?: unknown }).ignoreVary === true,
  };
}

export function abortReason(signal: SwSignalLike | null | undefined): unknown {
  if (
    signal !== undefined &&
    signal !== null &&
    signal.reason !== undefined &&
    signal.reason !== null
  ) {
    return signal.reason;
  }
  return new globalThis.DOMException('The operation was aborted.', 'AbortError');
}

export function guardAbort(
  signal: SwSignalLike | null | undefined,
  work: () => unknown,
): Promise<unknown> {
  return new Promise(function (resolve, reject) {
    if (signal !== undefined && signal !== null && signal.aborted === true) {
      reject(abortReason(signal));
      return;
    }
    var done = false;
    function onAbort(): void {
      if (done) return;
      done = true;
      reject(abortReason(signal));
    }
    if (signal !== undefined && signal !== null && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort);
    }
    function cleanup(): void {
      if (
        signal !== undefined &&
        signal !== null &&
        typeof signal.removeEventListener === 'function'
      ) {
        signal.removeEventListener('abort', onAbort);
      }
    }
    Promise.resolve()
      .then(work)
      .then(
        function (value) {
          if (done) return;
          done = true;
          cleanup();
          resolve(value);
        },
        function (error) {
          if (done) return;
          done = true;
          cleanup();
          reject(error);
        },
      );
  });
}

// Reads the response body into a byte string for the store. A null body is
// not consumed and stays unused.
export function storedResponse(
  bridge: SwBridge,
  response: unknown,
  info: { nullBody?: boolean },
): Promise<SwResponseInfo> {
  if (info.nullBody) {
    return Promise.resolve(entryResponseInfo(bridge, response, null));
  }
  return bridge.responseBody(response).then(function (bytes: unknown) {
    return entryResponseInfo(bridge, response, bridge.bytesToText(bytes));
  });
}

export function validateResponse(bridge: SwBridge, response: unknown): TypeError | null {
  if (!(response instanceof Response)) {
    return new TypeError('Cache.put requires a Response');
  }
  var info = bridge.responseInfo(response);
  if (info.status === 206) {
    return new TypeError('Cache.put refuses a partial response');
  }
  if (info.type !== 'opaque') {
    var names = varyNames(info.headers);
    for (var index = 0; index < names.length; index++) {
      if (names[index]! === '*') {
        return new TypeError('Cache.put refuses a response with Vary: *');
      }
    }
  }
  return null;
}

export function entryBytes(entry: SwCacheEntry): number {
  var size = String(entry.request.url).length + 128;
  var body = entry.response.body;
  if (typeof body === 'string') {
    size += body.length;
  } else if (
    body !== null &&
    body !== undefined &&
    typeof (body as { length?: unknown }).length === 'number'
  ) {
    size += (body as { length: number }).length;
  }
  for (var index = 0; index < entry.response.headers.length; index++) {
    size +=
      String(entry.response.headers[index]![0]).length +
      String(entry.response.headers[index]![1]).length;
  }
  return size;
}

export function usageAdd(delta: number): void {
  if (delta === 0) return;
  try {
    var state = windowState(globalThis) as Record<string, unknown>;
    var add = state['storageUsageAdd'];
    if (typeof add === 'function') {
      (add as (kind: string, delta: number) => void)('caches', delta);
    }
  } catch (error) {}
}

export function checkAddResponse(response: unknown): void {
  if (!(response instanceof Response)) {
    throw new TypeError('Cache.add failed to fetch the response');
  }
  var status = response.status;
  if (status < 200 || status > 299 || status === 206) {
    throw new TypeError('Cache.add expects a 2xx response that is not 206');
  }
}

export function discardResponses(responses: Response[]): void {
  for (var index = 0; index < responses.length; index++) {
    try {
      if (responses[index]!.body !== null && typeof responses[index]!.body!.cancel === 'function') {
        responses[index]!.body!.cancel().catch(function () {});
      }
    } catch (error) {}
  }
}

// An opaque-origin document (a sandboxed frame without allow-same-origin)
// cannot reach the Cache Storage API.
export function denied(): Error | null {
  if (windowState(globalThis)['opaqueOrigin'] === true) {
    return new globalThis.DOMException(
      'Cache Storage is not available in an opaque origin',
      'SecurityError',
    );
  }
  return null;
}

export function defineMethod(
  prototype: object,
  name: string,
  method: (...args: unknown[]) => unknown,
  length?: number,
): void {
  if (method.name !== name) {
    Object.defineProperty(method, 'name', { value: name, configurable: true });
  }
  if (length !== undefined && method.length !== length) {
    Object.defineProperty(method, 'length', { value: length, configurable: true });
  }
  Object.defineProperty(prototype, name, {
    value: method,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
