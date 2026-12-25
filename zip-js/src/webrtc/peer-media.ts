// Loopback session, remote media and data-channel delivery of
// RTCPeerConnection.
import { createDataChannel, RTCDataChannelEvent } from './datachannel';
import { LoopbackMediaSession } from './media';
import {
  adaptEncodingToCodec,
  defaultEncoding,
  RTCRtpReceiver,
  RTCRtpSender,
  RTCRtpTransceiver,
} from './rtp';
import { parseMediaLines, parseOfferMedia } from './sdp';
import { domError, ensureMediaGlobals } from './support';
import type { RTCPeerConnection } from './peer';

// The loopback peer registry pairs the two ends of one private SDP session so
// the receiving end can read the sender's live track and parameters in
// `getStats()`. The entry is dropped as soon as both ends are linked.
const PEERS_BY_SESSION = new Map<string, RTCPeerConnection[]>();

// Links the two ends of one loopback SDP session. The first end registers
// when it creates an offer, the second when it applies that offer, so the
// entry can be dropped at once.
export function registerSession(peer: RTCPeerConnection, session: string): void {
  if (peer.__remotePeer !== null) return;
  const peers = PEERS_BY_SESSION.get(session);
  if (peers === undefined) {
    PEERS_BY_SESSION.set(session, [peer]);
    return;
  }
  const other = peers.find((candidate) => candidate !== peer);
  if (other === undefined) return;
  peer.__remotePeer = other;
  other.__remotePeer = peer;
  peer.__syncRemoteCertificates();
  other.__syncRemoteCertificates();
  PEERS_BY_SESSION.delete(session);
}

export function dropSession(peer: RTCPeerConnection): void {
  const peers = PEERS_BY_SESSION.get(peer.__sessionId);
  if (peers !== undefined) {
    const rest = peers.filter((candidate) => candidate !== peer);
    if (rest.length === 0) {
      PEERS_BY_SESSION.delete(peer.__sessionId);
    } else {
      PEERS_BY_SESSION.set(peer.__sessionId, rest);
    }
  }
}

function directionOf(sdp: string, mid: string): string | null {
  const entry = parseMediaLines(sdp).find((line) => line.mid === mid);
  if (entry === undefined || entry.direction === '') return null;
  return entry.direction;
}

// A loopback peer with both descriptions applied is connected, unless the
// selected policy or a missing candidate set makes the transport fail.
export function becomeConnected(peer: RTCPeerConnection): void {
  if (
    peer.signalingState !== 'stable' ||
    peer.localDescription === null ||
    peer.remoteDescription === null
  ) {
    return;
  }
  if (peer.connectionState === 'closed') return;
  if (peer.__config.iceTransportPolicy === 'relay' || peer.__noRemoteCandidates) {
    peer.connectionState = 'failed';
    peer.iceConnectionState = 'failed';
    peer.iceGatheringState = 'complete';
    void Promise.resolve().then(() => {
      if (peer.signalingState === 'closed') return;
      peer.dispatchEvent(new Event('iceconnectionstatechange'));
      peer.dispatchEvent(new Event('connectionstatechange'));
    });
    return;
  }
  peer.connectionState = 'connected';
  peer.iceConnectionState = 'connected';
  peer.iceGatheringState = 'complete';
  peer.__connectTransports();
  pairDataChannels(peer);
  for (const transceiver of peer.__transceivers) {
    const localDir =
      transceiver.mid === null ? null : directionOf(peer.localDescription.sdp, transceiver.mid);
    const remoteDir =
      transceiver.mid === null ? null : directionOf(peer.remoteDescription.sdp, transceiver.mid);
    if (localDir !== null && remoteDir !== null) {
      const send =
        (localDir === 'sendrecv' || localDir === 'sendonly') &&
        (remoteDir === 'sendrecv' || remoteDir === 'recvonly');
      const recv =
        (localDir === 'sendrecv' || localDir === 'recvonly') &&
        (remoteDir === 'sendrecv' || remoteDir === 'sendonly');
      transceiver.currentDirection =
        send && recv ? 'sendrecv' : send ? 'sendonly' : recv ? 'recvonly' : 'inactive';
      if (send) transceiver.__everSent = true;
    } else if (transceiver.currentDirection === null) {
      transceiver.currentDirection = transceiver.direction;
      if (transceiver.direction === 'sendrecv' || transceiver.direction === 'sendonly') {
        transceiver.__everSent = true;
      }
    }
  }
  void Promise.resolve().then(() => {
    if (peer.signalingState === 'closed') return;
    peer.dispatchEvent(new Event('icegatheringstatechange'));
    peer.dispatchEvent(new Event('iceconnectionstatechange'));
    peer.dispatchEvent(new Event('connectionstatechange'));
  });
}

export function videoSender(peer: RTCPeerConnection): RTCRtpSender | null {
  for (const transceiver of peer.__transceivers) {
    const track = transceiver.sender.__track;
    if (track !== null && track.kind === 'video') return transceiver.sender;
  }
  return null;
}

