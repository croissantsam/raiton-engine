// Offer/answer signaling methods of RTCPeerConnection.
import {
  encodeAssertionResult,
  failureFromThrown,
  operationError,
  RTCError,
  IdentityFailure,
} from './identity';
import {
  addLocalCandidates,
  contentsOf,
  lacksRtcpMux,
  parseChannels,
  parseIdentity,
  parseSession,
  serializeAnswer,
  serializeOffer,
  type SessionDescription,
} from './sdp';
import { domError } from './support';
import { readDescription } from './peer-helpers';
import { certificateFingerprints } from './certificate';
import type { RTCPeerConnection } from './peer';
import { removeRemoteTransceivers } from './peer-media';

export function validateSdp(sdp: string): void {
  if (typeof sdp !== 'string' || !/^v=0(\r?\n|$)/.test(sdp)) {
    const lines = typeof sdp === 'string' ? sdp.split(/\r?\n/) : [''];
    throw sdpSyntaxError(lines.length, 'Invalid SDP syntax');
  }
  const seenMsids = new Set<string>();
  let lineNumber = 0;
  for (const line of sdp.split(/\r?\n/)) {
    lineNumber += 1;
    if (line.startsWith('a=msid:')) {
      if (seenMsids.has(line)) {
        throw domError('OperationError', 'Duplicate msid in media section');
      }
      seenMsids.add(line);
    }
  }
}

