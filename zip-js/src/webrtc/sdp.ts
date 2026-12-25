// The small loopback SDP used by `RTCPeerConnection` between two peers of the
// same realm. It carries only what the minimal peer connection needs: the media
// kinds and mids of the transceivers, the encoding parameters of each sender
// and the data-channel configuration of each channel.
//
// The `a=zip-encoding:` and `a=zip-datachannel:` lines are a private interchange
// format, not the WebRTC SDP attribute syntax. They are deliberately limited to
// this loopback signaling; see `docs/conformance/gaps.md`.

import { channelFromJson, type DataChannelConfig } from './datachannel';
import type { RTCRtpTransceiver } from './rtp';

export type DescriptionType = 'offer' | 'answer' | 'pranswer' | 'rollback';

export interface SessionDescription {
  type: DescriptionType;
  sdp: string;
}

export interface MediaLine {
  kind: string;
  mid: string;
  direction: string;
  streams: string[];
}

const ENCODING_PREFIX = 'a=zip-encoding:';
const DATACHANNEL_PREFIX = 'a=zip-datachannel:';
const IDENTITY_PREFIX = 'a=identity:';
const STREAMS_PREFIX = 'a=zip-streams:';
const SESSION_PREFIX = 'a=zip-session:';

function sessionLines(
  iceUfrag?: string,
  icePwd?: string,
  fingerprints: Array<{ algorithm: string; value: string }> = [],
  origin = '- 1 2 IN IP4 127.0.0.1',
): string[] {
  const lines = ['v=0', `o=${origin}`, 's=-', 't=0 0', 'a=ice-options:trickle'];
  if (iceUfrag !== undefined) lines.push(`a=ice-ufrag:${iceUfrag}`);
  if (icePwd !== undefined) lines.push(`a=ice-pwd:${icePwd}`);
  for (const fingerprint of fingerprints) {
    lines.push(`a=fingerprint:${fingerprint.algorithm} ${fingerprint.value.toUpperCase()}`);
  }
  return lines;
}

