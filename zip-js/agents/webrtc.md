# WebRTC ICE — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

## Surface

`src/webrtc/` holds the `RTCIceTransport` extension from `webrtc-ice.idl`, the
`RTCIceCandidate` constructor from `webrtc.idl`, and the minimal
`RTCPeerConnection` that `webrtc-priority/`, `webrtc-identity/` and
`mst-content-hint/` drive:

- `ice.ts` — the `RTCIceTransport` class, `gather()`, `start()`,
  `addRemoteCandidate()`, `stop()`, the `EventTarget` handlers and the
  microtask event queue.
- `candidate.ts` — `RTCIceCandidate` and its parsed attributes.
- `support.ts` — candidate parsing and encoding, ICE-character validation,
  the `RTCPriorityType` and `RTCDegradationPreference` conversions,
  unsigned-number and double conversion, handler attributes and
  `DOMException` helpers.
- `peer.ts` — `RTCPeerConnection`: loopback offer/answer signaling, data-channel
  in-band negotiation, the remote `datachannel` and `track` events, remote
  transceivers built from the offer media lines, `getSenders()`, codec
  preference propagation on the answer, and the `webrtc-identity.idl` partial
  members (`setIdentityProvider`, `getIdentityAssertion`, `peerIdentity`,
  `idpLoginUrl`, `idpErrorInfo`).
- `identity.ts` — `RTCError` and `RTCIdentityAssertion`, the IdP proxy loader,
  the `a=identity:` assertion helpers and the identity WebIDL attributes.
- `identity.rs` — the `__zipIdentityLoad(url, pageUrl)` host bridge that loads an
  IdP proxy script through the page resource loader.
- `datachannel.ts` — `RTCDataChannel`, its configuration and the read-only
  `priority` getter.
- `rtp.ts` — `RTCRtpSender`, `RTCRtpReceiver`, `RTCRtpTransceiver` and the
  `RTCRtpEncodingParameters` conversion with `priority`, `networkPriority` and
  `scalabilityMode`, plus `RTCRtpSendParameters.degradationPreference`, the
  sender track, `setCodecPreferences()` and the encoding-to-codec mode
  fallback. The three RTP classes are installed as page globals.
- `media.ts` — the loopback media model of `mst-content-hint/` (the virtual
  video profile and `getStats()` report of a negotiated loopback sender) and
  the `webrtc-svc/` frame source: the receiver track borrows the sender
  track's live canvas source, the video element reads its size and pixels, and
  `drawImage(video)` snapshots the current canvas frame.
- `sdp.ts` — the private loopback SDP lines (`a=zip-encoding:`,
  `a=zip-datachannel:`, `a=identity:` and `a=zip-session:`) and their parser.
- `bridge.rs` — the host bridge functions and the event pump.
- `types.rs` — `IceBridge`, `IceCandidate`, `IceParameters` and `IceEvent`.

`src/webrtc/index.ts` is one bundle in `scripts/bundles.json`. The module is
installed lazily on first access in page and frame realms, and it runs in the
realm that owns the object.

`RTCRtpSender.getCapabilities(kind)` and `RTCRtpReceiver.getCapabilities(kind)`
return the codec list of `shared/webrtc-codecs.ts`: `audio/opus` and
`video/VP8`, `video/VP9`, `video/H264`, `video/AV1`. The file also holds the
per-codec scalability mode table of the SVC extension. The Media Capabilities
module imports the same list for `type: 'webrtc'`, so both APIs agree on which
WebRTC codecs and modes are supported.

## Invariants

- The realm owns no socket and no network dependency. Every gather, start,
  candidate and stop call goes to the host through `IceBridge`; the host
  reports candidates, state changes, the selected pair and errors back as
  events.
- `IceBridge::take_event` is drained by `ScriptRealm::pump`. The script queue
  dispatches one event per microtask, so page continuations run between two
  events, in the order the host pushed them.
- `stop()` clears the selected pair synchronously and fires no later event; a
  closed or stopped transport drops any queued event.
- The host owns the sockets, the STUN codec and the role conflict; the realm
  owns the state values (`new`, `gathering`, `checking`, `connected`,
  `complete`, `closed`) and the validation errors (`TypeError`,
  `InvalidStateError`, `SyntaxError`, `OperationError`).