// The virtual inbound report of the negotiated loopback video stream. The
// sender's live track and parameters drive the reported profile.
export async function getStatsFor(
  peer: RTCPeerConnection,
): Promise<Map<string, Record<string, unknown>>> {
  if (peer.signalingState === 'closed') {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'getStats' on 'RTCPeerConnection': the connection is closed.",
    );
  }
  if (peer.__mediaSession === null) {
    peer.__mediaSession = new LoopbackMediaSession(() => {
      const remote = peer.__remotePeer;
      return remote === null ? null : videoSender(remote);
    });
  }
  return peer.__mediaSession.report();
}

export function removeRemoteTransceivers(peer: RTCPeerConnection, keepMids?: Set<string>): void {
  peer.__transceivers = peer.__transceivers.filter(
    (entry) =>
      !entry.__remoteCreated ||
      (keepMids !== undefined && entry.mid !== null && keepMids.has(entry.mid)),
  );
}

// Creates the remote transceivers of an offer and queues one `track` event
// per media line. The receiver track borrows the sender track's live source
// so the loopback video element draws the sender's frames.
export function acceptRemoteOfferMedia(peer: RTCPeerConnection, sdp: string): void {
  for (const entry of parseOfferMedia(sdp)) {
    const mid = entry.mid;
    let source: { width?: number; height?: number } | null = null;
    if (peer.__remotePeer !== null) {
      const remote = peer.__remotePeer.__transceivers.find((t) => t.mid === mid);
      source = remote?.sender.__track?._source ?? null;
    }
    const direction = entry.direction === '' ? 'sendrecv' : entry.direction;
    let transceiver = peer.__transceivers.find(
      (candidate) => candidate.__remoteCreated && candidate.mid === mid,
    );
    if (transceiver === undefined) {
      transceiver = peer.__transceivers.find(
        (candidate) =>
          !candidate.__remoteCreated &&
          candidate.kind === entry.kind &&
          (candidate.mid === null || candidate.mid === mid),
      );
    }
    if (transceiver !== undefined) {
      transceiver.mid = mid;
      transceiver.__remoteCreated = true;
      if (source !== null) transceiver.receiver.track._source = source;
    } else {
      const sender = new RTCRtpSender(entry.kind, [defaultEncoding()], peer.__cname, null);
      sender.__peer = peer;
      const receiver = new RTCRtpReceiver(entry.kind, source);
      transceiver = new RTCRtpTransceiver(entry.kind, mid, sender, receiver, direction);
      transceiver.__remoteCreated = true;
      peer.__transceivers.push(transceiver);
    }
    const numeric = Number(mid);
    if (Number.isInteger(numeric) && numeric >= peer.__nextMid) {
      peer.__nextMid = numeric + 1;
    }
    const receiver = transceiver.receiver;
    const track = receiver.track;
    const streamsKey = entry.streams.join('\n');
    const sendsToUs = direction !== 'recvonly' && direction !== 'inactive';
    if (!sendsToUs) continue;
    if (transceiver.__trackEventKey === streamsKey) continue;
    transceiver.__trackEventKey = streamsKey;
    ensureMediaGlobals();
    const StreamCtor = (
      globalThis as unknown as {
        MediaStream?: new () => { id: string; addTrack: (track: unknown) => void };
      }
    ).MediaStream;
    const streams: unknown[] = [];
    if (StreamCtor !== undefined) {
      for (const streamId of entry.streams) {
        const stream = new StreamCtor();
        stream.id = streamId;
        stream.addTrack(track);
        streams.push(stream);
      }
    }
    void Promise.resolve().then(() => {
      if (peer.signalingState === 'closed') return;
      const event = new Event('track');
      Object.defineProperty(event, 'track', {
        value: track,
        enumerable: true,
        configurable: true,
      });
      Object.defineProperty(event, 'receiver', {
        value: receiver,
        enumerable: true,
        configurable: true,
      });
      Object.defineProperty(event, 'transceiver', {
        value: transceiver,
        enumerable: true,
        configurable: true,
      });
      Object.defineProperty(event, 'streams', {
        value: streams,
        enumerable: true,
        configurable: true,
      });
      peer.dispatchEvent(event);
    });
  }
}

// Applies the receiver codec preference to the matching remote sender when
// the answer is set. A sender scalability mode the chosen codec cannot do is
// replaced by a mode of that codec.
export function applyCodecPreferences(peer: RTCPeerConnection): void {
  if (peer.__remotePeer === null) return;
  for (const transceiver of peer.__transceivers) {
    if (transceiver.__codecPreferences.length === 0) continue;
    const preferred = transceiver.__codecPreferences[0];
    if (preferred === undefined) continue;
    const remote = peer.__remotePeer.__transceivers.find((t) => t.mid === transceiver.mid);
    if (remote === undefined) continue;
    for (const encoding of remote.sender.__encodings) {
      adaptEncodingToCodec(encoding, preferred);
    }
  }
}