function parseMaxMessageSize(sdp: string): number | null {
  const match = /a=max-message-size:(\d+)/.exec(sdp);
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

function sdpSyntaxError(line: number, message: string): Error {
  const error = new RTCError('sdp-syntax-error', message) as unknown as Record<string, unknown>;
  try {
    Object.defineProperty(error, 'name', {
      value: 'OperationError',
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } catch {
    // Keep the DOMException name if it cannot be replaced.
  }
  error['sdpLineNumber'] = line;
  return error as unknown as Error;
}

function localFingerprints(peer: RTCPeerConnection): Array<{ algorithm: string; value: string }> {
  const certificates =
    peer.__config.certificates.length > 0
      ? peer.__config.certificates
      : [peer.__defaultCertificate];
  return certificates.flatMap((certificate) => certificateFingerprints(certificate));
}

// Reports whether an incoming description violates the rtcp-mux policy.
function checkRtcpMux(peer: RTCPeerConnection, sdp: string, operation: string): void {
  if (peer.__config.rtcpMuxPolicy !== 'require') return;
  if (lacksRtcpMux(sdp)) {
    throw domError(
      'InvalidAccessError',
      `Failed to execute '${operation}' on 'RTCPeerConnection': the SDP has no rtcp-mux.`,
    );
  }
}

// Runs the local ICE gathering for a loopback connection: the state changes to
// gathering and then complete, and the local description gains candidate lines
// for the media sections selected by the bundle policy.
function startIceGathering(peer: RTCPeerConnection): void {
  if (peer.signalingState === 'closed') return;
  peer.iceGatheringState = 'gathering';
  peer.dispatchEvent(new Event('icegatheringstatechange'));
  const relay = peer.__config.iceTransportPolicy === 'relay';
  void Promise.resolve().then(() => {
    if (peer.signalingState === 'closed') return;
    if (!relay) {
      const description = peer.localDescription;
      if (description !== null) {
        const updated: SessionDescription = {
          type: description.type,
          sdp: addLocalCandidates(description.sdp, peer.__config.bundlePolicy),
        };
        peer.localDescription = updated;
        if (peer.__pendingLocalDescription === description) {
          peer.__pendingLocalDescription = updated;
        }
        if (peer.__currentLocalDescription === description) {
          peer.__currentLocalDescription = updated;
        }
      }
    }
    peer.iceGatheringState = 'complete';
    peer.dispatchEvent(new Event('icegatheringstatechange'));
    if (relay) {
      peer.connectionState = 'failed';
      peer.iceConnectionState = 'failed';
      peer.dispatchEvent(new Event('iceconnectionstatechange'));
      peer.dispatchEvent(new Event('connectionstatechange'));
    }
  });
}

export async function createOfferFor(
  peer: RTCPeerConnection,
  options?: unknown,
): Promise<SessionDescription> {
  void options;
  if (peer.signalingState === 'closed') {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'createOffer' on 'RTCPeerConnection': the connection is closed.",
    );
  }
  let identity: string | null = null;
  if (peer.__identityProvider !== null) {
    try {
      const result = await peer.__generateIdentity(contentsOf(''));
      identity = encodeAssertionResult(result);
      peer.__identityAssertion = identity;
    } catch (error) {
      const failure = error instanceof IdentityFailure ? error : failureFromThrown(error);
      peer.__applyFailureFields(failure);
      throw operationError(
        "Failed to execute 'createOffer' on 'RTCPeerConnection': the identity assertion request failed.",
      );
    }
  }
  peer.__registerSession(peer.__sessionId);
  peer.__assignMids();
  const offer: SessionDescription = {
    type: 'offer',
    sdp: serializeOffer(
      peer.__channels,
      peer.__transceivers,
      identity,
      peer.__sessionId,
      localFingerprints(peer),
      peer.__iceUfrag,
      peer.__icePwd,
    ),
  };
  peer.__lastOffer = offer;
  return offer;
}

export async function createAnswerFor(
  peer: RTCPeerConnection,
  options?: unknown,
): Promise<SessionDescription> {
  void options;
  if (peer.signalingState !== 'have-remote-offer' || peer.remoteDescription === null) {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'createAnswer' on 'RTCPeerConnection': there is no remote offer.",
    );
  }
  let identity: string | null = null;
  if (peer.__identityProvider !== null) {
    try {
      const result = await peer.__generateIdentity(contentsOf(peer.remoteDescription.sdp));
      identity = encodeAssertionResult(result);
      peer.__identityAssertion = identity;
    } catch (error) {
      const failure = error instanceof IdentityFailure ? error : failureFromThrown(error);
      peer.__applyFailureFields(failure);
      throw operationError(
        "Failed to execute 'createAnswer' on 'RTCPeerConnection': the identity assertion request failed.",
      );
    }
  }
  const session = parseSession(peer.remoteDescription.sdp);
  const answer: SessionDescription = {
    type: 'answer',
    sdp: serializeAnswer(
      peer.remoteDescription.sdp,
      identity,
      session,
      peer.__transceivers,
      localFingerprints(peer),
      peer.__iceUfrag,
      peer.__icePwd,
    ),
  };
  peer.__lastAnswer = answer;
  return answer;
}

function neverSettled(): Promise<void> {
  return new Promise<void>(() => {});
}

export async function setLocalDescriptionFor(
  peer: RTCPeerConnection,
  description?: unknown,
): Promise<void> {
  if (peer.signalingState === 'closed') {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the connection is closed.",
    );
  }
  await Promise.resolve();
  if ((peer.signalingState as string) === 'closed') return neverSettled();
  let next: SessionDescription;
  if (description === undefined) {
    if (peer.signalingState === 'have-remote-offer') {
      next = peer.__lastAnswer ?? (await createAnswerFor(peer));
    } else {
      next = peer.__lastOffer ?? (await createOfferFor(peer));
    }
  } else {
    let raw = description;
    if (raw !== null && typeof raw === 'object') {
      const dict = raw as Record<string, unknown>;
      const type = dict['type'];
      const sdp = dict['sdp'];
      if (sdp === undefined || sdp === null) {
        if (type === 'offer' && peer.__lastOffer !== null) raw = peer.__lastOffer;
        else if (type === 'answer' && peer.__lastAnswer !== null) raw = peer.__lastAnswer;
      }
    }
    next = readDescription(raw, 'setLocalDescription');
  }
  if (next.type === 'offer') {
    if (peer.signalingState === 'have-remote-offer') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the signaling state is not valid for an offer.",
      );
    }
    if (peer.__lastOffer !== null && next.sdp !== peer.__lastOffer.sdp) {
      throw domError(
        'InvalidModificationError',
        "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the offer does not match the last created offer.",
      );
    }
    const previousState = peer.signalingState;
    peer.localDescription = next;
    peer.__pendingLocalDescription = next;
    peer.signalingState = 'have-local-offer';
    if (previousState !== 'have-local-offer') {
      peer.dispatchEvent(new Event('signalingstatechange'));
    }
    peer.__assignTransports();
    startIceGathering(peer);
    return;
  }
  if (next.type === 'answer') {
    if (peer.signalingState !== 'have-remote-offer') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the signaling state is not valid for an answer.",
      );
    }
    if (peer.__lastAnswer !== null && next.sdp !== peer.__lastAnswer.sdp) {
      throw domError(
        'InvalidModificationError',
        "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the answer does not match the last created answer.",
      );
    }
    peer.localDescription = next;
    peer.__currentLocalDescription = next;
    peer.__pendingLocalDescription = null;
    peer.__currentRemoteDescription = peer.__pendingRemoteDescription;
    peer.__pendingRemoteDescription = null;
    peer.signalingState = 'stable';
    peer.dispatchEvent(new Event('signalingstatechange'));
    peer.__mergeTransports();
    peer.__syncRemoteCertificates();
    startIceGathering(peer);
    if (peer.remoteDescription !== null) {
      const session = parseSession(peer.remoteDescription.sdp);
      if (session !== null) peer.__registerSession(session);
    }
    peer.__applyCodecPreferences();
    peer.__becomeConnected();
    peer.__queueRemoteChannels();
    return;
  }
  if (next.type === 'rollback') {
    if (peer.signalingState !== 'have-local-offer') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the signaling state is not valid for a rollback.",
      );
    }
    peer.__pendingLocalDescription = null;
    peer.localDescription = peer.__currentLocalDescription;
    peer.signalingState = 'stable';
    peer.__clearTransports();
    if (peer.__currentLocalDescription === null && peer.__currentRemoteDescription === null) {
      peer.__sctp = null;
    }
    peer.dispatchEvent(new Event('signalingstatechange'));
    return;
  }
  if (peer.signalingState !== 'have-remote-offer') {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the signaling state is not valid for a pranswer.",
    );
  }
  throw domError(
    'NotSupportedError',
    "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': pranswer is not implemented.",
  );
}

