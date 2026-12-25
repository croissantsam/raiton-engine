// Stream, datagram and session helpers for WebTransport. The helpers are split
// by responsibility; this module keeps the public surface of the area.

export {
  STATES,
  hostFunction,
  latin1ToBytes,
  bytesToLatin1,
  toBytes,
  domSyntaxError,
  headerError,
  parseHeaderList,
  headersToText,
  responseHeadersFromText,
  parseStreamCount,
  requireRecord,
  maybeState,
  stateOf,
  defineOperation,
  defineAccessor,
  defineClass,
  datagramMaxAge,
  bufferedDatagrams,
} from './webtransport-state-helpers';
export {
  sendCommand,
  sendOrderValue,
  validateSendGroup,
  assignSendGroup,
  parseStreamOptions,
} from './webtransport-state-values';
export {
  ensureClasses,
  WebTransportError,
  sessionError,
  streamError,
} from './webtransport-state-classes';
export {
  ensureEntry,
  makeReader,
  makeWriter,
  makeBidi,
  makeSendGroup,
  deliverIncomingBi,
  deliverIncomingUni,
} from './webtransport-state-streams';
export { makeDatagramDuplex, closeDatagrams, errorDatagrams } from './webtransport-state-datagrams';
export {
  failSession,
  rejectPendingOpens,
  closeStreams,
  closeIncoming,
  finishSession,
} from './webtransport-state-session';