type DataChannel = ReturnType<typeof createDataChannel>;

function idParity(peer: RTCPeerConnection): number {
  const sdp = peer.remoteDescription?.sdp ?? '';
  const match = /a=setup:(\w+)/.exec(sdp);
  if (match !== null && match[1] === 'active') return 1;
  return 0;
}

function ensureChannelIds(
  creator: RTCPeerConnection,
  peer: RTCPeerConnection,
  channel: DataChannel,
  other: DataChannel,
): void {
  if (channel.id !== null && other.id !== null) return;
  const remote = peer.__remotePeer;
  const used = new Set<number>();
  for (const entry of peer.__dataChannels) if (entry.id !== null) used.add(entry.id);
  if (remote !== null)
    for (const entry of remote.__dataChannels) if (entry.id !== null) used.add(entry.id);
  let candidate = idParity(creator);
  while (used.has(candidate)) candidate += 2;
  const recordA = channel as unknown as { id: number | null };
  const recordB = other as unknown as { id: number | null };
  recordA.id = candidate;
  recordB.id = candidate;
}

// Pairs the two ends of every loopback data channel and opens each pair.
export function pairDataChannels(peer: RTCPeerConnection): void {
  const remote = peer.__remotePeer;
  if (remote === null) {
    if (peer.connectionState === 'connected') assignUnpairedIds(peer);
    return;
  }
  for (const side of [peer, remote]) {
    const other = side === peer ? remote : peer;
    for (const channel of side.__dataChannels) {
      if (channel.__paired !== null) continue;
      const candidates = other.__dataChannels.filter(
        (candidate) => candidate !== channel && candidate.__paired === null,
      );
      let match: DataChannel | undefined;
      if (channel.negotiated) {
        match = candidates.find(
          (candidate) => candidate.negotiated && channel.id !== null && candidate.id === channel.id,
        );
      } else if (channel.__local) {
        match =
          candidates.find(
            (candidate) =>
              !candidate.negotiated && !candidate.__local && candidate.label === channel.label,
          ) ??
          candidates.find(
            (candidate) => !candidate.negotiated && candidate.label === channel.label,
          );
      } else {
        match =
          candidates.find(
            (candidate) =>
              !candidate.negotiated && candidate.__local && candidate.label === channel.label,
          ) ??
          candidates.find(
            (candidate) => !candidate.negotiated && candidate.label === channel.label,
          );
      }
      if (match === undefined) continue;
      if (!channel.negotiated) {
        ensureChannelIds(channel.__local ? side : other, side, channel, match);
      }
      channel.__pair(match as DataChannel);
    }
  }
  assignUnpairedIds(peer);
  assignUnpairedIds(remote);
}

function assignUnpairedIds(peer: RTCPeerConnection): void {
  const used = new Set<number>();
  for (const entry of peer.__dataChannels) if (entry.id !== null) used.add(entry.id);
  for (const channel of peer.__dataChannels) {
    if (channel.id !== null || !channel.__local || channel.negotiated) continue;
    let candidate = idParity(peer);
    while (used.has(candidate)) candidate += 2;
    used.add(candidate);
    (channel as unknown as { id: number | null }).id = candidate;
  }
}

// Announces a new local data channel to the connected loopback peer without
// renegotiation when the SCTP association already exists.
export function announceLocalChannel(peer: RTCPeerConnection, channel: DataChannel): void {
  const remote = peer.__remotePeer;
  if (!channel.negotiated && remote !== null && peer.connectionState === 'connected') {
    const config = peer.__channels[peer.__channels.length - 1];
    if (config !== undefined) {
      const remoteChannel = createDataChannel(config);
      remoteChannel.__local = false;
      remoteChannel.__peer = remote;
      remote.__dataChannels.push(remoteChannel);
      setTimeout(() => {
        if (remote.signalingState === 'closed') return;
        remote.dispatchEvent(new RTCDataChannelEvent('datachannel', { channel: remoteChannel }));
      }, 0);
      pairDataChannels(peer);
      pairDataChannels(remote);
      return;
    }
  }
  pairDataChannels(peer);
  void channel;
}

// Delivers the remote channels of the offer once the answer is set, on a
// microtask so the negotiation promise settles first.
export function queueRemoteChannels(peer: RTCPeerConnection): void {
  const pending = peer.__pendingRemoteChannels.splice(0);
  if (pending.length === 0) return;
  if (peer.signalingState === 'closed') return;
  const created: DataChannel[] = [];
  for (const config of pending) {
    const channel = createDataChannel(config);
    channel.__local = false;
    channel.__peer = peer;
    peer.__dataChannels.push(channel);
    created.push(channel);
  }
  for (const channel of created) {
    setTimeout(() => {
      if (peer.signalingState === 'closed') return;
      peer.dispatchEvent(new RTCDataChannelEvent('datachannel', { channel }));
    }, 0);
  }
  pairDataChannels(peer);
  const remote = peer.__remotePeer;
  if (remote !== null) pairDataChannels(remote);
}
