import { host as zipHost } from 'zip:host';
import type { ZipXhrGlobals, ZipXhrRequest } from './types';
import { ACTIVE, CREDENTIALS, TIMEOUT, domException, stateOf } from './state';
import { parseMimeType } from './mime';
import {
  armTimeout,
  cancelNetwork,
  clearTimeoutTimer,
  fire,
  handleTimeout,
  scheduleTimer,
  setReadyState,
} from './events';
import { fireUpload } from './upload';
import { XMLHttpRequest } from './xhr';
import { setXhrStopAll } from '../../../shared/xhr-stop';

export var TYPES: Record<string, boolean> = {
  '': true,
  arraybuffer: true,
  blob: true,
  document: true,
  json: true,
  text: true,
};

// The response type is fixed once the body is loading, and a synchronous
// request refuses it outright. An unknown type is ignored, not stored.
Object.defineProperty(XMLHttpRequest.prototype, 'responseType', {
  get: function (this: ZipXhrRequest) {
    return this.__responseType || '';
  },
  set: function (this: ZipXhrRequest, next: unknown) {
    var state = stateOf(this);
    var value = String(next);
    if (TYPES[value] !== true) {
      return;
    }
    // A worker has no document, so the document response type is ignored.
    if (value === 'document' && (zipHost as unknown as ZipXhrGlobals).__zipWorkerRealm === true) {
      return;
    }
    if (state.readyState === 3 || state.readyState === 4) {
      throw domException('The response type is fixed', 'InvalidStateError');
    }
    if (state.sync === true) {
      throw domException('A synchronous request has no response type', 'InvalidAccessError');
    }
    this.__responseType = value;
  },
  configurable: true,
});

// A blocking request has no timer, so the attribute refuses a value on one.
Object.defineProperty(XMLHttpRequest.prototype, 'timeout', {
  get: function (this: ZipXhrRequest) {
    var stored = TIMEOUT.get(this);
    return stored === undefined ? 0 : stored;
  },
  set: function (this: ZipXhrRequest, next: unknown) {
    var state = stateOf(this);
    if (state.sync === true) {
      throw domException('A synchronous request has no timeout', 'InvalidAccessError');
    }
    var value = Number(next);
    if (!isFinite(value) || value < 0) {
      value = 0;
    } else {
      value = Math.floor(value);
    }
    TIMEOUT.set(this, value);
    // The timeout is measured from the start of `send`, so a value set
    // while the request is in flight counts the time already spent.
    if (state.sent === true && state.readyState !== 4) {
      if (value === 0) {
        clearTimeoutTimer(state);
      } else {
        var now = typeof Date.now === 'function' ? Date.now() : 0;
        var elapsed = now - state.send_time;
        var remaining = value - (elapsed > 0 ? elapsed : 0);
        if (remaining > 0) {
          armTimeout(this, remaining);
        } else {
          var request = this;
          clearTimeoutTimer(state);
          state.timeout_timer = scheduleTimer(function () {
            handleTimeout(request);
          }, 0);
        }
      }
    }
  },
  configurable: true,
});

// The attribute is fixed once the request is in flight: only the unsent and
// the opened state with no send flag accept a value.
Object.defineProperty(XMLHttpRequest.prototype, 'withCredentials', {
  get: function (this: ZipXhrRequest) {
    return CREDENTIALS.get(this) === true;
  },
  set: function (this: ZipXhrRequest, next: unknown) {
    var state = stateOf(this);
    if (state.readyState !== 0 && state.readyState !== 1) {
      throw domException('The request is not open', 'InvalidStateError');
    }
    if (state.sent === true) {
      throw domException('The request is in flight', 'InvalidStateError');
    }
    CREDENTIALS.set(this, next === true);
  },
  configurable: true,
});

XMLHttpRequest.prototype.overrideMimeType = function overrideMimeType(
  this: ZipXhrRequest,
  mime: unknown,
): void {
  var state = stateOf(this);
  if (state.readyState === 3 || state.readyState === 4) {
    throw domException('The MIME type is fixed', 'InvalidStateError');
  }
  // A MIME type that does not parse becomes `application/octet-stream`, as
  // the standard says, so a later read of the blob never sees a failure.
  state.override = parseMimeType(String(mime)) || {
    type: 'application',
    subtype: 'octet-stream',
    parameters: [],
  };
};

// `window.stop()` aborts every asynchronous request of the page in a later
// task, so the page that calls it receives the abort events asynchronously.
setXhrStopAll(function () {
  var active: ZipXhrRequest[] = [];
  ACTIVE.forEach(function (request) {
    active.push(request);
  });
  for (var index = 0; index < active.length; index += 1) {
    (function (request: ZipXhrRequest): void {
      var state = stateOf(request);
      if (state.sent !== true || state.readyState === 4) {
        return;
      }
      var generation = state.generation;
      globalThis.setTimeout(function () {
        var current = stateOf(request);
        if (current !== state || current.generation !== generation) {
          return;
        }
        if (current.sent !== true || current.readyState === 4) {
          return;
        }
        cancelNetwork(request);
        current.sent = false;
        current.failed = true;
        current.document = null;
        current.status = 0;
        current.statusText = '';
        current.text = '';
        current.headers = [];
        current.responseUrl = '';
        setReadyState(request, 4);
        if (current.upload_complete !== true) {
          current.upload_complete = true;
          if (current.upload_events === true) {
            fireUpload(request, 'abort');
            fireUpload(request, 'loadend');
          }
        }
        fire(request, 'abort');
        fire(request, 'loadend');
        current.readyState = 0;
      }, 0);
    })(active[index]!);
  }
});
