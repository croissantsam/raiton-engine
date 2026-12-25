// Configuration conversions and validation for the Media Capabilities API.
//
// The rules follow the dictionary conversions of WebIDL and the Media
// Capabilities checks: required members throw `TypeError` when missing, enums
// reject unknown values, `framerate` must be finite and positive, a content
// type carries at most one parameter and a single codec that matches its track
// type, and members that the spec allows for only some types are rejected on
// the other types.

import { essenceOf, validateContentType } from '../shared/media-content-type';

export { essenceOf };

export type DecodingType = 'file' | 'media-source' | 'webrtc';
export type EncodingType = 'record' | 'webrtc';
export type MediaKeysRequirement = 'optional' | 'required' | 'not-allowed';

export interface VideoConfiguration {
  contentType: string;
  width: number;
  height: number;
  bitrate: number;
  framerate: number;
  hasAlphaChannel: boolean;
  spatialScalability: boolean;
  hdrMetadataType: string | null;
  colorGamut: string | null;
  transferFunction: string | null;
  scalabilityMode: string | null;
}

export interface AudioConfiguration {
  contentType: string;
  channels: string;
  bitrate: number;
  samplerate: number;
  spatialRendering: boolean;
}

export interface KeySystemTrackConfiguration {
  robustness: string;
  encryptionScheme: string | null;
}

export interface KeySystemConfiguration {
  keySystem: string;
  initDataType: string;
  distinctiveIdentifier: MediaKeysRequirement;
  persistentState: MediaKeysRequirement;
  sessionTypes: string[];
  audio: KeySystemTrackConfiguration | null;
  video: KeySystemTrackConfiguration | null;
}

export interface DecodingConfiguration {
  type: DecodingType;
  video: VideoConfiguration | null;
  audio: AudioConfiguration | null;
  keySystemConfiguration: KeySystemConfiguration | null;
}

export interface EncodingConfiguration {
  type: EncodingType;
  video: VideoConfiguration | null;
  audio: AudioConfiguration | null;
}

const DECODING_TYPES = new Set(['file', 'media-source', 'webrtc']);
const ENCODING_TYPES = new Set(['record', 'webrtc']);
const HDR_METADATA_TYPES = new Set(['smpteSt2086', 'smpteSt2094-10', 'smpteSt2094-40']);
const COLOR_GAMUTS = new Set(['srgb', 'p3', 'rec2020']);
const TRANSFER_FUNCTIONS = new Set(['srgb', 'pq', 'hlg']);
const MEDIA_KEYS_REQUIREMENTS = new Set(['optional', 'required', 'not-allowed']);
const SESSION_TYPES = new Set(['temporary', 'persistent-license']);

function toDictionary(value: unknown, member: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object') {
    throw new TypeError(`Failed to convert the '${member}' member: the value is not a dictionary.`);
  }
  return value as Record<string, unknown>;
}

function requiredString(dict: Record<string, unknown>, name: string): string {
  const value = dict[name];
  if (value === undefined) {
    throw new TypeError(
      `Failed to convert the configuration: the required '${name}' member is missing.`,
    );
  }
  return String(value);
}

function requiredNumber(
  dict: Record<string, unknown>,
  name: string,
  convert: (value: number) => number,
): number {
  const value = dict[name];
  if (value === undefined) {
    throw new TypeError(
      `Failed to convert the configuration: the required '${name}' member is missing.`,
    );
  }
  return convert(toDouble(value, name));
}

function toDouble(value: unknown, member: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new TypeError(
      `Failed to convert the '${member}' member: the value is not a finite number.`,
    );
  }
  return number;
}

function toUnsigned(value: unknown, maximum: number, member: string): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || Math.floor(number) !== number || number > maximum) {
    throw new TypeError(
      `Failed to convert the '${member}' member: the value is not an unsigned integer in range.`,
    );
  }
  return number;
}

function toEnum(value: unknown, allowed: Set<string>, member: string): string {
  const text = String(value);
  if (!allowed.has(text)) {
    throw new TypeError(
      `Failed to convert the '${member}' member: '${text}' is not a valid value.`,
    );
  }
  return text;
}

