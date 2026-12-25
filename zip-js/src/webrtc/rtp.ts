// `RTCRtpSender`, `RTCRtpReceiver` and `RTCRtpTransceiver`, with the
// `RTCRtpEncodingParameters` conversion that carries the two priority fields of
// The WebRTC Priority Control API: `priority` (default `low`) and the optional
// `networkPriority`.

import {
  RTP_CODECS,
  fallbackScalabilityMode,
  isKnownScalabilityMode,
  isScalabilityModeSupported,
  rtpCapabilities,
  type RtpCodec,
} from '../shared/webrtc-codecs';
import {
  convertDegradationPreference,
  convertOptionalPriority,
  convertPriority,
  domError,
  toDouble,
  toUnsigned,
  type RTCDegradationPreference,
  type RTCPriorityType,
} from './support';

export interface EncodingParameters {
  active: boolean;
  priority: RTCPriorityType;
  networkPriority?: RTCPriorityType;
  maxBitrate?: number;
  maxFramerate?: number;
  rid?: string;
  scaleResolutionDownBy?: number;
  scalabilityMode?: string;
}

export interface CodecParameters {
  payloadType: number;
  mimeType: string;
  clockRate: number;
  channels?: number;
}

export interface HeaderExtensionParameters {
  uri: string;
  id: number;
  encrypted: boolean;
}

export interface SenderParameters {
  transactionId: string;
  encodings: EncodingParameters[];
  headerExtensions: HeaderExtensionParameters[];
  rtcp: { cname: string; reducedSize: boolean };
  codecs: CodecParameters[];
  degradationPreference?: RTCDegradationPreference;
}

export function defaultEncoding(): EncodingParameters {
  return { active: true, priority: 'low' };
}

// Converts one `RTCRtpEncodingParameters` dictionary.
export function convertEncoding(value: unknown): EncodingParameters {
  if (value === null || typeof value !== 'object') {
    throw new TypeError('Failed to convert an encoding: the value is not a dictionary.');
  }
  const dict = value as Record<string, unknown>;
  const encoding: EncodingParameters = { active: true, priority: 'low' };
  const active = dict['active'];
  if (active !== undefined) encoding.active = Boolean(active);
  const priority = dict['priority'];
  if (priority !== undefined) encoding.priority = convertPriority(priority, 'priority');
  const networkPriority = convertOptionalPriority(dict['networkPriority'], 'networkPriority');
  if (networkPriority !== undefined) encoding.networkPriority = networkPriority;
  const maxBitrate = dict['maxBitrate'];
  if (maxBitrate !== undefined) {
    // WebIDL `unsigned long` truncates a finite fraction before the range check.
    encoding.maxBitrate = toUnsigned(Math.trunc(Number(maxBitrate)), 0xffffffff, 'maxBitrate');
  }
  const maxFramerate = dict['maxFramerate'];
  if (maxFramerate !== undefined) {
    encoding.maxFramerate = toDouble(maxFramerate, 'maxFramerate');
  }
  const rid = dict['rid'];
  if (rid !== undefined) encoding.rid = String(rid);
  const scalabilityMode = dict['scalabilityMode'];
  if (scalabilityMode !== undefined) encoding.scalabilityMode = String(scalabilityMode);
  const scale = dict['scaleResolutionDownBy'];
  if (scale !== undefined) {
    const number = toDouble(scale, 'scaleResolutionDownBy');
    if (number <= 0) {
      throw new TypeError(
        "Failed to convert the 'scaleResolutionDownBy' member: the value must be positive.",
      );
    }
    encoding.scaleResolutionDownBy = number;
  }
  return encoding;
}

export function copyEncoding(encoding: EncodingParameters): EncodingParameters {
  const copy: EncodingParameters = { active: encoding.active, priority: encoding.priority };
  if (encoding.networkPriority !== undefined) copy.networkPriority = encoding.networkPriority;
  if (encoding.maxBitrate !== undefined) copy.maxBitrate = encoding.maxBitrate;
  if (encoding.maxFramerate !== undefined) copy.maxFramerate = encoding.maxFramerate;
  if (encoding.rid !== undefined) copy.rid = encoding.rid;
  if (encoding.scaleResolutionDownBy !== undefined) {
    copy.scaleResolutionDownBy = encoding.scaleResolutionDownBy;
  }
  if (encoding.scalabilityMode !== undefined) {
    copy.scalabilityMode = encoding.scalabilityMode;
  }
  return copy;
}

