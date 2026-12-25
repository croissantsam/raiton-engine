// The answers of `MediaCapabilities.decodingInfo` and `encodingInfo`.
//
// The engine has no media decode stack and no hardware query, so the
// capability answers are fixed and documented:
// - `file` and `media-source` configurations are supported, smooth and not
//   power efficient, unless a video requests an HDR or color setting that the
//   codec string does not imply;
// - `webrtc` configurations are supported exactly for the codecs of the shared
//   WebRTC codec list (`shared/webrtc-codecs.ts`), and unsupported for a
//   container content type;
// - the only supported key system is `org.w3.clearkey`, with no actual
//   decryption; an unknown key system or an unknown encryption scheme reports
//   the configuration as unsupported with no key system access.
// A key system configuration needs a secure context and rejects with a
// `SecurityError` elsewhere.

import { isScalabilityModeSupported, isWebrtcCodec } from '../shared/webrtc-codecs';
import type {
  AudioConfiguration,
  DecodingConfiguration,
  EncodingConfiguration,
  KeySystemConfiguration,
  VideoConfiguration,
} from './config';
import { essenceOf } from './config';

export interface CapabilitiesInfo {
  supported: boolean;
  smooth: boolean;
  powerEfficient: boolean;
}

export interface KeySystemAccess {
  keySystem: string;
  getConfiguration(): Record<string, unknown>;
}

const ENCRYPTION_SCHEMES = new Set(['cenc', 'cbcs', 'cbcs-1-9']);
const CLEAR_KEY_SYSTEM = 'org.w3.clearkey';

function unsupported(): CapabilitiesInfo {
  return { supported: false, smooth: false, powerEfficient: false };
}

function supported(): CapabilitiesInfo {
  return { supported: true, smooth: true, powerEfficient: false };
}

function hasDynamicRange(video: VideoConfiguration): boolean {
  return (
    video.hdrMetadataType !== null || video.colorGamut !== null || video.transferFunction !== null
  );
}

// Reads the primaries and transfer function that the VP9 codec string implies;
// a VP9 codec string without the color fields implies BT.709 (1, 1).
function vp9Color(contentType: string): { primaries: number; transfer: number } | null {
  const match = /codecs\s*=\s*"?([^",;\s]+)/i.exec(contentType);
  const codec = match?.[1]?.toLowerCase();
  if (codec === undefined) return null;
  if (codec.startsWith('vp09')) {
    const parts = codec.split('.');
    const primaries = parts.length > 4 ? Number(parts[4]) : 1;
    const transfer = parts.length > 5 ? Number(parts[5]) : 1;
    if (!Number.isFinite(primaries) || !Number.isFinite(transfer)) return null;
    return { primaries, transfer };
  }
  if (codec === 'vp9' || codec.startsWith('vp9.')) {
    return { primaries: 1, transfer: 1 };
  }
  return null;
}

function dynamicRangeMatches(video: VideoConfiguration): boolean {
  const color = vp9Color(video.contentType);
  if (color === null) return false;
  if (video.colorGamut !== null) {
    const expected = video.colorGamut === 'srgb' ? 1 : video.colorGamut === 'p3' ? 12 : 9;
    if (color.primaries !== expected) return false;
  }
  if (video.transferFunction !== null) {
    const expected =
      video.transferFunction === 'srgb' ? 1 : video.transferFunction === 'pq' ? 16 : 18;
    if (color.transfer !== expected) return false;
  }
  if (video.hdrMetadataType !== null && color.transfer !== 16 && color.transfer !== 18) {
    return false;
  }
  return true;
}

function fileCapabilities(config: DecodingConfiguration | EncodingConfiguration): CapabilitiesInfo {
  if (
    config.video !== null &&
    hasDynamicRange(config.video) &&
    !dynamicRangeMatches(config.video)
  ) {
    return unsupported();
  }
  return supported();
}

function webrtcCapabilities(
  config: DecodingConfiguration | EncodingConfiguration,
): CapabilitiesInfo {
  if (config.video !== null && !isWebrtcCodec('video', essenceOf(config.video.contentType))) {
    return unsupported();
  }
  if (
    config.video !== null &&
    config.video.scalabilityMode !== null &&
    !isScalabilityModeSupported(config.video.contentType, config.video.scalabilityMode)
  ) {
    return unsupported();
  }
  if (config.audio !== null && !isWebrtcCodec('audio', essenceOf(config.audio.contentType))) {
    return unsupported();
  }
  return supported();
}

function capabilitiesFor(config: DecodingConfiguration | EncodingConfiguration): CapabilitiesInfo {
  if (config.type === 'webrtc') return webrtcCapabilities(config);
  return fileCapabilities(config);
}

