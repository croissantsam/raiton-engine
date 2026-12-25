import { dispatchEvent } from './dispatch';
import { Event } from './event';
import type { EventLike } from './types';
import type {
  CloseInfo,
  KeyingRequest,
  ListenerController,
  OpenedStream,
  TransportState,
} from './webtransport-types';
import { sessionError } from './webtransport-state-classes';
import { closeDatagrams, errorDatagrams } from './webtransport-state-datagrams';

export function failSession(state: TransportState, error: unknown): void {
  if (state.sessionError === null || state.sessionError === undefined) {
    state.sessionError = error;
  }
  state.state = 'closed';
  errorDatagrams(state, error);
  rejectKeying(state, error);
  rejectPendingOpens(state, error);
  if (!state.readySettled) {
    state.readySettled = true;
    state.readyReject(error);
  }
  if (!state.closedSettled) {
    state.closedSettled = true;
    state.closedReject(error);
  }
}

function rejectKeying(state: TransportState, error: unknown): void {
  for (var key in state.keying) {
    if (!Object.prototype.hasOwnProperty.call(state.keying, key)) continue;
    var request: KeyingRequest = state.keying[key]!;
    Reflect.deleteProperty(state.keying, key);
    request.reject(error);
  }
}

export function rejectPendingOpens(state: TransportState, error: unknown): void {
  for (var key in state.pendingOpens) {
    if (!Object.prototype.hasOwnProperty.call(state.pendingOpens, key)) continue;
    var pending: OpenedStream = state.pendingOpens[key]!;
    Reflect.deleteProperty(state.pendingOpens, key);
    pending.reject(error);
  }
}

export function closeStreams(state: TransportState, error: unknown): void {
  for (var key in state.streams) {
    if (!Object.prototype.hasOwnProperty.call(state.streams, key)) continue;
    var entry = state.streams[key]!;
    if (entry.reader !== null) {
      try {
        entry.reader.error(error);
      } catch (ignored) {}
    }
    if (entry.writer !== null) {
      try {
        entry.writer.error(error);
      } catch (ignored) {}
    }
  }
}

export function closeIncoming(state: TransportState): void {
  state.incomingClosed = true;
  var bi = state.incomingBi as (ListenerController<unknown> & { discard?: () => void }) | null;
  if (bi !== null) {
    try {
      if (typeof bi.discard === 'function') bi.discard();
      else bi.close();
    } catch (ignored) {}
  }
  var uni = state.incomingUni as (ListenerController<unknown> & { discard?: () => void }) | null;
  if (uni !== null) {
    try {
      if (typeof uni.discard === 'function') uni.discard();
      else uni.close();
    } catch (ignored) {}
  }
}

export function finishSession(state: TransportState, info: CloseInfo): void {
  if (state.state === 'closed') return;
  state.state = 'closed';
  if (!state.readySettled) {
    state.readySettled = true;
    state.readyReject(sessionError('The session was closed before it was ready'));
  }
  if (!state.closedSettled) {
    state.closedSettled = true;
    state.closedResolve(info);
  }
  rejectKeying(state, new DOMException('The transport is closed', 'InvalidStateError'));
  rejectPendingOpens(state, new DOMException('The session is closed', 'InvalidStateError'));
  closeIncoming(state);
  closeDatagrams(state);
  dispatchEvent.call(
    state.self,
    new (Event as unknown as new (type: string) => EventLike)('close'),
  );
  for (var key in state.streams) {
    if (!Object.prototype.hasOwnProperty.call(state.streams, key)) continue;
    var entry = state.streams[key]!;
    if (entry.reader !== null && !entry.readableDone) {
      entry.readableDone = true;
      try {
        entry.reader.close();
      } catch (ignored) {}
    }
  }
}