// Converts `RTCRtpTransceiverInit.sendEncodings`. An absent or empty sequence
// becomes the single default encoding, so `getParameters().encodings[0]`
// always exists.
export function convertSendEncodings(value: unknown): EncodingParameters[] {
  if (value === undefined) return [defaultEncoding()];
  if (value === null || typeof value !== 'object') {
    throw new TypeError(
      "Failed to convert the 'sendEncodings' member: the value is not a sequence.",
    );
  }
  const iterator = (value as { [Symbol.iterator]?: unknown })[Symbol.iterator];
  if (typeof iterator !== 'function') {
    throw new TypeError(
      "Failed to convert the 'sendEncodings' member: the value is not a sequence.",
    );
  }
  const encodings: EncodingParameters[] = [];
  for (const entry of value as Iterable<unknown>) {
    encodings.push(convertEncoding(entry));
  }
  if (encodings.length === 0) return [defaultEncoding()];
  return encodings;
}

// Builds the `RTCRtpCodecParameters` list of one kind from the shared WebRTC
// codec list (`shared/webrtc-codecs.ts`), so Media Capabilities and
// `getCapabilities` report the same codecs.
function codecsFor(kind: string): CodecParameters[] {
  if (kind !== 'audio' && kind !== 'video') return [];
  let payloadType = kind === 'audio' ? 111 : 96;
  return RTP_CODECS[kind].map((codec) => {
    const parameters: CodecParameters = {
      payloadType,
      mimeType: codec.mimeType,
      clockRate: codec.clockRate,
    };
    if (codec.channels !== undefined) parameters.channels = codec.channels;
    payloadType += 1;
    return parameters;
  });
}

export interface RTCRtpTrackLike {
  kind?: string;
  id?: string;
  readyState?: string;
  _source?: { width?: number; height?: number } | null;
}

// Validates a requested scalability mode against the modes the SVC extension
// knows. `addTransceiver` throws `OperationError` for anything else.
export function isSupportedScalabilityMode(mode: string): boolean {
  return isKnownScalabilityMode(mode);
}

// Replaces an encoding mode that the selected codec cannot do with a mode of
// that codec. Returns true when the encoding changed.
export function adaptEncodingToCodec(encoding: EncodingParameters, mimeType: string): boolean {
  if (encoding.scalabilityMode === undefined) return false;
  if (isScalabilityModeSupported(mimeType, encoding.scalabilityMode)) return false;
  const fallback = fallbackScalabilityMode(mimeType);
  if (fallback === null) return false;
  encoding.scalabilityMode = fallback;
  return true;
}

let transactionCounter = 0;

export class RTCRtpSender {
  readonly __kind: string;
  readonly __cname: string;
  __encodings: EncodingParameters[];
  __lastTransactionId: string | null;
  __degradationPreference: RTCDegradationPreference | undefined;
  __track: RTCRtpTrackLike | null;

  constructor(
    kind: string,
    encodings: EncodingParameters[],
    cname: string,
    track: RTCRtpTrackLike | null = null,
  ) {
    this.__kind = kind;
    this.__cname = cname;
    this.__encodings = encodings;
    this.__lastTransactionId = null;
    this.__degradationPreference = undefined;
    this.__track = track;
  }

  static getCapabilities(kind: unknown): { codecs: RtpCodec[] } {
    return rtpCapabilities(kind);
  }

  get track(): RTCRtpTrackLike | null {
    return this.__track;
  }

  getParameters(): SenderParameters {
    transactionCounter += 1;
    const transactionId = `zip-tx-${transactionCounter}`;
    this.__lastTransactionId = transactionId;
    const parameters: SenderParameters = {
      transactionId,
      encodings: this.__encodings.map(copyEncoding),
      headerExtensions: [{ uri: 'urn:ietf:params:rtp-hdrext:sdes:mid', id: 1, encrypted: false }],
      rtcp: { cname: this.__cname, reducedSize: false },
      codecs: codecsFor(this.__kind),
    };
    if (this.__degradationPreference !== undefined) {
      parameters.degradationPreference = this.__degradationPreference;
    }
    return parameters;
  }