// Builds an offer: one media line per transceiver, then one application line
// that lists every data channel created on the peer.
export function serializeOffer(
  channels: DataChannelConfig[],
  transceivers: RTCRtpTransceiver[],
  identity: string | null = null,
  session: string | null = null,
  fingerprints: Array<{ algorithm: string; value: string }> = [],
  iceUfrag?: string,
  icePwd?: string,
): string {
  const lines = sessionLines(iceUfrag, icePwd, fingerprints);
  for (const transceiver of transceivers) {
    lines.push(`m=${transceiver.kind} 9 RTP/AVP 0`);
    lines.push('c=IN IP4 0.0.0.0');
    lines.push(`a=mid:${transceiver.mid}`);
    lines.push(`a=${transceiver.direction}`);
    lines.push('a=rtcp-mux');
    lines.push('a=setup:actpass');
    lines.push(
      `${ENCODING_PREFIX}${encodeURIComponent(JSON.stringify(transceiver.sender.__encodings))}`,
    );
    const streamIds = transceiver.sender.__streams
      .map((stream) => String((stream as { id?: unknown }).id ?? ''))
      .filter((id) => id !== '');
    if (streamIds.length > 0) {
      lines.push(`${STREAMS_PREFIX}${encodeURIComponent(JSON.stringify(streamIds))}`);
    }
    const trackId = String(
      (transceiver.sender.__track as { id?: unknown } | null)?.id ?? `zip-track-${transceiver.mid}`,
    );
    if (streamIds.length > 0) {
      for (const streamId of streamIds) lines.push(`a=msid:${streamId} ${trackId}`);
    } else {
      lines.push(`a=msid:- ${trackId}`);
    }
  }
  if (channels.length > 0) {
    lines.push('m=application 9 UDP/DTLS/SCTP webrtc-datachannel');
    lines.push('c=IN IP4 0.0.0.0');
    lines.push('a=mid:data');
    lines.push('a=setup:actpass');
    lines.push('a=sctp-port:5000');
    lines.push('a=max-message-size:262144');
    for (const channel of channels) {
      lines.push(`${DATACHANNEL_PREFIX}${encodeURIComponent(JSON.stringify(channel))}`);
    }
  }
  if (identity !== null) {
    lines.push(`${IDENTITY_PREFIX}${identity}`);
  }
  if (session !== null) {
    lines.push(`${SESSION_PREFIX}${session}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}

// Computes the answer direction for one media kind from the offer direction
// and whether the local sender has a track.
export function answerDirection(remoteDirection: string, localHasTrack: boolean): string {
  const direction = remoteDirection === '' ? 'sendrecv' : remoteDirection;
  const receives = direction === 'sendrecv' || direction === 'sendonly';
  const sends = localHasTrack && (direction === 'sendrecv' || direction === 'recvonly');
  if (sends && receives) return 'sendrecv';
  if (sends) return 'sendonly';
  if (receives) return 'recvonly';
  return 'inactive';
}

// Builds an answer that mirrors the media lines of the remote offer.
export function serializeAnswer(
  remoteSdp: string,
  identity: string | null = null,
  session: string | null = null,
  transceivers: RTCRtpTransceiver[] = [],
  fingerprints: Array<{ algorithm: string; value: string }> = [],
  iceUfrag?: string,
  icePwd?: string,
): string {
  const lines = sessionLines(iceUfrag, icePwd, fingerprints, '- 2 2 IN IP4 127.0.0.1');
  const offerMedia = parseMediaLines(remoteSdp);
  for (const media of offerMedia) {
    if (media.kind === 'application') {
      lines.push('m=application 9 UDP/DTLS/SCTP webrtc-datachannel');
      lines.push('c=IN IP4 0.0.0.0');
      lines.push(`a=mid:${media.mid}`);
      lines.push('a=setup:active');
      lines.push('a=sctp-port:5000');
      lines.push('a=max-message-size:262144');
    } else {
      const local = transceivers.find((entry) => entry.mid === media.mid);
      const hasTrack = local !== undefined && local.sender.__track !== null;
      const direction = answerDirection(media.direction, hasTrack);
      lines.push(`m=${media.kind} 9 RTP/AVP 0`);
      lines.push('c=IN IP4 0.0.0.0');
      lines.push(`a=mid:${media.mid}`);
      lines.push(`a=${direction}`);
      lines.push('a=rtcp-mux');
      lines.push('a=setup:active');
      if (local !== undefined) {
        lines.push(
          `${ENCODING_PREFIX}${encodeURIComponent(JSON.stringify(local.sender.__encodings))}`,
        );
        const streamIds = local.sender.__streams
          .map((stream) => String((stream as { id?: unknown }).id ?? ''))
          .filter((id) => id !== '');
        if (streamIds.length > 0) {
          lines.push(`${STREAMS_PREFIX}${encodeURIComponent(JSON.stringify(streamIds))}`);
        }
        const trackId = String(
          (local.sender.__track as { id?: unknown } | null)?.id ?? `zip-track-${local.mid}`,
        );
        if (streamIds.length > 0) {
          for (const streamId of streamIds) lines.push(`a=msid:${streamId} ${trackId}`);
        } else {
          lines.push(`a=msid:- ${trackId}`);
        }
      }
    }
  }
  if (identity !== null) {
    lines.push(`${IDENTITY_PREFIX}${identity}`);
  }
  if (session !== null) {
    lines.push(`${SESSION_PREFIX}${session}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function parseSession(sdp: string): string | null {
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith(SESSION_PREFIX)) {
      return line.slice(SESSION_PREFIX.length);
    }
  }
  return null;
}

export function parseMediaLines(sdp: string): MediaLine[] {
  const result: MediaLine[] = [];
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith('m=')) {
      const kind = line.slice(2).split(' ')[0] ?? '';
      result.push({ kind, mid: '', direction: '', streams: [] });
    } else if (line.startsWith('a=mid:')) {
      const last = result[result.length - 1];
      if (last !== undefined && last.mid === '') {
        last.mid = line.slice('a=mid:'.length);
      }
    } else if (line.startsWith(STREAMS_PREFIX)) {
      const last = result[result.length - 1];
      if (last !== undefined) {
        try {
          const parsed = JSON.parse(decodeURIComponent(line.slice(STREAMS_PREFIX.length)));
          if (Array.isArray(parsed)) {
            last.streams = parsed.map((entry) => String(entry));
          }
        } catch {
          // Ignore malformed private stream lines.
        }
      }
    } else if (
      line === 'a=sendrecv' ||
      line === 'a=sendonly' ||
      line === 'a=recvonly' ||
      line === 'a=inactive'
    ) {
      const last = result[result.length - 1];
      if (last !== undefined && last.direction === '') {
        last.direction = line.slice(2);
      }
    }
  }
  return result;
}

