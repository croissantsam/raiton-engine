// Shared helpers of the WebRTC ICE module: candidate parsing, validation and
// the handler attributes of the transport.

export interface CandidateFields {
  foundation: string;
  component: number;
  protocol: string;
  priority: number;
  address: string;
  port: number;
  kind: string;
  relatedAddress: string | null;
  relatedPort: number | null;
  tcpType: string | null;
  usernameFragment: string | null;
  candidate: string;
}

const CANDIDATE_TYPES = new Set(['host', 'srflx', 'prflx', 'relay']);
const PROTOCOLS = new Set(['udp', 'tcp']);
const TCP_TYPES = new Set(['active', 'passive', 'so']);
const ICE_CHARS = /^[A-Za-z0-9+/]+$/;

export function domError(name: string, message: string): DOMException {
  return new DOMException(message, name);
}

export type RTCPriorityType = 'very-low' | 'low' | 'medium' | 'high';

const PRIORITY_TYPES = new Set(['very-low', 'low', 'medium', 'high']);

// Converts one value to `RTCPriorityType`: the WebIDL enum conversion turns the
// value into a string and rejects anything outside the four enum values.
export function convertPriority(value: unknown, member: string): RTCPriorityType {
  const text = String(value);
  if (!PRIORITY_TYPES.has(text)) {
    throw new TypeError(
      `Failed to convert the '${member}' member: '${text}' is not a valid RTCPriorityType.`,
    );
  }
  return text as RTCPriorityType;
}

export function convertOptionalPriority(
  value: unknown,
  member: string,
): RTCPriorityType | undefined {
  if (value === undefined) return undefined;
  return convertPriority(value, member);
}

export type RTCDegradationPreference =
  | 'maintain-framerate'
  | 'maintain-resolution'
  | 'balanced'
  | 'maintain-framerate-and-resolution';

const DEGRADATION_PREFERENCES = new Set([
  'maintain-framerate',
  'maintain-resolution',
  'balanced',
  'maintain-framerate-and-resolution',
]);

// Converts one value to `RTCDegradationPreference`: the WebIDL enum
// conversion turns it into a string and rejects anything outside the four
// enum values.
export function convertDegradationPreference(
  value: unknown,
  member: string,
): RTCDegradationPreference {
  const text = String(value);
  if (!DEGRADATION_PREFERENCES.has(text)) {
    throw new TypeError(
      `Failed to convert the '${member}' member: '${text}' is not a valid RTCDegradationPreference.`,
    );
  }
  return text as RTCDegradationPreference;
}

// Converts one value to an unsigned integer with the given maximum. Throws a
// `TypeError` for fractions, negative numbers and values over the maximum.
export function toUnsigned(value: unknown, maximum: number, member: string): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || Math.floor(number) !== number || number > maximum) {
    throw new TypeError(
      `Failed to convert the '${member}' member: the value is not an unsigned integer in range.`,
    );
  }
  return number;
}

// Converts one value to a finite double.
export function toDouble(value: unknown, member: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new TypeError(
      `Failed to convert the '${member}' member: the value is not a finite number.`,
    );
  }
  return number;
}

// Counts the UTF-8 bytes of a string.
export function utf8Length(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

// Converts one value to a USVString, replacing lone surrogates.
// Loads the lazy audio bundle when the media globals are not installed yet.
export function ensureMediaGlobals(): void {
  const host = globalThis as unknown as {
    __zipAudioEnsure?: () => void;
    MediaStreamTrack?: unknown;
    MediaStream?: unknown;
  };
  if (host.MediaStreamTrack === undefined || host.MediaStream === undefined) {
    if (typeof host.__zipAudioEnsure === 'function') host.__zipAudioEnsure();
  }
}

export function usvString(value: unknown): string {
  return String(value).replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    '\uFFFD',
  );
}

export function installGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, {
    value: value,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}

export function isIceCharString(value: string, minimum: number, maximum: number): boolean {
  return value.length >= minimum && value.length <= maximum && ICE_CHARS.test(value);
}

export function randomIceString(length: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let index = 0; index < length; index += 1) {
    out += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return out;
}

function parseUnsigned(value: string, maximum: number): number | null {
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0 || number > maximum) return null;
  return number;
}

