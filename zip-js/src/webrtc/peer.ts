// The minimal `RTCPeerConnection`: loopback offer/answer signaling between two
// peers of the same realm, data-channel in-band negotiation, RTP sender
// parameters for the `webrtc-priority/` cases, and Identity for WebRTC 1.0 for
// the `webrtc-identity/` cases.
//
// Limits (recorded in `docs/conformance/gaps.md` and
// `docs/plan/webrtc-identity-plan.md`): no media transport, no DTLS/SRTP, no
// ICE gathering on this object, no SDP syntax beyond the private loopback lines
// in `sdp.ts`, no pranswer, rollback or renegotiation state checks beyond what
// the pinned cases drive. The IdP proxy runs in a function scope of the page
// realm with its own `location`; it is not a separate worker global yet.
//
// The implementation is split by responsibility:
// - `peer-helpers.ts`: dictionary and description conversion.
// - `peer-identity.ts`: IdP provider, assertions and peer identity promise.
// - `peer-description.ts`: offer/answer and description state changes.
// - `peer-media.ts`: loopback session, remote media and data channels.

import { createDataChannel, installDataChannel, type DataChannelConfig } from './datachannel';
import {
  brandPeerConnection,
  installPeerIdentitySurface,
  operationError,
  RTCIdentityAssertion,
  type IdentityFailure,
  type IdentityHandle,
  type ParsedAssertionResult,
} from './identity';
import type { LoopbackMediaSession } from './media';
import {
  convertSendEncodings,
  isSupportedScalabilityMode,
  RTCRtpReceiver,
  RTCRtpSender,
  RTCRtpTransceiver,
  type RTCRtpTrackLike,
} from './rtp';
import type { SessionDescription } from './sdp';
import {
  convertPriority,
  defineHandler,
  domError,
  installGlobal,
  randomIceString,
  toUnsigned,
} from './support';
import { DIRECTIONS, readDictionary, type IdentityProviderConfig } from './peer-helpers';
import {
  applyFailureFields,
  generateIdentityFor,
  getConfigurationFor,
  getIdentityAssertionFor,
  loadProviderFor,
  resetPeerIdentity,
  setIdentityProviderOn,
  validateIdentityFor,
} from './peer-identity';
import {
  createAnswerFor,
  createOfferFor,
  setLocalDescriptionFor,
  setRemoteDescriptionFor,
} from './peer-description';
import {
  acceptRemoteOfferMedia,
  applyCodecPreferences,
  becomeConnected,
  dropSession,
  getStatsFor,
  queueRemoteChannels,
  registerSession,
  videoSender,
} from './peer-media';

// The loopback peer counter names each session uniquely inside the realm.
let peerCounter = 0;

export class RTCPeerConnection extends EventTarget {
  signalingState: 'stable' | 'have-local-offer' | 'have-remote-offer' | 'closed';
  connectionState: 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';
  iceConnectionState:
    | 'new'
    | 'checking'
    | 'connected'
    | 'completed'
    | 'disconnected'
    | 'failed'
    | 'closed';
  iceGatheringState: 'new' | 'gathering' | 'complete';
  localDescription: SessionDescription | null;
  remoteDescription: SessionDescription | null;
  __channels: DataChannelConfig[];
  __transceivers: RTCRtpTransceiver[];
  __pendingRemoteChannels: DataChannelConfig[];
  __nextMid: number;
  __cname: string;
  __sessionId: string;
  __remotePeer: RTCPeerConnection | null;
  __mediaSession: LoopbackMediaSession | null;
  __peerIdentityTarget: string | null;
  __identityProvider: IdentityProviderConfig | null;
  __identityAssertion: string | null;
  __identityHandle: IdentityHandle | null;
  __identityHandleKey: string;
  __peerIdentityPromise: Promise<RTCIdentityAssertion>;
  __peerIdentityResolve: ((value: RTCIdentityAssertion) => void) | null;
  __peerIdentityReject: ((reason: unknown) => void) | null;
  __idpLoginUrl: string | null;
  __idpErrorInfo: string | null;

