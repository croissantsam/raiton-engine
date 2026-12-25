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
  defaultEncoding,
  isSupportedScalabilityMode,
  RTCRtpReceiver,
  RTCRtpSender,
  RTCRtpTransceiver,
  type RTCRtpTrackLike,
} from './rtp';
import { generateCertificateFor, makeDefaultCertificate, type RTCCertificate } from './certificate';
import {
  checkConfigurationChange,
  configurationCopy,
  parseConfiguration,
  type PeerConfiguration,
} from './configuration';
import { RTCDtlsTransport, RTCSctpTransport } from './transport';
import { certificateDerBytes } from './certificate';
import type { SessionDescription } from './sdp';
import {
  convertPriority,
  defineHandler,
  domError,
  installGlobal,
  randomIceString,
  toUnsigned,
  usvString,
  utf8Length,
} from './support';
import { DIRECTIONS, readDictionary, type IdentityProviderConfig } from './peer-helpers';
import {
  applyFailureFields,
  generateIdentityFor,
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
  announceLocalChannel,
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
  __dataChannels: RTCDataChannelObject[];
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
  __config: PeerConfiguration;
  __defaultCertificate: RTCCertificate;
  __currentLocalDescription: SessionDescription | null;
  __pendingLocalDescription: SessionDescription | null;
  __currentRemoteDescription: SessionDescription | null;
  __pendingRemoteDescription: SessionDescription | null;
  __canTrickle: boolean | null;
  __iceUfrag: string;
  __icePwd: string;
  __noRemoteCandidates: boolean;
  __lastOffer: SessionDescription | null;
  __lastAnswer: SessionDescription | null;
  __bundleTransport: RTCDtlsTransport | null;
  __sctp: RTCSctpTransport | null;
  __implicitRollbackPending: boolean;

  constructor(...args: unknown[]) {
    super();
    const parsed = parseConfiguration(args[0], null);
    this.__config = parsed.config;
    this.__defaultCertificate = makeDefaultCertificate();
    this.signalingState = 'stable';
    this.connectionState = 'new';
    this.iceConnectionState = 'new';
    this.iceGatheringState = 'new';
    this.localDescription = null;
    this.remoteDescription = null;
    this.__currentLocalDescription = null;
    this.__pendingLocalDescription = null;
    this.__currentRemoteDescription = null;
    this.__pendingRemoteDescription = null;
    this.__canTrickle = null;
    this.__iceUfrag = randomIceString(8);
    this.__icePwd = randomIceString(24);
    this.__noRemoteCandidates = false;
    this.__lastOffer = null;
    this.__lastAnswer = null;
    this.__bundleTransport = null;
    this.__sctp = null;
    this.__implicitRollbackPending = false;
    this.__channels = [];
    this.__dataChannels = [];
    this.__transceivers = [];
    this.__pendingRemoteChannels = [];
    this.__nextMid = 0;
    this.__cname = randomIceString(16);
    peerCounter += 1;
    this.__sessionId = `zip-pc-${peerCounter}`;
    this.__remotePeer = null;
    this.__mediaSession = null;
    brandPeerConnection(this);
    this.__peerIdentityTarget = this.__config.peerIdentity;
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

  __syncRemoteCertificates(): void {
    const remote = this.__remotePeer;
    if (remote === null) return;
    const certificates =
      remote.__config.certificates.length > 0
        ? remote.__config.certificates
        : [remote.__defaultCertificate];
    const ders = certificates.map((certificate) => certificateDerBytes(certificate));
    const seen = new Set<RTCDtlsTransport | null>();
    if (this.__bundleTransport !== null) seen.add(this.__bundleTransport);
    for (const transceiver of this.__transceivers) {
      seen.add(transceiver.sender.transport);
      seen.add(transceiver.receiver.transport);
    }
    for (const transport of seen) {
      if (transport !== null) transport.__setRemoteCertificates(ders);
    }
  }

  __hasDataSection(): boolean {
    if (this.__channels.length > 0) return true;
    for (const description of [this.localDescription, this.remoteDescription]) {
      if (description !== null && /^m=application/m.test(description.sdp)) return true;
    }
    return false;
  }

  __ensureSctp(): RTCSctpTransport | null {
    if (!this.__hasDataSection()) return this.__sctp;
    if (this.__sctp === null) this.__sctp = new RTCSctpTransport();
    return this.__sctp;
  }

  __assignTransports(): void {
    const sctp = this.__ensureSctp();
    if (this.__config.bundlePolicy === 'max-bundle') {
      if (this.__bundleTransport === null) this.__bundleTransport = new RTCDtlsTransport();
      for (const transceiver of this.__transceivers) {
        transceiver.sender.transport = this.__bundleTransport;
        transceiver.receiver.transport = this.__bundleTransport;
      }
      if (sctp !== null) sctp.transport = this.__bundleTransport;
      return;
    }
    for (const transceiver of this.__transceivers) {
      if (transceiver.sender.transport === null) {
        const transport = new RTCDtlsTransport();
        transceiver.sender.transport = transport;
        transceiver.receiver.transport = transport;
      } else {
        transceiver.receiver.transport = transceiver.sender.transport;
      }
    }
    if (sctp !== null) {
      const shared = this.__transceivers.some(
        (transceiver) => transceiver.sender.transport === sctp.transport,
      );
      if (sctp.transport === null || shared || sctp.transport === this.__bundleTransport) {
        sctp.transport = new RTCDtlsTransport();
      }
    }
  }

  __mergeTransports(): void {
    this.__ensureSctp();
    if (this.__bundleTransport === null) {
      const first = this.__transceivers.find((entry) => entry.sender.transport !== null);
      this.__bundleTransport = first?.sender.transport ?? new RTCDtlsTransport();
    }
    for (const transceiver of this.__transceivers) {
      transceiver.sender.transport = this.__bundleTransport;
      transceiver.receiver.transport = this.__bundleTransport;
    }
    if (this.__sctp !== null) this.__sctp.transport = this.__bundleTransport;
  }

  __clearTransports(): void {
    this.__bundleTransport = null;
    for (const transceiver of this.__transceivers) {
      transceiver.sender.transport = null;
      transceiver.receiver.transport = null;
    }
    if (this.__sctp !== null) this.__sctp.transport = null;
  }

  __connectTransports(): void {
    const seen = new Set<RTCDtlsTransport | null>();
    if (this.__bundleTransport !== null) seen.add(this.__bundleTransport);
    if (this.__sctp !== null && this.__sctp.transport !== null) seen.add(this.__sctp.transport);
    for (const transceiver of this.__transceivers) {
      seen.add(transceiver.sender.transport);
      seen.add(transceiver.receiver.transport);
    }
    for (const transport of seen) {
      if (transport !== null) transport.__connect();
    }
    if (this.__sctp !== null) {
      const sctp = this.__sctp;
      setTimeout(() => {
        if (this.signalingState !== 'closed') sctp.__connect();
      }, 0);
    }
  }

  __closeLocalTransports(): void {
    const seen = new Set<RTCDtlsTransport | null>();
    if (this.__bundleTransport !== null) seen.add(this.__bundleTransport);
    if (this.__sctp !== null && this.__sctp.transport !== null) seen.add(this.__sctp.transport);
    if (this.__sctp !== null) this.__sctp.__close();
    for (const transceiver of this.__transceivers) {
      seen.add(transceiver.sender.transport);
      seen.add(transceiver.receiver.transport);
    }
    for (const transport of seen) {
      if (transport !== null) transport.__closeSilent();
    }
  }

  __closeRemoteTransports(): void {
    const seen = new Set<RTCDtlsTransport | null>();
    if (this.__bundleTransport !== null) seen.add(this.__bundleTransport);
    if (this.__sctp !== null && this.__sctp.transport !== null) seen.add(this.__sctp.transport);
    if (this.__sctp !== null) this.__sctp.__close();
    for (const transceiver of this.__transceivers) {
      seen.add(transceiver.sender.transport);
      seen.add(transceiver.receiver.transport);
    }
    for (const transport of seen) {
      if (transport !== null) transport.__closeRemote();
    }
  }

  __assignMids(): void {
    const used = new Set<string>();
    for (const transceiver of this.__transceivers) {
      if (transceiver.mid !== null) used.add(transceiver.mid);
    }
    let next = this.__nextMid;
    for (const transceiver of this.__transceivers) {
      if (transceiver.mid !== null) continue;
      while (used.has(String(next))) next += 1;
      transceiver.mid = String(next);
      used.add(transceiver.mid);
      next += 1;
    }
    this.__nextMid = next;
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

  static generateCertificate(algorithm: unknown): Promise<RTCCertificate> {
    return generateCertificateFor(algorithm);
  }

  get currentLocalDescription(): SessionDescription | null {
    return this.__currentLocalDescription;
  }

  get pendingLocalDescription(): SessionDescription | null {
    return this.__pendingLocalDescription;
  }

  get currentRemoteDescription(): SessionDescription | null {
    return this.__currentRemoteDescription;
  }

  get pendingRemoteDescription(): SessionDescription | null {
    return this.__pendingRemoteDescription;
  }

  get canTrickleIceCandidates(): boolean | null {
    return this.__canTrickle;
  }

  getConfiguration(): Record<string, unknown> {
    return configurationCopy(this.__config);
  }

  setConfiguration(configuration?: unknown): void {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setConfiguration' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    const parsed = parseConfiguration(configuration, this.__config);
    checkConfigurationChange(this.__config, parsed.config, parsed.certificatesProvided);
    if (this.__config.iceTransportPolicy !== parsed.config.iceTransportPolicy) {
      this.__iceUfrag = randomIceString(8);
      this.__icePwd = randomIceString(24);
    }
    this.__config = parsed.config;
  }

  async __generateIdentity(contents: string): Promise<ParsedAssertionResult> {
    return generateIdentityFor(this, contents);
  }

  async getIdentityAssertion(): Promise<string> {
    return getIdentityAssertionFor(this);
  }

  createDataChannel(label: string, ...rest: unknown[]): RTCDataChannelObject {
    const init = rest[0];
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': 1 argument required, but only 0 present.",
      );
    }
    const labelText = usvString(label);
    if (utf8Length(labelText) > 65535) {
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
    const protocol = dict['protocol'] === undefined ? '' : usvString(dict['protocol']);
    if (utf8Length(protocol) > 65535) {
      throw new TypeError(
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': the protocol is too long.",
      );
    }
    const negotiated = dict['negotiated'] === undefined ? false : Boolean(dict['negotiated']);
    const priority =
      dict['priority'] === undefined ? 'low' : convertPriority(dict['priority'], 'priority');
    const rawId = dict['id'];
    if (negotiated && rawId === undefined) {
      throw new TypeError(
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': negotiated channels need an id.",
      );
    }
    let id: number | null = null;
    if (rawId !== undefined) {
      const converted = toUnsigned(rawId, negotiated ? 65534 : 65535, 'id');
      if (negotiated) id = converted;
    }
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
    const channel = createDataChannel(config);
    channel.__local = true;
    channel.__peer = this;
    this.__dataChannels.push(channel);
    announceLocalChannel(this, channel);
    return channel;
  }

  addTransceiver(trackOrKind: unknown, ...rest: unknown[]): RTCRtpTransceiver {
    const init = rest[0];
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
    const initStreams = dict['streams'];
    const streams: unknown[] =
      initStreams === undefined || initStreams === null
        ? []
        : Array.from(initStreams as ArrayLike<unknown>);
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
      if (
        encoding.rid !== undefined &&
        (encoding.rid.length > 16 || !/^[A-Za-z0-9]+$/.test(encoding.rid))
      ) {
        throw new TypeError(
          "Failed to execute 'addTransceiver' on 'RTCPeerConnection': the rid is not valid.",
        );
      }
    }
    const seenRids = new Set<string>();
    for (const encoding of encodings) {
      if (encoding.rid === undefined) continue;
      if (seenRids.has(encoding.rid)) {
        throw new TypeError(
          "Failed to execute 'addTransceiver' on 'RTCPeerConnection': duplicate rid.",
        );
      }
      seenRids.add(encoding.rid);
    }
    const sender = new RTCRtpSender(kind, encodings, this.__cname, track);
    sender.__peer = this;
    sender.__streams = streams;
    const receiver = new RTCRtpReceiver(kind);
    const transceiver = new RTCRtpTransceiver(kind, null, sender, receiver, direction);
    this.__transceivers.push(transceiver);
    this.__lastOffer = null;
    return transceiver;
  }

  getTransceivers(): RTCRtpTransceiver[] {
    return this.__transceivers.slice();
  }

  getSenders(): RTCRtpSender[] {
    return this.__transceivers.map((transceiver) => transceiver.sender);
  }

  getReceivers(): RTCRtpReceiver[] {
    return this.__transceivers.map((transceiver) => transceiver.receiver);
  }

  get sctp(): RTCSctpTransport | null {
    return this.__sctp;
  }

  addTrack(track: unknown, ..._streams: unknown[]): RTCRtpSender {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'addTrack' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    if (
      track === null ||
      typeof track !== 'object' ||
      typeof (track as Record<string, unknown>)['kind'] !== 'string'
    ) {
      throw new TypeError(
        "Failed to execute 'addTrack' on 'RTCPeerConnection': the argument is not a MediaStreamTrack.",
      );
    }
    const kind = String((track as Record<string, unknown>)['kind']);
    if (kind !== 'audio' && kind !== 'video') {
      throw new TypeError(
        "Failed to execute 'addTrack' on 'RTCPeerConnection': the track kind is not valid.",
      );
    }
    for (const transceiver of this.__transceivers) {
      if (transceiver.sender.__track === track) {
        throw domError(
          'InvalidAccessError',
          "Failed to execute 'addTrack' on 'RTCPeerConnection': the track is already sent.",
        );
      }
    }
    for (const transceiver of this.__transceivers) {
      if (
        transceiver.sender.__track === null &&
        transceiver.kind === kind &&
        !transceiver.__everSent
      ) {
        transceiver.sender.__track = track as RTCRtpTrackLike;
        transceiver.sender.__streams = _streams;
        this.__lastOffer = null;
        if (transceiver.direction === 'recvonly') transceiver.direction = 'sendrecv';
        else if (transceiver.direction === 'inactive') transceiver.direction = 'sendonly';
        return transceiver.sender;
      }
    }
    const sender = new RTCRtpSender(
      kind,
      [defaultEncoding()],
      this.__cname,
      track as RTCRtpTrackLike,
    );
    sender.__peer = this;
    sender.__streams = _streams;
    const receiver = new RTCRtpReceiver(kind);
    const transceiver = new RTCRtpTransceiver(kind, null, sender, receiver, 'sendrecv');
    this.__transceivers.push(transceiver);
    this.__lastOffer = null;
    return sender;
  }

  removeTrack(sender: unknown): void {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'removeTrack' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    const transceiver = this.__transceivers.find((entry) => entry.sender === sender);
    if (transceiver === undefined) {
      throw domError(
        'InvalidAccessError',
        "Failed to execute 'removeTrack' on 'RTCPeerConnection': the sender does not belong to the connection.",
      );
    }
    transceiver.sender.__track = null;
    this.__lastOffer = null;
    if (transceiver.direction === 'sendrecv') transceiver.direction = 'recvonly';
    else if (transceiver.direction === 'sendonly') transceiver.direction = 'inactive';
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
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'addIceCandidate' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    if (this.remoteDescription === null && !this.__implicitRollbackPending) {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'addIceCandidate' on 'RTCPeerConnection': there is no remote description.",
      );
    }
    void candidate;
  }

  close(): void {
    if (this.signalingState === 'closed') return;
    const remote = this.__remotePeer;
    this.__closeLocalTransports();
    if (remote !== null) remote.__closeRemoteTransports();
    this.signalingState = 'closed';
    this.connectionState = 'closed';
    this.iceConnectionState = 'closed';
    this.iceGatheringState = 'complete';
    this.__pendingLocalDescription = null;
    this.__pendingRemoteDescription = null;
    for (const channel of this.__dataChannels) {
      const paired = channel.__paired;
      if (paired !== null) paired.__abort();
      channel.__localCloseSilent();
    }
    this.__dataChannels = [];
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
