// The `send()` state machine of XMLHttpRequest.
import { host as zipHost } from 'zip:host';
import type { ZipXhrGlobals, ZipXhrRequest } from './types';
import { ACTIVE, CREDENTIALS, TIMEOUT, domException, stateOf } from './state';
import {
  bodyInit,
  cspAllowsConnect,
  cspDocument,
  pageUrl,
  referrerPolicy,
  withUtf8Charset,
} from './mime';
import {
  armTimeout,
  blobAnswer,
  cancelNetwork,
  clearTimeoutTimer,
  fire,
  headerValue,
  objectUrlOf,
  parseFlatHeaders,
  rangeOf,
  responseTotal,
  setReadyState,
} from './events';
import { fireUpload } from './upload';

export function send(this: ZipXhrRequest, body?: unknown): void {
  var state = stateOf(this);
  if (state.readyState !== 1 || state.sent === true) {
    throw domException('The request is not open', 'InvalidStateError');
  }
  // A shared buffer can change under the request, so the standard refuses one
  // as a body and accepts only the buffer a typed array copies.
  if (typeof globalThis.SharedArrayBuffer === 'function') {
    if (
      body instanceof globalThis.SharedArrayBuffer ||
      (ArrayBuffer.isView(body) &&
        (body as ArrayBufferView).buffer instanceof globalThis.SharedArrayBuffer)
    ) {
      throw new TypeError('A SharedArrayBuffer is not a valid body');
    }
  }
  state.sent = true;
  state.generation += 1;
  state.send_time = typeof Date.now === 'function' ? Date.now() : 0;
  var generation = state.generation;
  // The body decides part of the headers: a `URLSearchParams` body is
  // form-encoded and carries the form MIME type, and a string body is text.
  var init = bodyInit(body, state.method as string);
  // A request with no body completes its upload at once, so it fires no
  // upload event.
  state.upload_complete = init.text === null;
  var uploadBytes = init.text === null ? 0 : init.text.length;
  state.upload_bytes = uploadBytes;
  // `send` snapshots the upload listeners registered so far: only those
  // force a preflight and receive the completion events of the upload.
  state.upload_events =
    state.upload_listeners === true && state.sync !== true && init.text !== null;
  // A blocking request announces nothing before its answer: the standard
  // fires the start events of an asynchronous transfer only, and the response
  // reaches the page before `send` returns.
  if (state.sync !== true) {
    fire(this, 'loadstart');
    if (state.upload_complete !== true) {
      fireUpload(this, 'loadstart', uploadBytes);
    }
  }
  if (init.contentType !== null) {
    var author = headerValue(state, 'content-type');
    if (author === null) {
      state.headers_sent.push(['Content-Type', init.contentType]);
    } else if (body instanceof globalThis.URLSearchParams) {
      author[1] = withUtf8Charset(author[1]);
    }
  }
  // A listener of a start event may abort the request or open it again, and
  // then this send is no longer the one it was.
  if (stateOf(this).sent !== true || stateOf(this).generation !== generation) {
    return;
  }
  var flat = '';
  for (var index = 0; index < state.headers_sent.length; index++) {
    flat += state.headers_sent[index]![0] + '\u0000' + state.headers_sent[index]![1] + '\n';
  }
  var payload = init.text;
  var forcePreflight =
    state.upload_events === true && state.method !== 'GET' && state.method !== 'HEAD';
  var credentials = CREDENTIALS.get(this) === true ? 'include' : 'same-origin';
  var referrer = pageUrl();
  var policy = referrerPolicy();
  // A blocking request is answered before `send` returns: the state goes from
  // opened straight to done, then `load` and `loadend` follow. A request that
  // fails goes to done with no status and throws `NetworkError`.
  var cspBlocked = false;
  try {
    var cspDoc = cspDocument();
    if (typeof zipHost.__zipMixedContentURL === 'function') {
      var mixedTarget = zipHost.__zipMixedContentURL(state.url!, 'xhr', cspDoc);
      if (mixedTarget === null) {
        cspBlocked = true;
      } else if (mixedTarget !== state.url) {
        state.url = mixedTarget as string | null;
      }
    }
    if (typeof zipHost.__zipCSPAllowFetch === 'function' && cspDoc !== null) {
      var cspTarget = state.url;
      try {
        cspTarget = new URL(state.url!, cspDoc.baseURI || cspDoc.URL).href;
      } catch (ignored) {}
      if (zipHost.__zipCSPAllowFetch(cspDoc, 'connect-src', cspTarget, {}) === false) {
        cspBlocked = true;
      }
    }
  } catch (ignored) {}
  if (state.sync === true) {
    if (cspBlocked) {
      var deniedSync = stateOf(this);
      deniedSync.failed = true;
      deniedSync.upload_complete = true;
      deniedSync.status = 0;
      deniedSync.statusText = '';
      deniedSync.text = '';
      deniedSync.headers = [];
      deniedSync.responseUrl = '';
      setReadyState(this, 4);
      throw domException('The request failed', 'NetworkError');
    }
    var answer =
      typeof zipHost.__zipFetchSync === 'function'
        ? (zipHost.__zipFetchSync(
            state.method,
            state.url,
            flat,
            payload,
            'follow',
            referrer,
            policy,
            '',
            credentials,
            'cors',
            false,
          ) as unknown[] | null)
        : null;
    if (
      answer !== null &&
      answer !== undefined &&
      typeof answer[5] === 'string' &&
      answer[5] !== '' &&
      !cspAllowsConnect(answer[5] as string, state.url!)
    ) {
      answer = null;
    }
    if (answer === null || answer === undefined) {
      var failed = stateOf(this);
      failed.failed = true;
      failed.upload_complete = true;
      failed.status = 0;
      failed.statusText = '';
      failed.text = '';
      failed.headers = [];
      failed.responseUrl = '';
      setReadyState(this, 4);
      throw domException('The request failed', 'NetworkError');
    }
    var blocking = stateOf(this);
    blocking.upload_complete = true;
    blocking.status = answer[1] as number;
    blocking.statusText = typeof answer[2] === 'string' ? (answer[2] as string) : '';
    blocking.headers = parseFlatHeaders(answer[3]);
    blocking.text = typeof answer[4] === 'string' ? (answer[4] as string) : '';
    blocking.responseUrl = typeof answer[5] === 'string' ? (answer[5] as string) : '';
    setReadyState(this, 4);
    // A listener of that event may abort, and then no transfer ends.
    if (stateOf(this).sent !== true) {
      return;
    }
    fire(this, 'load');
    fire(this, 'loadend');
    return;
  }
  var request = this;
  if (cspBlocked) {
    setTimeout(function () {
      var denied = stateOf(request);
      if (denied.sent !== true || denied.generation !== generation) return;
      denied.failed = true;
      denied.upload_complete = true;
      denied.status = 0;
      denied.statusText = '';
      denied.text = '';
      denied.headers = [];
      denied.responseUrl = '';
      setReadyState(request, 4);
      fire(request, 'error');
      fire(request, 'loadend');
    }, 0);
    return;
  }
  // The identifier the host gave this send, so a response of an earlier
  // request on the same object is dropped after `open` and `send` again.
  var settleId = -1;
  var settle = function (
    ok: unknown,
    status: number,
    statusText: unknown,
    headers: unknown,
    text: unknown,
    url?: unknown,
  ): void {
    var record = stateOf(request);
    if (record.sent !== true || record.id !== settleId) {
      return;
    }
    ACTIVE.delete(request);
    clearTimeoutTimer(record);
    if (
      (zipHost as unknown as ZipXhrGlobals).__zipXhrParts !== undefined &&
      (zipHost as unknown as ZipXhrGlobals).__zipXhrParts !== null &&
      typeof (zipHost as unknown as ZipXhrGlobals).__zipXhrParts!.delete === 'function'
    ) {
      (zipHost as unknown as { __zipXhrParts: Map<number, unknown> }).__zipXhrParts.delete(
        settleId,
      );
    }
    // The response has left the wire, so a listener that aborts must not
    // cancel an identifier the host already settled.
    record.id = -1;
    if (
      ok === true &&
      typeof url === 'string' &&
      url !== '' &&
      !cspAllowsConnect(url, record.url!)
    ) {
      ok = false;
    }
    // A network error never reaches HEADERS_RECEIVED: the response is a
    // failure, so the state goes to done with no status and no header.
    if (ok !== true) {
      record.failed = true;
      record.document = null;
      record.status = 0;
      record.statusText = '';
      record.text = '';
      record.headers = [];
      record.responseUrl = '';
      setReadyState(request, 4);
      if (record.upload_complete !== true) {
        record.upload_complete = true;
        if (record.upload_events === true) {
          fireUpload(request, 'error');
          fireUpload(request, 'loadend');
        }
      }
      fire(request, 'error');
      fire(request, 'loadend');
      return;
    }
    // The upload finishes before the response is announced, so its last
    // events belong to the listeners that existed when `send` ran.
    if (record.upload_complete !== true) {
      record.upload_complete = true;
      if (record.upload_events === true) {
        fireUpload(request, 'progress', record.upload_bytes, record.upload_bytes);
        fireUpload(request, 'load', record.upload_bytes, record.upload_bytes);
        fireUpload(request, 'loadend', record.upload_bytes, record.upload_bytes);
      }
    }
    // A response that streamed its head and pieces already fired the state
    // and progress events of the bytes, so only the end remains.
    if (record.head_received === true) {
      record.text = typeof text === 'string' ? text : record.text;
      var streamedTotal = responseTotal(record.headers);
      if (record.chunks_received === 0) {
        setReadyState(request, 3);
        if (record.sent !== true) {
          return;
        }
        fire(request, 'progress', record.text.length, streamedTotal);
        if (record.sent !== true) {
          return;
        }
      }
      setReadyState(request, 4);
      fire(request, 'load', record.text.length, streamedTotal);
      fire(request, 'loadend', record.text.length, streamedTotal);
      return;
    }
    // The status and the headers belong to the response, so a listener of
    // the state change to HEADERS_RECEIVED already reads them.
    record.status = status;
    record.statusText = typeof statusText === 'string' ? statusText : '';
    record.headers = parseFlatHeaders(headers);
    record.responseUrl = typeof url === 'string' ? url : '';
    setReadyState(request, 2);
    // A listener of that event may abort, open again or send again. Once it
    // does, this response is no longer the one the request waits for.
    if (record.sent !== true) {
      return;
    }
    record.text = typeof text === 'string' ? text : '';
    var announced = responseTotal(record.headers);
    setReadyState(request, 3);
    if (record.sent !== true) {
      return;
    }
    // The transfer announced its bytes before the done state, as a browser
    // fires `progress` before `load`.
    fire(request, 'progress', record.text.length, announced);
    if (record.sent !== true) {
      return;
    }
    setReadyState(request, 4);
    fire(request, 'load', record.text.length, announced);
    fire(request, 'loadend', record.text.length, announced);
  };
  // The host reports the head and each body piece of a streaming response
  // through this handler, so the state reaches HEADERS_RECEIVED and LOADING
  // before the whole body has arrived.
  var receive = function (
    kind: unknown,
    first: unknown,
    second: unknown,
    third: unknown,
    fourth: unknown,
  ): void {
    var record = stateOf(request);
    if (record.sent !== true || record.id !== settleId) {
      return;
    }
    if (kind === 'head') {
      if (record.head_received === true) {
        return;
      }
      record.head_received = true;
      if (record.upload_complete !== true) {
        record.upload_complete = true;
        if (record.upload_events === true) {
          fireUpload(request, 'progress', record.upload_bytes, record.upload_bytes);
          fireUpload(request, 'load', record.upload_bytes, record.upload_bytes);
          fireUpload(request, 'loadend', record.upload_bytes, record.upload_bytes);
        }
      }
      record.status = first as number;
      record.statusText = typeof second === 'string' ? (second as string) : '';
      record.headers = parseFlatHeaders(third);
      record.responseUrl = typeof fourth === 'string' ? (fourth as string) : '';
      setReadyState(request, 2);
      return;
    }
    if (kind === 'chunk') {
      if (record.head_received !== true) {
        return;
      }
      record.text += typeof first === 'string' ? first : '';
      record.chunks_received += 1;
      setReadyState(request, 3);
      if (stateOf(request).sent !== true) {
        return;
      }
      fire(request, 'progress', record.text.length, responseTotal(record.headers));
    }
  };
  // An object URL names a blob of this realm. The bytes come from it, so the
  // host never sees the request and the range rules of Fetch apply here.
  var object = objectUrlOf(state.url) as
    | { arrayBuffer?: () => Promise<ArrayBuffer>; size?: number; type?: string }
    | undefined;
  if (object !== undefined && typeof object.arrayBuffer === 'function') {
    // The object URL answers from this realm, so its identifier is the one
    // that settles the request; `__zipXhrPending` is not involved.
    state.id = -2;
    settleId = -2;
    var ranged = headerValue(state, 'range');
    // A synchronous request over an object URL has the bytes at hand, so a
    // range the blob cannot answer fails with a network error before the
    // request leaves `send`.
    if ((state.sync as boolean) === true) {
      if (ranged !== null && rangeOf(ranged[1], object!.size as number) === null) {
        throw domException('The request failed', 'NetworkError');
      }
      fire(this, 'error');
      fire(this, 'loadend');
      return;
    }
    void object.arrayBuffer().then(function (buffer) {
      var answer = blobAnswer(
        new Uint8Array(buffer),
        object!.type as string,
        ranged === null ? null : ranged[1],
      );
      if (answer === null) {
        if (stateOf(request).sent === true) {
          settle(false, 0, '', '', '');
        }
        return;
      }
      settle(true, answer.status, answer.statusText, answer.headers, answer.text);
    });
    return;
  }
  if (typeof zipHost.__zipFetchStart !== 'function') {
    state.sent = false;
    fire(this, 'error');
    fire(this, 'loadend');
    return;
  }
  var id = zipHost.__zipFetchStart(
    state.method,
    state.url,
    flat,
    payload,
    'follow',
    referrer,
    policy,
    '',
    credentials,
    'cors',
    forcePreflight,
    true,
  );
  if (typeof id !== 'number' || id < 0) {
    fire(this, 'error');
    fire(this, 'loadend');
    return;
  }
  state.id = id;
  settleId = id;
  ACTIVE.add(this);
  (zipHost as unknown as ZipXhrGlobals).__zipXhrPending!.set(id, settle);
  if (
    (zipHost as unknown as ZipXhrGlobals).__zipXhrParts !== undefined &&
    (zipHost as unknown as ZipXhrGlobals).__zipXhrParts !== null
  ) {
    (zipHost as unknown as ZipXhrGlobals).__zipXhrParts!.set(id, receive);
  }
  var timeout = TIMEOUT.get(this) || 0;
  if (timeout > 0) {
    armTimeout(this, timeout);
  }
}
