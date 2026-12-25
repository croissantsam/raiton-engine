import { host as zipHost } from 'zip:host';
import { hostFunction } from './webtransport-state-helpers';
import type { StreamEntry, TransportState } from './webtransport-types';

export function sendCommand(
  state: TransportState,
  operation: number,
  first: number,
  second: number,
  text: string,
  textTwo?: string,
): void {
  var command = hostFunction('__zipWebTransportCommand');
  if (typeof command !== 'function') return;
  (command as (...args: unknown[]) => void).call(
    zipHost,
    state.hostId,
    operation,
    first,
    second,
    text,
    textTwo === undefined ? '' : textTwo,
  );
}

export function sendOrderValue(value: unknown): number {
  if (value === null || value === undefined) return 0;
  var number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.trunc(number) || 0;
}

export function validateSendGroup(
  state: TransportState,
  value: unknown,
  errorName: string,
): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') {
    throw new TypeError('The sendGroup must be a WebTransportSendGroup');
  }
  if ((value as Record<string, unknown>)['__zipTransport'] !== state) {
    throw errorName === 'TypeError'
      ? new TypeError('The sendGroup belongs to another transport')
      : new DOMException('The sendGroup belongs to another transport', errorName);
  }
  return value;
}

export function assignSendGroup(entry: StreamEntry, group: unknown): void {
  var previous = entry.sendGroup;
  if (previous === group) return;
  if (previous !== null && previous !== undefined) {
    var oldList = (previous as Record<string, unknown>)['__zipStreams'];
    if (Array.isArray(oldList)) {
      var index = oldList.indexOf(entry);
      if (index >= 0) oldList.splice(index, 1);
    }
  }
  entry.sendGroup = group;
  if (group !== null && group !== undefined) {
    var list = (group as Record<string, unknown>)['__zipStreams'];
    if (Array.isArray(list)) list.push(entry);
  }
}

export function parseStreamOptions(
  state: TransportState,
  options: unknown,
): { sendOrder: number; sendGroup: unknown } {
  var sendOrder = 0;
  var sendGroup: unknown = null;
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object') {
      throw new TypeError('The options must be a dictionary');
    }
    var init = options as Record<string, unknown>;
    if (init['sendOrder'] !== undefined) {
      sendOrder = sendOrderValue(init['sendOrder']);
    }
    if (init['sendGroup'] !== undefined && init['sendGroup'] !== null) {
      sendGroup = validateSendGroup(state, init['sendGroup'], 'TypeError');
    }
  }
  return { sendOrder: sendOrder, sendGroup: sendGroup };
}