  constructor(configuration?: unknown) {
    super();
    if (
      configuration !== undefined &&
      configuration !== null &&
      typeof configuration !== 'object'
    ) {
      throw new TypeError(
        "Failed to construct 'RTCPeerConnection': the configuration is not a dictionary.",
      );
    }
    this.signalingState = 'stable';
    this.connectionState = 'new';
    this.iceConnectionState = 'new';
    this.iceGatheringState = 'new';
    this.localDescription = null;
    this.remoteDescription = null;
    this.__channels = [];
    this.__transceivers = [];
    this.__pendingRemoteChannels = [];
    this.__nextMid = 0;
    this.__cname = randomIceString(16);
    peerCounter += 1;
    this.__sessionId = `zip-pc-${peerCounter}`;
    this.__remotePeer = null;
    this.__mediaSession = null;
    brandPeerConnection(this);
    this.__peerIdentityTarget = null;
    if (configuration !== undefined && configuration !== null) {
      const rawPeer = (configuration as Record<string, unknown>)['peerIdentity'];
      if (rawPeer !== undefined) {
        // DOMString conversion: a throwing getter or toString propagates.
        this.__peerIdentityTarget = String(rawPeer);
      }
    }
    this.__identityProvider = null;
    this.__identityAssertion = null;
    this.__identityHandle = null;
    this.__identityHandleKey = '';
    this.__idpLoginUrl = null;
    this.__idpErrorInfo = null;
    // The constructor's own promise is replaced with an unresolved one below.
    this.__peerIdentityPromise = Promise.resolve(new RTCIdentityAssertion('', ''));
    this.__peerIdentityResolve = null;
    this.__peerIdentityReject = null;
    this.__resetPeerIdentity();
  }

  __resetPeerIdentity(): void {
    resetPeerIdentity(this);
  }

  __applyFailureFields(failure: IdentityFailure): void {
    applyFailureFields(this, failure);
  }

  __loadProviderFor(provider: string, protocol: string): IdentityHandle {
    return loadProviderFor(this, provider, protocol);
  }

  setIdentityProvider(provider: unknown, options?: unknown): void {
    setIdentityProviderOn(this, provider, options, arguments.length);
  }

  getConfiguration(): Record<string, unknown> {
    return getConfigurationFor(this);
  }

  async __generateIdentity(contents: string): Promise<ParsedAssertionResult> {
    return generateIdentityFor(this, contents);
  }

  async getIdentityAssertion(): Promise<string> {
    return getIdentityAssertionFor(this);
  }

  createDataChannel(label: string, init?: unknown): RTCDataChannelObject {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    const labelText = String(label);
    if (labelText.length > 65535) {
      throw new TypeError(
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': the label is too long.",
      );
    }
    const dict = readDictionary(init, 'RTCDataChannelInit');
    const ordered = dict['ordered'] === undefined ? true : Boolean(dict['ordered']);
    const maxPacketLifeTime =
      dict['maxPacketLifeTime'] === undefined
        ? null
        : toUnsigned(dict['maxPacketLifeTime'], 65535, 'maxPacketLifeTime');
    const maxRetransmits =
      dict['maxRetransmits'] === undefined
        ? null
        : toUnsigned(dict['maxRetransmits'], 65535, 'maxRetransmits');
    if (maxPacketLifeTime !== null && maxRetransmits !== null) {
      throw new TypeError(
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': maxPacketLifeTime and maxRetransmits cannot both be set.",
      );
    }
    const protocol = dict['protocol'] === undefined ? '' : String(dict['protocol']);
    if (protocol.length > 65535) {
      throw new TypeError(
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': the protocol is too long.",
      );
    }
    const negotiated = dict['negotiated'] === undefined ? false : Boolean(dict['negotiated']);
    const priority =
      dict['priority'] === undefined ? 'low' : convertPriority(dict['priority'], 'priority');
    const id = dict['id'] === undefined ? null : toUnsigned(dict['id'], 65535, 'id');
    const config: DataChannelConfig = {
      label: labelText,
      ordered,
      maxPacketLifeTime,
      maxRetransmits,
      protocol,
      negotiated,
      id,
      priority,
    };
    this.__channels.push(config);
    return createDataChannel(config);
  }