function optionalString(dict: Record<string, unknown>, name: string): string | null {
  const value = dict[name];
  if (value === undefined) return null;
  return String(value);
}

export function convertVideo(value: unknown): VideoConfiguration {
  const dict = toDictionary(value, 'video');
  const contentType = requiredString(dict, 'contentType');
  const width = requiredNumber(dict, 'width', (number) => toUnsigned(number, 0xffffffff, 'width'));
  const height = requiredNumber(dict, 'height', (number) =>
    toUnsigned(number, 0xffffffff, 'height'),
  );
  const bitrate = requiredNumber(dict, 'bitrate', (number) =>
    toUnsigned(number, Number.MAX_SAFE_INTEGER, 'bitrate'),
  );
  const framerate = requiredNumber(dict, 'framerate', (number) => number);
  if (!Number.isFinite(framerate) || framerate <= 0) {
    throw new TypeError(
      "Failed to convert the 'framerate' member: the value must be a finite positive number.",
    );
  }
  const hdr = dict['hdrMetadataType'];
  const gamut = dict['colorGamut'];
  const transfer = dict['transferFunction'];
  const scalability = dict['scalabilityMode'];
  return {
    contentType,
    width,
    height,
    bitrate,
    framerate,
    hasAlphaChannel:
      dict['hasAlphaChannel'] === undefined ? false : Boolean(dict['hasAlphaChannel']),
    spatialScalability:
      dict['spatialScalability'] === undefined ? false : Boolean(dict['spatialScalability']),
    hdrMetadataType: hdr === undefined ? null : toEnum(hdr, HDR_METADATA_TYPES, 'hdrMetadataType'),
    colorGamut: gamut === undefined ? null : toEnum(gamut, COLOR_GAMUTS, 'colorGamut'),
    transferFunction:
      transfer === undefined ? null : toEnum(transfer, TRANSFER_FUNCTIONS, 'transferFunction'),
    scalabilityMode: scalability === undefined ? null : String(scalability),
  };
}

export function convertAudio(value: unknown): AudioConfiguration {
  const dict = toDictionary(value, 'audio');
  return {
    contentType: requiredString(dict, 'contentType'),
    channels: optionalString(dict, 'channels') ?? '',
    bitrate:
      dict['bitrate'] === undefined
        ? 0
        : toUnsigned(dict['bitrate'], Number.MAX_SAFE_INTEGER, 'bitrate'),
    samplerate:
      dict['samplerate'] === undefined
        ? 0
        : toUnsigned(dict['samplerate'], 0xffffffff, 'samplerate'),
    spatialRendering:
      dict['spatialRendering'] === undefined ? false : Boolean(dict['spatialRendering']),
  };
}

function convertKeySystemTrack(value: unknown, member: string): KeySystemTrackConfiguration {
  const dict = toDictionary(value, member);
  const robustness = dict['robustness'];
  const scheme = dict['encryptionScheme'];
  return {
    robustness: robustness === undefined ? '' : String(robustness),
    encryptionScheme: scheme === undefined || scheme === null ? null : String(scheme),
  };
}

export function convertKeySystemConfiguration(value: unknown): KeySystemConfiguration {
  const dict = toDictionary(value, 'keySystemConfiguration');
  const keySystem = requiredString(dict, 'keySystem');
  const initDataType = dict['initDataType'];
  const distinctive = dict['distinctiveIdentifier'];
  const persistent = dict['persistentState'];
  const sessionTypesValue = dict['sessionTypes'];
  let sessionTypes: string[] = [];
  if (sessionTypesValue !== undefined) {
    if (typeof sessionTypesValue !== 'object' || sessionTypesValue === null) {
      throw new TypeError(
        "Failed to convert the 'sessionTypes' member: the value is not a sequence.",
      );
    }
    const iterator = (sessionTypesValue as { [Symbol.iterator]?: unknown })[Symbol.iterator];
    if (typeof iterator !== 'function') {
      throw new TypeError(
        "Failed to convert the 'sessionTypes' member: the value is not a sequence.",
      );
    }
    sessionTypes = [];
    for (const entry of sessionTypesValue as Iterable<unknown>) {
      sessionTypes.push(toEnum(entry, SESSION_TYPES, 'sessionTypes'));
    }
  }
  return {
    keySystem,
    initDataType: initDataType === undefined ? '' : String(initDataType),
    distinctiveIdentifier:
      distinctive === undefined
        ? 'optional'
        : (toEnum(
            distinctive,
            MEDIA_KEYS_REQUIREMENTS,
            'distinctiveIdentifier',
          ) as MediaKeysRequirement),
    persistentState:
      persistent === undefined
        ? 'optional'
        : (toEnum(persistent, MEDIA_KEYS_REQUIREMENTS, 'persistentState') as MediaKeysRequirement),
    sessionTypes,
    audio: dict['audio'] === undefined ? null : convertKeySystemTrack(dict['audio'], 'audio'),
    video: dict['video'] === undefined ? null : convertKeySystemTrack(dict['video'], 'video'),
  };
}