// Reports whether a media section of an RTP kind has no `a=rtcp-mux` line.
export function lacksRtcpMux(sdp: string): boolean {
  let kind = '';
  let hasMux = false;
  let sections = 0;
  const lines = sdp.split(/\r?\n/);
  for (const line of lines) {
    if (line.startsWith('m=')) {
      if (sections > 0 && kind !== 'application' && kind !== '' && !hasMux) return true;
      kind = line.slice(2).split(' ')[0] ?? '';
      hasMux = false;
      sections += 1;
    } else if (line === 'a=rtcp-mux') {
      hasMux = true;
    }
  }
  if (sections > 0 && kind !== 'application' && kind !== '' && !hasMux) return true;
  return false;
}

const LOCAL_CANDIDATE = 'a=candidate:1 1 udp 2122260223 127.0.0.1 9 typ host';

// Adds local host candidate lines to the media sections of a local
// description according to the connection's bundle policy.
export function addLocalCandidates(sdp: string, bundlePolicy: string): string {
  const lines = sdp.split('\r\n');
  const output: string[] = [];
  let section = -1;
  let sectionKind = '';
  const seenKinds = new Set<string>();
  const selected: boolean[] = [];
  for (let index = 0; index <= lines.length; index += 1) {
    const line = lines[index];
    if (index === lines.length || line === undefined) break;
    if (line.startsWith('m=')) {
      section += 1;
      sectionKind = line.slice(2).split(' ')[0] ?? '';
      let want = false;
      if (bundlePolicy === 'max-bundle') want = section === 0;
      else if (bundlePolicy === 'max-compat') want = true;
      else {
        want = !seenKinds.has(sectionKind);
        seenKinds.add(sectionKind);
      }
      selected[section] = want;
      output.push(line);
      continue;
    }
    if (section >= 0 && (index + 1 >= lines.length || (lines[index + 1] ?? '').startsWith('m='))) {
      if (selected[section] === true) output.push(LOCAL_CANDIDATE);
    }
    output.push(line);
  }
  return output.join('\r\n');
}

/// Returns the base64 identity assertion of an `a=identity:` line, if any.
export function parseIdentity(sdp: string): string | null {
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith(IDENTITY_PREFIX)) {
      return line.slice(IDENTITY_PREFIX.length);
    }
  }
  return null;
}

/// Returns the contents an identity assertion covers. The private loopback
/// SDP carries no `a=fingerprint` lines, so the contents are an empty string
/// on both sides of the exchange.
export function contentsOf(sdp: string): string {
  void sdp;
  return '';
}

export interface MediaEntry {
  kind: string;
  mid: string;
  direction: string;
  encodings: unknown;
  streams: string[];
}

// Parses one media description of an offer, including its `a=zip-encoding:`
// line. Data-channel lines are skipped: the channel parser owns those.
export function parseOfferMedia(sdp: string): MediaEntry[] {
  const result: MediaEntry[] = [];
  let current: MediaEntry | null = null;
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith('m=')) {
      const kind = line.slice(2).split(' ')[0] ?? '';
      current = { kind, mid: '', direction: '', encodings: null, streams: [] };
      result.push(current);
    } else if (current !== null && line.startsWith('a=mid:')) {
      current.mid = line.slice('a=mid:'.length);
    } else if (current !== null && line.startsWith(ENCODING_PREFIX)) {
      try {
        current.encodings = JSON.parse(decodeURIComponent(line.slice(ENCODING_PREFIX.length)));
      } catch {
        current.encodings = null;
      }
    } else if (current !== null && line.startsWith(STREAMS_PREFIX)) {
      try {
        const parsed = JSON.parse(decodeURIComponent(line.slice(STREAMS_PREFIX.length)));
        if (Array.isArray(parsed)) current.streams = parsed.map((entry) => String(entry));
      } catch {
        current.streams = [];
      }
    } else if (
      current !== null &&
      (line === 'a=sendrecv' ||
        line === 'a=sendonly' ||
        line === 'a=recvonly' ||
        line === 'a=inactive')
    ) {
      current.direction = line.slice(2);
    }
  }
  return result.filter((entry) => entry.kind === 'audio' || entry.kind === 'video');
}

export function parseChannels(sdp: string): DataChannelConfig[] {
  const channels: DataChannelConfig[] = [];
  for (const line of sdp.split(/\r?\n/)) {
    if (!line.startsWith(DATACHANNEL_PREFIX)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(decodeURIComponent(line.slice(DATACHANNEL_PREFIX.length)));
    } catch {
      continue;
    }
    const channel = channelFromJson(parsed);
    if (channel !== null) channels.push(channel);
  }
  return channels;
}
