// Offer/answer signaling methods of RTCPeerConnection.
import {
  encodeAssertionResult,
  failureFromThrown,
  operationError,
  IdentityFailure,
} from './identity';
import {
  contentsOf,
  parseChannels,
  parseIdentity,
  parseSession,
  serializeAnswer,
  serializeOffer,
  type SessionDescription,
} from './sdp';
import { domError } from './support';
import { readDescription } from './peer-helpers';
import type { RTCPeerConnection } from './peer';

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
  return {
    type: 'offer',
    sdp: serializeOffer(peer.__channels, peer.__transceivers, identity, peer.__sessionId),
  };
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
  return { type: 'answer', sdp: serializeAnswer(peer.remoteDescription.sdp, identity, session) };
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
  const next = readDescription(description, 'setLocalDescription');
  if (next.type === 'offer') {
    if (peer.signalingState === 'have-remote-offer') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the signaling state is not valid for an offer.",
      );
    }
    peer.localDescription = next;
    peer.signalingState = 'have-local-offer';
    return;
  }
  if (next.type === 'answer') {
    if (peer.signalingState !== 'have-remote-offer') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the signaling state is not valid for an answer.",
      );
    }
    peer.localDescription = next;
    peer.signalingState = 'stable';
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
    peer.localDescription = null;
    peer.signalingState = 'stable';
    return;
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
  const next = readDescription(description, 'setRemoteDescription');
  if (next.type === 'offer') {
    peer.remoteDescription = next;
    peer.signalingState = 'have-remote-offer';
    const session = parseSession(next.sdp);
    if (session !== null) peer.__registerSession(session);
    peer.__acceptRemoteOfferMedia(next.sdp);
    peer.__pendingRemoteChannels.push(...parseChannels(next.sdp));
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
    peer.remoteDescription = next;
    peer.signalingState = 'stable';
    const session = parseSession(next.sdp);
    if (session !== null) peer.__registerSession(session);
    peer.__becomeConnected();
    return;
  }
  if (next.type === 'rollback') {
    peer.remoteDescription = null;
    peer.signalingState = 'stable';
    peer.__pendingRemoteChannels = [];
    return;
  }
  throw domError(
    'NotSupportedError',
    "Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': pranswer is not implemented.",
  );
}