function validateVideo(config: VideoConfiguration, type: DecodingType | EncodingType): void {
  const isWebrtc = type === 'webrtc';
  const isRecord = type === 'record';
  if (isWebrtc || isRecord) {
    if (
      config.hdrMetadataType !== null ||
      config.colorGamut !== null ||
      config.transferFunction !== null
    ) {
      throw new TypeError(
        'Failed to convert the configuration: HDR and color members are not valid for this type.',
      );
    }
  }
  if (isRecord && config.scalabilityMode !== null) {
    throw new TypeError(
      "Failed to convert the configuration: 'scalabilityMode' is not valid for type 'record'.",
    );
  }
  validateContentType(config.contentType, 'video', type);
}

function validateAudio(config: AudioConfiguration, type: DecodingType | EncodingType): void {
  validateContentType(config.contentType, 'audio', type);
}

export function convertDecoding(configuration: unknown): DecodingConfiguration {
  const dict = toDictionary(configuration, 'configuration');
  const rawType = dict['type'];
  if (rawType === undefined) {
    throw new TypeError(
      "Failed to convert the configuration: the required 'type' member is missing.",
    );
  }
  const type = toEnum(rawType, DECODING_TYPES, 'type') as DecodingType;
  const video = dict['video'] === undefined ? null : convertVideo(dict['video']);
  const audio = dict['audio'] === undefined ? null : convertAudio(dict['audio']);
  if (video === null && audio === null) {
    throw new TypeError(
      "Failed to convert the configuration: the configuration has no 'audio' or 'video' member.",
    );
  }
  let keySystemConfiguration: KeySystemConfiguration | null = null;
  if (dict['keySystemConfiguration'] !== undefined) {
    if (type === 'webrtc') {
      throw new TypeError(
        "Failed to convert the configuration: 'keySystemConfiguration' is not valid for type 'webrtc'.",
      );
    }
    keySystemConfiguration = convertKeySystemConfiguration(dict['keySystemConfiguration']);
  }
  if (video !== null) validateVideo(video, type);
  if (audio !== null) validateAudio(audio, type);
  if (keySystemConfiguration !== null) {
    if (keySystemConfiguration.video !== null && video === null) {
      throw new TypeError(
        'Failed to convert the configuration: a key system video track needs a video configuration.',
      );
    }
    if (keySystemConfiguration.audio !== null && audio === null) {
      throw new TypeError(
        'Failed to convert the configuration: a key system audio track needs an audio configuration.',
      );
    }
  }
  return { type, video, audio, keySystemConfiguration };
}

export function convertEncoding(configuration: unknown): EncodingConfiguration {
  const dict = toDictionary(configuration, 'configuration');
  const rawType = dict['type'];
  if (rawType === undefined) {
    throw new TypeError(
      "Failed to convert the configuration: the required 'type' member is missing.",
    );
  }
  const type = toEnum(rawType, ENCODING_TYPES, 'type') as EncodingType;
  const video = dict['video'] === undefined ? null : convertVideo(dict['video']);
  const audio = dict['audio'] === undefined ? null : convertAudio(dict['audio']);
  if (video === null && audio === null) {
    throw new TypeError(
      "Failed to convert the configuration: the configuration has no 'audio' or 'video' member.",
    );
  }
  if (video !== null) validateVideo(video, type);
  if (audio !== null) validateAudio(audio, type);
  return { type, video, audio };
}