- The IdP proxy script is fetched by the host through `__zipIdentityLoad` and
  runs in a function scope of the page realm with a constructed `location` and
  the `rtcIdentityProvider` registrar. `setIdentityProvider` stores the
  provider; `getIdentityAssertion` calls `generateAssertion`; an offer or
  answer carries the base64 `a=identity:` line; `setRemoteDescription` calls
  `validateAssertion` and compares the assertion target with `peerIdentity`.
- A loopback offer carries `a=zip-session:`; the two ends are linked once the
  second end applies the session, and both become `connectionState`
  `connected` after the answer exchange. `getStats()` reports the virtual
  `transport` and `inbound-rtp` entries from the linked sender's live track,
  encodings and degradation preference. `degradationPreference` is sender
  state: unset it is absent from `getParameters()`, set it is one of the four
  enum strings, and an invalid value throws `TypeError` in `setParameters()`.
- `scalabilityMode` follows `webrtc-svc.idl`: an absent mode stays absent in
  `getParameters()`, a known mode round-trips through `setParameters()`, and
  an unknown mode throws `OperationError` from `addTransceiver()`. When the
  receiver sets a codec preference, the answer replaces a sender mode that
  the codec cannot do with a mode of that codec; a codec that supports the
  mode keeps it. Media Capabilities reports a `type: 'webrtc'` video
  configuration with an unsupported mode as unsupported.

## Limits

The transport covers the `webrtc-ice/` case: one IPv4 loopback host candidate,
STUN Binding checks between transports in the same process and in-band role
conflict. It does not cover IPv6 candidates, STUN/TURN server gathering, TURN
relay, peer-reflexive candidates, check retransmission or media. The WebIDL
metadata for `RTCIceTransport` is not registered with the bindings helper yet.

`RTCPeerConnection` covers only what the `webrtc-priority/`,
`webrtc-identity/` and `mst-content-hint/` files drive. It signals on a private
loopback SDP (`a=zip-encoding:`, `a=zip-datachannel:`, `a=zip-session:`), not on
JSEP SDP. It has no media transport, no DTLS or SRTP, no ICE gathering on the
peer connection, no `pranswer`, no renegotiation and no rollback after an answer.
`RTCRtpSender.track` is the track passed to `addTransceiver(track)`.
`RTCDataChannel.priority`, `RTCDataChannelInit.priority`,
`RTCRtpEncodingParameters.priority` (default `low`), `networkPriority` and
`RTCRtpSendParameters.degradationPreference` follow `webrtc-priority.idl` and
`mst-content-hint.idl`; an invalid enum value throws `TypeError`. The WebIDL
metadata for the peer connection objects is not registered with the bindings
helper yet, so `idlharness` still rejects them.

The media model of `mst-content-hint/` is a deterministic signal, not an
encoder: it has no frames, no codec and no congestion controller. The virtual
sender runs at 10 fps with a 1 Mbit/s ceiling from its track size, reduces the
width under a `maxBitrate` cut for `maintain-framerate` (or the frame rate for
`maintain-resolution`; `balanced` reduces both), and reports through
`getStats()`; `maintain-framerate-and-resolution` keeps the size and rate.

The `webrtc-svc/` media path is a loopback frame model, not a real codec: the
canvas capture track samples the source canvas, the receiver track borrows
that source, `HTMLVideoElement.srcObject` exposes `videoWidth`/`videoHeight`
and fires `loadedmetadata`, and canvas `drawImage(video)` reads the current
pixels. No VP8, VP9, AV1 or H264 encoding or decoding happens; the tests check
the scalability mode and the frame pixels, not encoded bytes.

The identity surface covers the `webrtc-identity/` tests, with these limits:
- `RTCError` is a `DOMException` subclass that carries plain writable
  `idpLoginUrl` and `idpErrorInfo` fields instead of WebIDL metadata.
- The IdP proxy runs in the page realm, not in its own worker realm.
- Identity lines always carry empty contents because the loopback SDP has no
  certificate fingerprints, and the stream tracks report `isolated` as false
  with an `isolationchange` handler.
- Two pinned `RTCPeerConnection-peerIdentity.https.html` tests fail on upstream
  test defects: the validation-mismatch test uses the nonstandard DOMException
  name `IdpError` that `testharness.js` rejects as a test bug, and the success
  test loads the missing fixture `idp-test.js` and compares the lowercase typo
  `pc2.peeridentity` against the promise. The other four tests in the file pass.