function keySystemAllowed(keySystem: KeySystemConfiguration): boolean {
  if (keySystem.keySystem !== CLEAR_KEY_SYSTEM) return false;
  for (const track of [keySystem.audio, keySystem.video]) {
    if (track === null) continue;
    if (track.encryptionScheme !== null && !ENCRYPTION_SCHEMES.has(track.encryptionScheme)) {
      return false;
    }
  }
  return true;
}

function createKeySystemAccess(
  config: DecodingConfiguration,
  keySystem: KeySystemConfiguration,
): KeySystemAccess {
  return {
    keySystem: keySystem.keySystem,
    getConfiguration(): Record<string, unknown> {
      const audioCapabilities: Record<string, unknown>[] = [];
      const videoCapabilities: Record<string, unknown>[] = [];
      const audio = config.audio;
      const video = config.video;
      if (keySystem.audio !== null && audio !== null) {
        audioCapabilities.push({
          contentType: audio.contentType,
          robustness: keySystem.audio.robustness,
          encryptionScheme: keySystem.audio.encryptionScheme,
        });
      }
      if (keySystem.video !== null && video !== null) {
        videoCapabilities.push({
          contentType: video.contentType,
          robustness: keySystem.video.robustness,
          encryptionScheme: keySystem.video.encryptionScheme,
        });
      }
      return {
        keySystem: keySystem.keySystem,
        initDataTypes: keySystem.initDataType === '' ? [] : [keySystem.initDataType],
        distinctiveIdentifier: keySystem.distinctiveIdentifier,
        persistentState: keySystem.persistentState,
        sessionTypes: keySystem.sessionTypes.slice(),
        audioCapabilities,
        videoCapabilities,
      };
    },
  };
}

function copyAudio(audio: AudioConfiguration): Record<string, unknown> {
  return {
    contentType: audio.contentType,
    channels: audio.channels,
    bitrate: audio.bitrate,
    samplerate: audio.samplerate,
    spatialRendering: audio.spatialRendering,
  };
}

function copyVideo(video: VideoConfiguration): Record<string, unknown> {
  const copy: Record<string, unknown> = {
    contentType: video.contentType,
    width: video.width,
    height: video.height,
    bitrate: video.bitrate,
    framerate: video.framerate,
    hasAlphaChannel: video.hasAlphaChannel,
    spatialScalability: video.spatialScalability,
  };
  if (video.hdrMetadataType !== null) copy['hdrMetadataType'] = video.hdrMetadataType;
  if (video.colorGamut !== null) copy['colorGamut'] = video.colorGamut;
  if (video.transferFunction !== null) copy['transferFunction'] = video.transferFunction;
  if (video.scalabilityMode !== null) copy['scalabilityMode'] = video.scalabilityMode;
  return copy;
}

function decodingConfiguration(config: DecodingConfiguration): Record<string, unknown> {
  const copy: Record<string, unknown> = { type: config.type };
  if (config.video !== null) copy['video'] = copyVideo(config.video);
  if (config.audio !== null) copy['audio'] = copyAudio(config.audio);
  if (config.keySystemConfiguration !== null) {
    const keySystem = config.keySystemConfiguration;
    copy['keySystemConfiguration'] = {
      keySystem: keySystem.keySystem,
      initDataType: keySystem.initDataType,
      distinctiveIdentifier: keySystem.distinctiveIdentifier,
      persistentState: keySystem.persistentState,
      sessionTypes: keySystem.sessionTypes.slice(),
    };
  }
  return copy;
}

// Answers one `decodingInfo` call. Throws a `SecurityError` when a key system
// configuration is requested outside a secure context.
export function decodingAnswer(config: DecodingConfiguration): Record<string, unknown> {
  const keySystem = config.keySystemConfiguration;
  if (keySystem !== null) {
    const secure =
      (globalThis as unknown as { isSecureContext?: unknown }).isSecureContext === true;
    if (!secure) {
      throw new DOMException(
        "Failed to execute 'decodingInfo': a key system configuration needs a secure context.",
        'SecurityError',
      );
    }
  }
  let info = capabilitiesFor(config);
  let access: KeySystemAccess | null = null;
  if (keySystem !== null) {
    if (info.supported && keySystemAllowed(keySystem)) {
      access = createKeySystemAccess(config, keySystem);
    } else {
      info = unsupported();
    }
  }
  return {
    supported: info.supported,
    smooth: info.smooth,
    powerEfficient: info.powerEfficient,
    keySystemAccess: access,
    configuration: decodingConfiguration(config),
  };
}

// Answers one `encodingInfo` call.
export function encodingAnswer(config: EncodingConfiguration): Record<string, unknown> {
  const info = capabilitiesFor(config);
  const configuration: Record<string, unknown> = { type: config.type };
  if (config.video !== null) configuration['video'] = copyVideo(config.video);
  if (config.audio !== null) configuration['audio'] = copyAudio(config.audio);
  return {
    supported: info.supported,
    smooth: info.smooth,
    powerEfficient: info.powerEfficient,
    configuration,
  };
}