export async function setRemoteDescriptionFor(
  peer: RTCPeerConnection,
  description?: unknown,
): Promise<void> {
  if (peer.signalingState === 'closed') {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': the connection is closed.",
    );
  }
  await Promise.resolve();
  if ((peer.signalingState as string) === 'closed') return neverSettled();
  const next = readDescription(description, 'setRemoteDescription');
  if (next.type === 'offer') {
    checkRtcpMux(peer, next.sdp, 'setRemoteDescription');
    if (peer.signalingState !== 'have-local-offer') validateSdp(next.sdp);
    const wasRemoteOffer = peer.signalingState === 'have-remote-offer';
    if (peer.signalingState === 'have-local-offer') {
      peer.__pendingLocalDescription = null;
      peer.__pendingRemoteDescription = null;
      peer.localDescription = peer.__currentLocalDescription;
      peer.remoteDescription = peer.__currentRemoteDescription;
      peer.signalingState = 'stable';
      peer.__implicitRollbackPending = true;
      peer.dispatchEvent(new Event('signalingstatechange'));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      peer.__implicitRollbackPending = false;
      if ((peer.signalingState as string) === 'closed') return neverSettled();
      validateSdp(next.sdp);
    }
    peer.remoteDescription = next;
    peer.__pendingRemoteDescription = next;
    peer.signalingState = 'have-remote-offer';
    peer.__canTrickle = /a=ice-options:[^\r\n]*\btrickle\b/.test(next.sdp);
    if (!wasRemoteOffer) peer.dispatchEvent(new Event('signalingstatechange'));
    const session = parseSession(next.sdp);
    if (session !== null) peer.__registerSession(session);
    const offeredMids = new Set(
      next.sdp
        .split(/\r?\n/)
        .filter((line) => line.startsWith('a=mid:'))
        .map((line) => line.slice('a=mid:'.length)),
    );
    peer.__acceptRemoteOfferMedia(next.sdp);
    removeRemoteTransceivers(peer, offeredMids);
    peer.__pendingRemoteChannels.push(...parseChannels(next.sdp));
    const sctp = peer.__ensureSctp();
    if (sctp !== null) {
      const remoteMms = parseMaxMessageSize(next.sdp);
      sctp.maxMessageSize =
        remoteMms !== null && remoteMms > 0 ? Math.min(remoteMms, 65536) : 65536;
    }
    const encoded = parseIdentity(next.sdp);
    if (encoded !== null) {
      const hasTarget = peer.__peerIdentityTarget !== null;
      const validation = peer.__validateIdentity(encoded, next.sdp, hasTarget);
      // The home promise of `peerIdentity` is always handled here; the page
      // still reads its rejection through the promise object it kept.
      void validation.catch(() => {});
      if (hasTarget) {
        await validation;
      }
    }
    return;
  }
  if (next.type === 'answer') {
    if (peer.signalingState !== 'have-local-offer') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': the signaling state is not valid for an answer.",
      );
    }
    checkRtcpMux(peer, next.sdp, 'setRemoteDescription');
    peer.remoteDescription = next;
    peer.__currentRemoteDescription = next;
    peer.__pendingRemoteDescription = null;
    if (peer.__pendingLocalDescription !== null) {
      peer.__currentLocalDescription = peer.__pendingLocalDescription;
      peer.__pendingLocalDescription = null;
    }
    peer.signalingState = 'stable';
    peer.dispatchEvent(new Event('signalingstatechange'));
    peer.__mergeTransports();
    if (peer.__sctp !== null) {
      const remoteMms = parseMaxMessageSize(next.sdp);
      peer.__sctp.maxMessageSize =
        remoteMms !== null && remoteMms > 0 ? Math.min(remoteMms, 65536) : 65536;
    }
    const session = parseSession(next.sdp);
    if (session !== null) peer.__registerSession(session);
    peer.__syncRemoteCertificates();
    peer.__becomeConnected();
    return;
  }
  if (next.type === 'rollback') {
    if (peer.signalingState !== 'have-remote-offer') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': the signaling state is not valid for a rollback.",
      );
    }
    peer.__pendingRemoteDescription = null;
    peer.remoteDescription = peer.__currentRemoteDescription;
    peer.signalingState = 'stable';
    peer.__pendingRemoteChannels = [];
    removeRemoteTransceivers(peer);
    peer.__clearTransports();
    if (peer.__currentLocalDescription === null && peer.__currentRemoteDescription === null) {
      peer.__sctp = null;
    }
    peer.dispatchEvent(new Event('signalingstatechange'));
    return;
  }
  if (peer.signalingState === 'stable') {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': the signaling state is not valid for a pranswer.",
    );
  }
  throw domError(
    'NotSupportedError',
    "Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': pranswer is not implemented.",
  );
}
