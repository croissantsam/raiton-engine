// MIME parsing and codec-name classification for media content types.
//
// Shared by the Media Capabilities configuration rules
// (`src/media_capabilities/config.ts`) and any other page API that reads a
// media content type. This module only parses the string and classifies the
// codec; each caller decides which parameters and codec kinds it accepts.

export type TrackKind = 'audio' | 'video';
export type MediaConfigurationType = 'file' | 'media-source' | 'webrtc' | 'record';

export interface ParsedMediaType {
  /** The lowercased `type/subtype`, without parameters. */
  essence: string;
  parameters: Map<string, string>;
}

// The MIME token grammar of RFC 9110, used for types, subtypes and names.
export const MIME_TOKEN = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

// WebRTC codec MIME types can carry an RFC 7742 format parameter. Other media
// types accept only the `codecs` parameter.
const WEBRTC_PARAMETERS = new Set([
  'codecs',
  'profile-level',
  'profile-id',
  'level-asymmetry-allowed',
  'packetization-mode',
  'max-fps',
  'max-fr',
  'maxplaybackrate',
  'maxaveragebitrate',
  'minptime',
  'ptime',
  'stereo',
  'sprop-stereo',
  'useinbandfec',
  'usedtx',
  'cbr',
]);

const VIDEO_CODEC_NAMES = [
  'vp8',
  'vp9',
  'vp09',
  'av01',
  'avc1',
  'avc3',
  'hev1',
  'hvc1',
  'theora',
  'mp4v',
];

const AUDIO_CODEC_NAMES = [
  'opus',
  'vorbis',
  'mp3',
  'mp4a',
  'aac',
  'flac',
  'pcm',
  'ac-3',
  'ec-3',
  'alac',
  'speex',
];

// Returns the lowercased `type/subtype` of a content type, without parameters.
export function essenceOf(contentType: string): string {
  const pieces = contentType.split(';');
  return (pieces[0] ?? '').trim().toLowerCase();
}

// Parses a MIME type string into its essence and parameters, or returns `null`
// when the string is not a valid MIME type string.
export function parseMediaType(value: string): ParsedMediaType | null {
  const text = value.trim();
  if (text === '') return null;
  const pieces = text.split(';');
  const essence = (pieces[0] ?? '').trim().toLowerCase();
  const slash = essence.indexOf('/');
  if (slash <= 0 || slash !== essence.lastIndexOf('/')) return null;
  if (!MIME_TOKEN.test(essence.slice(0, slash)) || !MIME_TOKEN.test(essence.slice(slash + 1))) {
    return null;
  }
  const parameters = new Map<string, string>();
  for (let index = 1; index < pieces.length; index += 1) {
    const piece = (pieces[index] ?? '').trim();
    if (piece === '') return null;
    const equals = piece.indexOf('=');
    if (equals <= 0) return null;
    const name = piece.slice(0, equals).trim().toLowerCase();
    let raw = piece.slice(equals + 1).trim();
    if (!MIME_TOKEN.test(name)) return null;
    if (raw.startsWith('"')) {
      if (raw.length < 2 || !raw.endsWith('"')) return null;
      raw = raw.slice(1, -1).replace(/\\(.)/g, '$1');
    } else if (!MIME_TOKEN.test(raw)) {
      return null;
    }
    if (parameters.has(name)) return null;
    parameters.set(name, raw);
  }
  return { essence, parameters };
}

// Tells whether a codec name is a video or an audio codec, or `null` when it
// is unknown.
export function codecKind(codec: string): TrackKind | null {
  const lower = codec.toLowerCase();
  for (const name of VIDEO_CODEC_NAMES) {
    if (lower.startsWith(name)) return 'video';
  }
  for (const name of AUDIO_CODEC_NAMES) {
    if (lower.startsWith(name)) return 'audio';
  }
  return null;
}

// Returns the lowercased essence (`type/subtype`) of a content type, or throws
// `TypeError` when the content type is not valid for `kind` and `type`.
export function validateContentType(
  contentType: string,
  kind: TrackKind,
  type: MediaConfigurationType,
): string {
  const parsed = parseMediaType(contentType);
  if (parsed === null) {
    throw new TypeError(
      "Failed to convert the configuration: 'contentType' is not a valid MIME type string.",
    );
  }
  const slash = parsed.essence.indexOf('/');
  const essenceType = parsed.essence.slice(0, slash);
  if (parsed.parameters.size > 1) {
    throw new TypeError(
      "Failed to convert the configuration: 'contentType' has more than one parameter.",
    );
  }
  for (const name of parsed.parameters.keys()) {
    if (type === 'webrtc') {
      if (!WEBRTC_PARAMETERS.has(name)) {
        throw new TypeError(
          `Failed to convert the configuration: 'contentType' has an unsupported '${name}' parameter.`,
        );
      }
    } else if (name !== 'codecs') {
      throw new TypeError(
        "Failed to convert the configuration: 'contentType' has a parameter other than 'codecs'.",
      );
    }
  }
  if (type === 'webrtc') {
    if (essenceType !== kind) {
      throw new TypeError(
        `Failed to convert the configuration: 'contentType' is not of type ${kind}.`,
      );
    }
    return parsed.essence;
  }
  if ((essenceType === 'audio' || essenceType === 'video') && essenceType !== kind) {
    throw new TypeError(
      `Failed to convert the configuration: 'contentType' is not of type ${kind}.`,
    );
  }
  const codecs = parsed.parameters.get('codecs');
  let codec: string;
  if (codecs !== undefined) {
    const entries = codecs.split(',').map((entry) => entry.trim());
    if (entries.length !== 1 || (entries[0] ?? '') === '') {
      throw new TypeError(
        "Failed to convert the configuration: 'contentType' does not carry a single codec.",
      );
    }
    codec = entries[0] ?? '';
  } else if (parsed.essence === 'audio/mp3' || parsed.essence === 'audio/mpeg') {
    codec = 'mp3';
  } else {
    throw new TypeError(
      "Failed to convert the configuration: 'contentType' implies more than one codec and has no 'codecs' parameter.",
    );
  }
  const implied = codecKind(codec);
  if (implied === null || implied !== kind) {
    throw new TypeError(
      `Failed to convert the configuration: 'contentType' does not carry a ${kind} codec.`,
    );
  }
  return parsed.essence;
}