  // Accepts a modified copy from `getParameters()` and keeps the new encoding
  // values, including `priority` and `networkPriority`, for the next call.
  async setParameters(parameters: unknown): Promise<void> {
    if (parameters === null || typeof parameters !== 'object') {
      throw new TypeError("Failed to execute 'setParameters' on 'RTCRtpSender': not a dictionary.");
    }
    const dict = parameters as Record<string, unknown>;
    const rawEncodings = dict['encodings'];
    if (!Array.isArray(rawEncodings)) {
      throw new TypeError(
        "Failed to execute 'setParameters' on 'RTCRtpSender': encodings is not a sequence.",
      );
    }
    const transactionId = dict['transactionId'];
    if (
      typeof transactionId !== 'string' ||
      this.__lastTransactionId === null ||
      transactionId !== this.__lastTransactionId
    ) {
      throw domError(
        'InvalidModificationError',
        "Failed to execute 'setParameters' on 'RTCRtpSender': the transactionId does not match the last getParameters call.",
      );
    }
    if (rawEncodings.length !== this.__encodings.length) {
      throw domError(
        'InvalidModificationError',
        "Failed to execute 'setParameters' on 'RTCRtpSender': the number of encodings cannot change.",
      );
    }
    const converted: EncodingParameters[] = [];
    for (const entry of rawEncodings as unknown[]) {
      converted.push(convertEncoding(entry));
    }
    const rawDegradation = dict['degradationPreference'];
    const degradation =
      rawDegradation === undefined
        ? undefined
        : convertDegradationPreference(rawDegradation, 'degradationPreference');
    this.__encodings = converted;
    this.__degradationPreference = degradation;
  }
}

let trackCounter = 0;

export class RTCRtpReceiver {
  readonly __kind: string;
  readonly track: {
    kind: string;
    id: string;
    readyState: string;
    stop: () => void;
    _source: { width?: number; height?: number } | null;
  };

  static getCapabilities(kind: unknown): { codecs: RtpCodec[] } {
    return rtpCapabilities(kind);
  }

  constructor(kind: string, source: { width?: number; height?: number } | null = null) {
    this.__kind = kind;
    trackCounter += 1;
    const track = {
      kind,
      id: `zip-track-${kind}-${trackCounter}`,
      readyState: 'live',
      _source: source,
      stop: () => {
        track.readyState = 'ended';
      },
    };
    this.track = track;
  }
}

export class RTCRtpTransceiver {
  readonly sender: RTCRtpSender;
  readonly receiver: RTCRtpReceiver;
  readonly kind: string;
  readonly mid: string;
  direction: string;
  currentDirection: string | null;
  __codecPreferences: string[];

  constructor(
    kind: string,
    mid: string,
    sender: RTCRtpSender,
    receiver: RTCRtpReceiver,
    direction: string,
  ) {
    this.kind = kind;
    this.mid = mid;
    this.sender = sender;
    this.receiver = receiver;
    this.direction = direction;
    this.currentDirection = null;
    this.__codecPreferences = [];
  }

  // Keeps the codec preference order of the receiver: the first entry is the
  // codec the sender must negotiate with. Each entry is an
  // `RTCRtpCodecCapability` dictionary with a `mimeType`.
  setCodecPreferences(codecs: unknown): void {
    if (codecs === null || typeof codecs !== 'object') {
      throw new TypeError(
        "Failed to execute 'setCodecPreferences' on 'RTCRtpTransceiver': the value is not a sequence.",
      );
    }
    const list = codecs as unknown[];
    const preferences: string[] = [];
    for (const entry of list) {
      if (entry === null || typeof entry !== 'object') continue;
      const mimeType = (entry as Record<string, unknown>)['mimeType'];
      if (typeof mimeType === 'string' && mimeType !== '') preferences.push(mimeType);
    }
    this.__codecPreferences = preferences;
  }
}
