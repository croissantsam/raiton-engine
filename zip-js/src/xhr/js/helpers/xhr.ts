// The XMLHttpRequest constructor, request opening and abort.
import type { ZipXhrRequest } from './types';
import {
  ACTIVE,
  STATE,
  TIMEOUT,
  domException,
  invalidValue,
  normalizeValue,
  stateOf,
  validName,
} from './state';
import { pageUrl } from './mime';
import { cancelNetwork, clearTimeoutTimer, fire, headerValue, setReadyState } from './events';
import { fireUpload, makeUpload } from './upload';
import { send } from './xhr-send';
import { installResponseAttributes } from './xhr-attributes';
import { convertPrivateToken } from '../../../net/js/intro/private-token';

export function XMLHttpRequest(this: ZipXhrRequest) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'XMLHttpRequest': use 'new'");
  }
  STATE.set(this, {
    readyState: 0,
    status: 0,
    statusText: '',
    text: '',
    headers: [],
    responseUrl: '',
    listeners: new Map(),
    method: null,
    url: null,
    sync: false,
    override: null,
    document: undefined,
    failed: false,
    head_received: false,
    chunks_received: 0,
    headers_sent: [],
    sent: false,
    upload_complete: false,
    upload_listeners: false,
    upload_events: false,
    upload_bytes: 0,
    timeout_timer: null,
    send_time: 0,
    id: -1,
    generation: 0,
  });
}

XMLHttpRequest.prototype.open = function open(
  this: ZipXhrRequest,
  method: string,
  url: string,
  async?: boolean,
): void {
  var state = stateOf(this);
  var sync = async === false;
  // A blocking request cannot carry a timeout, so a request that already has
  // one refuses to open in that mode.
  if (sync && (TIMEOUT.get(this) || 0) !== 0) {
    throw domException('A synchronous request has no timeout', 'InvalidAccessError');
  }
  cancelNetwork(this);
  state.generation += 1;
  state.method = String(method).toUpperCase();
  state.url = String(url);
  // The API base URL is the document base in a page and the worker base
  // otherwise, so a relative URL in a frame resolves against that frame.
  if (state.url !== '' && typeof globalThis.URL === 'function') {
    var base = '';
    if (typeof document !== 'undefined' && document) {
      if (typeof document.baseURI === 'string' && document.baseURI !== '') {
        base = document.baseURI;
      } else if (typeof document.URL === 'string' && document.URL !== '') {
        base = document.URL;
      }
    } else {
      base = pageUrl();
    }
    if (base !== '') {
      try {
        state.url = new globalThis.URL(state.url, base).href;
      } catch (error) {}
    }
  }
  state.sync = sync;
  state.sent = false;
  state.id = -1;
  state.upload_complete = false;
  state.upload_events = false;
  state.upload_bytes = 0;
  state.headers_sent = [];
  state.status = 0;
  state.statusText = '';
  state.text = '';
  state.headers = [];
  state.responseUrl = '';
  state.document = undefined;
  state.failed = false;
  state.head_received = false;
  state.chunks_received = 0;
  // The standard fires `readystatechange` only when the state changes, so an
  // `open()` after `window.stop()` keeps the opened state without an event.
  var previous = state.readyState;
  state.readyState = 1;
  if (previous !== 1) {
    fire(this, 'readystatechange');
  }
};

XMLHttpRequest.prototype.setRequestHeader = function setRequestHeader(
  this: ZipXhrRequest,
  name: string,
  value: string,
): void {
  var state = stateOf(this);
  if (state.readyState !== 1 || state.sent === true) {
    throw domException('The request is not open', 'InvalidStateError');
  }
  var header = String(name);
  var text = normalizeValue(String(value));
  if (!validName(header) || invalidValue(text)) {
    throw domException('The header is not valid', 'SyntaxError');
  }
  // A repeated name combines with the earlier values by a comma, as a
  // header list does.
  var existing = headerValue(state, header.toLowerCase());
  if (existing === null) {
    state.headers_sent.push([header, text]);
  } else {
    existing[1] = existing[1] + ', ' + text;
  }
};

// The Private Token dictionary is checked only on an opened request that has
// not been sent, and every failure is a `TypeError`. The engine sends no token
// header yet, so the record only keeps the converted value.
XMLHttpRequest.prototype.setPrivateToken = function setPrivateToken(
  this: ZipXhrRequest,
  privateToken: unknown,
): void {
  var state = stateOf(this);
  if (state.readyState !== 1 || state.sent === true) {
    throw domException('The request is not open', 'InvalidStateError');
  }
  state.privateToken = convertPrivateToken(privateToken);
};

XMLHttpRequest.prototype.send = send;

// The state table of the standard. A request in the unsent state, or opened
// with the send flag unset, keeps its state and fires nothing. A finished
// request returns to unsent without an event: it did not abort.
XMLHttpRequest.prototype.abort = function abort(this: ZipXhrRequest): void {
  var state = stateOf(this);
  if (state.readyState === 0) {
    return;
  }
  if (state.readyState === 1 && state.sent !== true) {
    return;
  }
  if (state.readyState === 4) {
    // The done state returns to unsent with no event, and the response it
    // carried is gone: no status, no header, no body, no document.
    clearTimeoutTimer(state);
    ACTIVE.delete(this);
    state.sent = false;
    state.readyState = 0;
    state.failed = true;
    state.status = 0;
    state.statusText = '';
    state.text = '';
    state.headers = [];
    state.responseUrl = '';
    state.document = undefined;
    return;
  }
  cancelNetwork(this);
  state.sent = false;
  // The response is a network error before the state reaches done, so the
  // `readystatechange` of that state already reads no status and no header.
  state.failed = true;
  state.document = null;
  state.status = 0;
  state.statusText = '';
  state.text = '';
  state.headers = [];
  state.responseUrl = '';
  setReadyState(this, 4);
  if (state.upload_complete !== true) {
    fireUpload(this, 'abort');
    fireUpload(this, 'loadend');
  }
  fire(this, 'abort');
  fire(this, 'loadend');
  state.readyState = 0;
};

Object.defineProperty(XMLHttpRequest.prototype, 'upload', {
  get: function (this: ZipXhrRequest) {
    if (this.__upload === undefined) {
      Object.defineProperty(this, '__upload', {
        value: makeUpload(this),
        writable: false,
        configurable: false,
      });
    }
    return this.__upload;
  },
  configurable: true,
});

installResponseAttributes(XMLHttpRequest);