// Parses one `candidate:` attribute line. Returns `null` when the line does not
// follow the ICE candidate grammar of RFC 8839.
export function parseCandidate(raw: string): CandidateFields | null {
  const text = raw;
  if (!text.startsWith('candidate:')) return null;
  const parts = text.slice('candidate:'.length).split(/ +/);
  if (parts.length < 8) return null;
  const foundation = parts[0] ?? '';
  if (foundation === '' || foundation.length > 32 || !ICE_CHARS.test(foundation)) return null;
  const component = parseUnsigned(parts[1] ?? '', 256);
  if (component === null || component < 1) return null;
  const protocol = (parts[2] ?? '').toLowerCase();
  if (!PROTOCOLS.has(protocol)) return null;
  const priority = parseUnsigned(parts[3] ?? '', 0x7fffffff);
  if (priority === null || priority < 1) return null;
  const address = parts[4] ?? '';
  if (address === '') return null;
  const port = parseUnsigned(parts[5] ?? '', 65535);
  if (port === null || port < 1) return null;
  if ((parts[6] ?? '').toLowerCase() !== 'typ') return null;
  const kind = (parts[7] ?? '').toLowerCase();
  if (!CANDIDATE_TYPES.has(kind)) return null;
  let relatedAddress: string | null = null;
  let relatedPort: number | null = null;
  let tcpType: string | null = null;
  let usernameFragment: string | null = null;
  let index = 8;
  let sawExtension = false;
  let sawTcpType = false;
  while (index < parts.length) {
    if (index + 1 >= parts.length) return null;
    const key = (parts[index] ?? '').toLowerCase();
    const value = parts[index + 1] ?? '';
    if (key === 'raddr') {
      if (value === '') return null;
      relatedAddress = value;
      index += 2;
    } else if (key === 'rport') {
      const parsed = parseUnsigned(value, 65535);
      if (parsed === null || parsed < 1) return null;
      relatedPort = parsed;
      index += 2;
    } else if (key === 'tcptype') {
      const lowered = value.toLowerCase();
      if (!TCP_TYPES.has(lowered)) return null;
      // RFC 6544 places tcptype before the generic extensions.
      if (sawExtension) return null;
      tcpType = lowered;
      sawTcpType = true;
      index += 2;
    } else if (key === 'ufrag') {
      usernameFragment = value;
      sawExtension = true;
      index += 2;
    } else {
      // Unknown extension: skip its value with the key and continue.
      sawExtension = true;
      index += 2;
    }
  }
  if (kind !== 'host') {
    if (relatedAddress === null || relatedPort === null) return null;
  }
  if (protocol === 'tcp' && kind !== 'relay' && !sawTcpType) return null;
  return {
    foundation,
    component,
    protocol,
    priority,
    address,
    port,
    kind,
    relatedAddress,
    relatedPort,
    tcpType,
    usernameFragment,
    candidate: text,
  };
}

const FIELD_SEPARATOR = '\u001f';

export function encodeCandidateFields(fields: CandidateFields): string {
  return [
    fields.foundation,
    String(fields.component),
    fields.protocol,
    String(fields.priority),
    fields.address,
    String(fields.port),
    fields.kind,
    fields.relatedAddress ?? '',
    fields.relatedPort === null ? '' : String(fields.relatedPort),
    fields.tcpType ?? '',
    fields.usernameFragment ?? '',
    fields.candidate,
  ].join(FIELD_SEPARATOR);
}

export function decodeCandidateFields(data: string): CandidateFields {
  const parts = data.split(FIELD_SEPARATOR);
  const field = (index: number): string => parts[index] ?? '';
  const optional = (value: string): string | null => (value === '' ? null : value);
  const relatedPort = field(8);
  return {
    foundation: field(0),
    component: Number(field(1)) || 1,
    protocol: field(2),
    priority: Number(field(3)) || 0,
    address: field(4),
    port: Number(field(5)) || 0,
    kind: field(6),
    relatedAddress: optional(field(7)),
    relatedPort: relatedPort === '' ? null : Number(relatedPort),
    tcpType: optional(field(9)),
    usernameFragment: optional(field(10)),
    candidate: field(11),
  };
}

// Defines an `on<event>` IDL attribute on a prototype, backed by a listener.
export function defineHandler(proto: object, name: string, eventType: string): void {
  const valueKey = '__zipOn_' + eventType;
  const listenerKey = '__zipOnListener_' + eventType;
  Object.defineProperty(proto, name, {
    get: function (this: unknown) {
      return (this as Record<string, unknown>)[valueKey] ?? null;
    },
    set: function (this: unknown, value: unknown) {
      const record = this as Record<string, unknown>;
      const previous = record[listenerKey];
      if (typeof previous === 'function') {
        (this as EventTarget).removeEventListener(eventType, previous as EventListener);
      }
      if (typeof value === 'function') {
        const listener = function (this: object, event: Event) {
          return (value as (event: Event) => unknown).call(this, event);
        };
        record[valueKey] = value;
        record[listenerKey] = listener;
        (this as EventTarget).addEventListener(eventType, listener as EventListener);
      } else {
        record[valueKey] = null;
        record[listenerKey] = null;
      }
    },
    enumerable: true,
    configurable: true,
  });
}