  addTransceiver(trackOrKind: unknown, init?: unknown): RTCRtpTransceiver {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'addTransceiver' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    let kind: string;
    let track: RTCRtpTrackLike | null = null;
    if (typeof trackOrKind === 'string') {
      kind = trackOrKind;
    } else if (
      trackOrKind !== null &&
      typeof trackOrKind === 'object' &&
      typeof (trackOrKind as Record<string, unknown>)['kind'] === 'string'
    ) {
      kind = String((trackOrKind as Record<string, unknown>)['kind']);
      track = trackOrKind as RTCRtpTrackLike;
    } else {
      throw new TypeError(
        "Failed to execute 'addTransceiver' on 'RTCPeerConnection': parameter 1 is not a media kind or a track.",
      );
    }
    if (kind !== 'audio' && kind !== 'video') {
      throw new TypeError(
        "Failed to execute 'addTransceiver' on 'RTCPeerConnection': the media kind is not 'audio' or 'video'.",
      );
    }
    const dict = readDictionary(init, 'RTCRtpTransceiverInit');
    const rawDirection = dict['direction'];
    const direction = rawDirection === undefined ? 'sendrecv' : String(rawDirection);
    if (!DIRECTIONS.has(direction)) {
      throw new TypeError(
        "Failed to execute 'addTransceiver' on 'RTCPeerConnection': the direction is not valid.",
      );
    }
    const encodings = convertSendEncodings(dict['sendEncodings']);
    for (const encoding of encodings) {
      if (
        encoding.scalabilityMode !== undefined &&
        !isSupportedScalabilityMode(encoding.scalabilityMode)
      ) {
        throw operationError(
          "Failed to execute 'addTransceiver' on 'RTCPeerConnection': the scalabilityMode is not supported.",
        );
      }
    }
    const mid = String(this.__nextMid);
    this.__nextMid += 1;
    const sender = new RTCRtpSender(kind, encodings, this.__cname, track);
    const receiver = new RTCRtpReceiver(kind);
    const transceiver = new RTCRtpTransceiver(kind, mid, sender, receiver, direction);
    this.__transceivers.push(transceiver);
    return transceiver;
  }

  getTransceivers(): RTCRtpTransceiver[] {
    return this.__transceivers.slice();
  }

  getSenders(): RTCRtpSender[] {
    return this.__transceivers.map((transceiver) => transceiver.sender);
  }

  async createOffer(options?: unknown): Promise<SessionDescription> {
    return createOfferFor(this, options);
  }

  async createAnswer(options?: unknown): Promise<SessionDescription> {
    return createAnswerFor(this, options);
  }

  async setLocalDescription(description?: unknown): Promise<void> {
    return setLocalDescriptionFor(this, description);
  }

  async setRemoteDescription(description?: unknown): Promise<void> {
    return setRemoteDescriptionFor(this, description);
  }

  async __validateIdentity(encoded: string, sdp: string, hasTarget: boolean): Promise<void> {
    return validateIdentityFor(this, encoded, sdp, hasTarget);
  }

  async addIceCandidate(candidate?: unknown): Promise<void> {
    void candidate;
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'addIceCandidate' on 'RTCPeerConnection': the connection is closed.",
      );
    }
  }

  close(): void {
    if (this.signalingState === 'closed') return;
    this.signalingState = 'closed';
    this.connectionState = 'closed';
    this.iceConnectionState = 'closed';
    this.iceGatheringState = 'complete';
    this.__channels = [];
    this.__pendingRemoteChannels = [];
    this.__remotePeer = null;
    this.__mediaSession = null;
    dropSession(this);
  }

  __registerSession(session: string): void {
    registerSession(this, session);
  }

  __becomeConnected(): void {
    becomeConnected(this);
  }

  __videoSender(): RTCRtpSender | null {
    return videoSender(this);
  }

  async getStats(): Promise<Map<string, Record<string, unknown>>> {
    return getStatsFor(this);
  }

  __acceptRemoteOfferMedia(sdp: string): void {
    acceptRemoteOfferMedia(this, sdp);
  }

  __applyCodecPreferences(): void {
    applyCodecPreferences(this);
  }

  __queueRemoteChannels(): void {
    queueRemoteChannels(this);
  }
}

// The channel type of this module, aliased so the global WebIDL name stays
// free for the installed interface.
type RTCDataChannelObject = ReturnType<typeof createDataChannel>;

defineHandler(RTCPeerConnection.prototype, 'ondatachannel', 'datachannel');
defineHandler(RTCPeerConnection.prototype, 'ontrack', 'track');
defineHandler(RTCPeerConnection.prototype, 'onicecandidate', 'icecandidate');
defineHandler(RTCPeerConnection.prototype, 'onnegotiationneeded', 'negotiationneeded');
defineHandler(RTCPeerConnection.prototype, 'onsignalingstatechange', 'signalingstatechange');
defineHandler(
  RTCPeerConnection.prototype,
  'oniceconnectionstatechange',
  'iceconnectionstatechange',
);
defineHandler(RTCPeerConnection.prototype, 'onicegatheringstatechange', 'icegatheringstatechange');
defineHandler(RTCPeerConnection.prototype, 'onconnectionstatechange', 'connectionstatechange');

export function installPeerConnection(): void {
  installDataChannel();
  installPeerIdentitySurface(RTCPeerConnection.prototype);
  installGlobal('RTCPeerConnection', RTCPeerConnection);
  installGlobal('RTCRtpSender', RTCRtpSender);
  installGlobal('RTCRtpReceiver', RTCRtpReceiver);
  installGlobal('RTCRtpTransceiver', RTCRtpTransceiver);
}
