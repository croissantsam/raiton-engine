// Writes to one cache record: put, add and addAll, with budget accounting.
import type {
  SwBridge,
  SwBridgeInfo,
  SwCacheRecord,
  SwRequestInfo,
  SwResponseInfo,
} from './00-intro-types';
import {
  abortReason,
  checkAddResponse,
  discardResponses,
  entryBytes,
  entryMatches,
  entryRequestInfo,
  guardAbort,
  isHttpUrl,
  storedResponse,
  toRequest,
  usageAdd,
  validateResponse,
} from './00-intro-helpers';

export function addEntry(
  record: SwCacheRecord,
  requestInfo: SwRequestInfo,
  responseInfo: SwResponseInfo,
): void {
  var entry = { request: requestInfo, response: responseInfo };
  var kept: Array<{ request: SwRequestInfo; response: SwResponseInfo }> = [];
  var removedBytes = 0;
  for (var index = 0; index < record.entries.length; index++) {
    if (!entryMatches(record.entries[index]!, requestInfo, {})) {
      kept.push(record.entries[index]!);
    } else {
      removedBytes += entryBytes(record.entries[index]!);
    }
  }
  kept.push(entry);
  record.entries = kept;
  usageAdd(entryBytes(entry) - removedBytes);
}

export function putInto(
  bridge: SwBridge,
  record: SwCacheRecord,
  input: unknown,
  responseInput: unknown,
): Promise<unknown> {
  if (input === undefined || responseInput === undefined) {
    return Promise.reject(new TypeError('Cache.put requires a request and a response'));
  }
  var request: Request;
  try {
    request = toRequest(input);
  } catch (error) {
    return Promise.reject(error);
  }
  if (!(responseInput instanceof Response)) {
    return Promise.reject(new TypeError('Cache.put requires a Response'));
  }
  var requestInfo: SwRequestInfo;
  try {
    requestInfo = entryRequestInfo(bridge, request);
  } catch (error) {
    return Promise.reject(error);
  }
  if (requestInfo.method !== 'GET') {
    return Promise.reject(new TypeError('Cache.put requires a GET request'));
  }
  if (!isHttpUrl(requestInfo.url)) {
    return Promise.reject(new TypeError('Cache.put requires an HTTP(S) URL'));
  }
  var invalid = validateResponse(bridge, responseInput);
  if (invalid !== null) {
    return Promise.reject(invalid);
  }
  return guardAbort(requestInfo.signal, function () {
    return storedResponse(bridge, responseInput, bridge.responseInfo(responseInput));
  }).then(function (responseInfo: unknown) {
    if (
      requestInfo.signal !== undefined &&
      requestInfo.signal !== null &&
      requestInfo.signal.aborted === true
    ) {
      throw abortReason(requestInfo.signal);
    }
    addEntry(record, requestInfo, responseInfo as SwResponseInfo);
  });
}

export function fetchForAdd(bridge: SwBridge, request: Request): Promise<Response> {
  return guardAbort(bridge.requestInfo(request).signal, function () {
    return globalThis.fetch(request);
  }).then(function (response: unknown) {
    checkAddResponse(response);
    return response as Response;
  });
}

export function addAllInto(
  bridge: SwBridge,
  record: SwCacheRecord,
  input: unknown,
): Promise<unknown> {
  if (input === undefined) {
    return Promise.reject(new TypeError('Cache.addAll requires a sequence of requests'));
  }
  var items: unknown[];
  try {
    if (typeof (input as Record<symbol, unknown>)[Symbol.iterator] !== 'function') {
      throw new TypeError('Cache.addAll requires a sequence of requests');
    }
    items = Array.from(input as Iterable<unknown>);
  } catch (error) {
    return Promise.reject(error);
  }
  var requests: Request[] = [];
  for (var index = 0; index < items.length; index++) {
    var request: Request;
    var requestInfo: SwBridgeInfo;
    try {
      request = toRequest(items[index]);
      requestInfo = bridge.requestInfo(request);
    } catch (error) {
      return Promise.reject(error);
    }
    if (requestInfo.method !== 'GET') {
      return Promise.reject(new TypeError('Cache.addAll requires GET requests'));
    }
    if (!isHttpUrl(requestInfo.url)) {
      return Promise.reject(new TypeError('Cache.addAll requires HTTP(S) URLs'));
    }
    requests.push(request);
  }
  var responses: Response[] = [];
  var pending: Array<{ request: SwRequestInfo; response: SwResponseInfo }> = [];
  var chain: Promise<unknown> = Promise.resolve();
  for (var fetchIndex = 0; fetchIndex < requests.length; fetchIndex++) {
    (function (request: Request) {
      chain = chain
        .then(function () {
          return fetchForAdd(bridge, request);
        })
        .then(function (response: Response) {
          responses.push(response);
        });
    })(requests[fetchIndex]!);
  }
  return chain
    .then(function () {
      var bodyChain: Promise<unknown> = Promise.resolve();
      for (var index = 0; index < requests.length; index++) {
        (function (position: number) {
          bodyChain = bodyChain.then(function () {
            var response = responses[position]!;
            var requestInfo = entryRequestInfo(bridge, requests[position]!);
            return storedResponse(bridge, response, bridge.responseInfo(response)).then(function (
              responseInfo: SwResponseInfo,
            ) {
              pending.push({ request: requestInfo, response: responseInfo });
            });
          });
        })(index);
      }
      return bodyChain;
    })
    .then(function () {
      var accumulated = record.entries.slice();
      for (var index = 0; index < pending.length; index++) {
        for (var other = 0; other < accumulated.length; other++) {
          if (entryMatches(accumulated[other]!, pending[index]!.request, {})) {
            throw new globalThis.DOMException(
              'Cache.addAll has duplicate entries',
              'InvalidStateError',
            );
          }
        }
        accumulated.push(pending[index]!);
      }
      for (var storeIndex = 0; storeIndex < pending.length; storeIndex++) {
        record.entries.push(pending[storeIndex]!);
      }
    })
    .catch(function (error) {
      discardResponses(responses);
      throw error;
    });
}
