// Host event handling for WebTransport.

import { host as zipHost } from 'zip:host';
import { dispatchEvent } from './dispatch';
import { Event } from './event';
import type { EventLike } from './types';
import type { ListenerController } from './webtransport-types';
import {
  STATES,
  closeDatagrams,
  closeIncoming,
  closeStreams,
  deliverIncomingBi,
  deliverIncomingUni,
  ensureEntry,
  errorDatagrams,
  failSession,
  finishSession,
  hostFunction,
  latin1ToBytes,
  makeBidi,
  makeReader,
  rejectPendingOpens,
  responseHeadersFromText,
  sessionError,
  streamError,
} from './webtransport-state';

function handleEvent(
  id: number,
  kind: number,
  first: number,
  second: number,
  textOne: string,
  textTwo: string,
): void {
  var state = STATES.get(id);
  if (state === undefined) return;
  switch (kind) {
    case 1: {
      if (state.closedSettled) break;
      state.state = 'connected';
      state.everReady = true;
      state.protocol = textOne || '';
      state.reliability = 'supports-unreliable';
      state.responseHeaders = responseHeadersFromText(textTwo || '');
      state.maxDatagramSize = second > 0 ? second : 0;
      if (!state.readySettled) {
        state.readySettled = true;
        state.readyResolve(undefined);
      }
      break;
    }
    case 14: {
      var opened = state.pendingOpens[first];
      if (opened !== undefined) {
        Reflect.deleteProperty(state.pendingOpens, first);
        if (second !== 0) {
          opened.reject(new DOMException(textOne || 'The session is closed', 'InvalidStateError'));
        } else {
          opened.resolve(opened.stream);
        }
      }
      break;
    }
    case 13: {
      var request = state.keying[first];
      if (request !== undefined) {
        Reflect.deleteProperty(state.keying, first);
        if (second !== 0) {
          request.reject(sessionError(textTwo || 'The TLS exporter failed'));
        } else {
          request.resolve(latin1ToBytes(textOne));
        }
      }
      break;
    }
    case 2:
    case 3: {
      failSession(state, sessionError(textOne || ''));
      dispatchEvent.call(
        state.self,
        new (Event as unknown as new (type: string) => EventLike)('error'),
      );
      break;
    }
    case 4: {
      if (state.incomingClosed || state.state === 'closed' || state.state === 'closing') break;
      var readable = (second & 1) !== 0;
      var writable = (second & 2) !== 0;
      if (readable && writable) {
        deliverIncomingBi(state, makeBidi(state, first));
      } else if (readable) {
        deliverIncomingUni(state, makeReader(state, first));
      }
      break;
    }
    case 5: {
      var entry = ensureEntry(state, first);
      var data = latin1ToBytes(textOne);
      entry.bytesReceived += data.length;
      if (entry.reader !== null) {
        entry.reader.enqueue(data);
      } else {
        entry.pending.push(data);
      }
      break;
    }
    case 6: {
      var finishEntry = state.streams[first];
      if (finishEntry !== undefined && finishEntry.reader !== null) {
        finishEntry.readableDone = true;
        try {
          finishEntry.reader.close();
        } catch (ignored) {}
      }
      break;
    }
    case 7: {
      var resetEntry = state.streams[first];
      if (resetEntry !== undefined && resetEntry.reader !== null) {
        resetEntry.readableDone = true;
        var resetCode = textOne === '1' ? second >>> 0 : null;
        try {
          resetEntry.reader.error(streamError('The stream was reset', resetCode));
        } catch (ignored) {}
      }
      break;
    }
    case 8: {
      var stopEntry = state.streams[first];
      if (stopEntry !== undefined && stopEntry.writer !== null) {
        try {
          stopEntry.writer.error(streamError('The stream was stopped', second));
        } catch (ignored) {}
      }
      break;
    }
    case 9: {
      var datagram = latin1ToBytes(textOne);
      if (state.datagramReader !== null) {
        var datagramReader = state.datagramReader as ListenerController<Uint8Array> & {
          bufferedAmount?: () => number;
        };
        var amount =
          typeof datagramReader.bufferedAmount === 'function' ? datagramReader.bufferedAmount() : 0;
        if (amount < state.incomingMaxBufferedDatagrams) {
          try {
            datagramReader.enqueue(datagram);
          } catch (ignored) {}
        } else {
          state.datagramDropped += 1;
        }
      } else if (state.datagramQueue.length < state.incomingMaxBufferedDatagrams) {
        state.datagramQueue.push(datagram);
      } else {
        state.datagramDropped += 1;
      }
      break;
    }
    case 10: {
      if (!state.draining) {
        state.draining = true;
        state.drainingResolve();
      }
      break;
    }
    case 11: {
      var code = first >= 0 ? first : 0;
      finishSession(state, { closeCode: code, reason: textOne || '' });
      break;
    }
    case 12: {
      var error = sessionError(textOne || '');
      if (state.sessionError === null || state.sessionError === undefined) {
        state.sessionError = error;
      }
      if (!state.closedSettled) {
        state.closedSettled = true;
        state.state = 'closed';
        state.closedReject(error);
      }
      if (!state.readySettled) {
        state.readySettled = true;
        state.readyReject(error);
      }
      closeIncoming(state);
      closeDatagrams(state);
      closeStreams(state, error);
      errorDatagrams(state, error);
      rejectPendingOpens(state, error);
      dispatchEvent.call(
        state.self,
        new (Event as unknown as new (type: string) => EventLike)('error'),
      );
      break;
    }
    default:
      break;
  }
}

export function installEventHook(): void {
  if (typeof hostFunction('__zipWebTransportEvent') === 'function') return;
  (zipHost as unknown as Record<string, unknown>)['__zipWebTransportEvent'] = function (
    id: number,
    kind: number,
    first: number,
    second: number,
    textOne: string,
    textTwo: string,
  ) {
    handleEvent(id, kind, first, second, textOne, textTwo);
  };
}
