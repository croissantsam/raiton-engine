// Identity operations of RTCPeerConnection.
import {
  decodeAssertionResult,
  encodeAssertionResult,
  failureFromThrown,
  requirePeerConnection,
  hostWithoutPort,
  identityDomainOf,
  IdentityFailure,
  loadIdentityProvider,
  operationError,
  pageLocation,
  rtcerrorFor,
  RTCIdentityAssertion,
  validateAssertionWith,
  generateAssertionWith,
  type IdentityHandle,
  type ParsedAssertionResult,
} from './identity';
import { contentsOf } from './sdp';
import { domError } from './support';
import { readDictionary } from './peer-helpers';
import type { RTCPeerConnection } from './peer';

// Replaces the `peerIdentity` promise with a fresh unresolved instance. The
// page keeps the old promise object, so its rejection stays observable.
export function resetPeerIdentity(peer: RTCPeerConnection): void {
  let resolve: ((value: RTCIdentityAssertion) => void) | null = null;
  let reject: ((reason: unknown) => void) | null = null;
  const promise = new Promise<RTCIdentityAssertion>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  void promise.catch(() => {});
  peer.__peerIdentityPromise = promise;
  peer.__peerIdentityResolve = resolve;
  peer.__peerIdentityReject = reject;
}

export function applyFailureFields(peer: RTCPeerConnection, failure: IdentityFailure): void {
  if (failure.loginUrl !== null) peer.__idpLoginUrl = failure.loginUrl;
  if (failure.errorInfo !== null) peer.__idpErrorInfo = failure.errorInfo;
}

export function loadProviderFor(
  peer: RTCPeerConnection,
  provider: string,
  protocol: string,
): IdentityHandle {
  const key = `${provider}\u001f${protocol}`;
  if (peer.__identityHandle !== null && peer.__identityHandleKey === key) {
    return peer.__identityHandle;
  }
  const handle = loadIdentityProvider(provider, protocol);
  peer.__identityHandle = handle;
  peer.__identityHandleKey = key;
  return handle;
}

export function setIdentityProviderOn(
  peer: RTCPeerConnection,
  provider: unknown,
  options: unknown,
  argCount: number,
): void {
  requirePeerConnection(peer, 'setIdentityProvider');
  if (argCount < 1) {
    throw new TypeError(
      "Failed to execute 'setIdentityProvider' on 'RTCPeerConnection': 1 argument required, but only 0 present.",
    );
  }
  if (peer.signalingState === 'closed') {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'setIdentityProvider' on 'RTCPeerConnection': the connection is closed.",
    );
  }
  const providerText = String(provider);
  const dict = readDictionary(options, 'RTCIdentityProviderOptions');
  const protocol = dict['protocol'] === undefined ? 'default' : String(dict['protocol']);
  const usernameHint =
    dict['usernameHint'] === undefined || dict['usernameHint'] === null
      ? null
      : String(dict['usernameHint']);
  const peerIdentity =
    dict['peerIdentity'] === undefined || dict['peerIdentity'] === null
      ? null
      : String(dict['peerIdentity']);
  const previous = peer.__identityProvider;
  if (
    previous !== null &&
    previous.provider === providerText &&
    previous.protocol === protocol &&
    previous.usernameHint === usernameHint &&
    previous.peerIdentity === peerIdentity
  ) {
    return;
  }
  peer.__identityProvider = {
    provider: providerText,
    protocol,
    usernameHint,
    peerIdentity,
  };
  // A provider change discards the stored assertion and its loaded proxy.
  peer.__identityAssertion = null;
  peer.__identityHandle = null;
  peer.__identityHandleKey = '';
}

export function getConfigurationFor(peer: RTCPeerConnection): Record<string, unknown> {
  const config: Record<string, unknown> = {};
  if (peer.__peerIdentityTarget !== null) {
    config['peerIdentity'] = peer.__peerIdentityTarget;
  }
  return config;
}

export async function generateIdentityFor(
  peer: RTCPeerConnection,
  contents: string,
): Promise<ParsedAssertionResult> {
  const provider = peer.__identityProvider;
  if (provider === null) {
    throw operationError('no identity provider is set');
  }
  let handle: IdentityHandle;
  try {
    handle = loadProviderFor(peer, provider.provider, provider.protocol);
  } catch (error) {
    const failure = failureFromThrown(error);
    applyFailureFields(peer, failure);
    throw failure;
  }
  const options: Record<string, unknown> = { protocol: provider.protocol };
  if (provider.usernameHint !== null) options['usernameHint'] = provider.usernameHint;
  const peers = provider.peerIdentity ?? peer.__peerIdentityTarget;
  if (peers !== null) options['peerIdentity'] = peers;
  const location = pageLocation();
  try {
    return await generateAssertionWith(handle, contents, location.origin, options);
  } catch (error) {
    const failure = failureFromThrown(error);
    // The IdP builds its login URL from the origin argument of generation;
    // the identity error carries it on the IdP origin.
    if (
      failure.loginUrl !== null &&
      location.origin !== '' &&
      handle.origin !== location.origin &&
      failure.loginUrl.startsWith(location.origin)
    ) {
      failure.loginUrl = handle.origin + failure.loginUrl.slice(location.origin.length);
    }
    applyFailureFields(peer, failure);
    throw failure;
  }
}

export async function getIdentityAssertionFor(peer: RTCPeerConnection): Promise<string> {
  requirePeerConnection(peer, 'getIdentityAssertion');
  if (peer.signalingState === 'closed') {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'getIdentityAssertion' on 'RTCPeerConnection': the connection is closed.",
    );
  }
  if (peer.__identityProvider === null) {
    throw domError(
      'InvalidStateError',
      "Failed to execute 'getIdentityAssertion' on 'RTCPeerConnection': no identity provider is set.",
    );
  }
  if (peer.__identityAssertion !== null) return peer.__identityAssertion;
  try {
    const result = await generateIdentityFor(peer, contentsOf(''));
    const encoded = encodeAssertionResult(result);
    peer.__identityAssertion = encoded;
    return encoded;
  } catch (error) {
    if (error instanceof IdentityFailure) {
      if (error.kind === 'invalid') {
        throw operationError('The identity provider returned an invalid assertion result.');
      }
      throw rtcerrorFor(error);
    }
    throw error;
  }
}

// Decodes and validates one `a=identity:` assertion of a remote offer.
//
// With a target peer identity the caller awaits this method and gets the
// mapped error. Without a target, `setRemoteDescription` succeeds at once:
// the old `peerIdentity` promise rejects and a fresh unresolved promise
// replaces it, so a later offer can validate.
export async function validateIdentityFor(
  peer: RTCPeerConnection,
  encoded: string,
  sdp: string,
  hasTarget: boolean,
): Promise<void> {
  try {
    if (peer.signalingState === 'closed') return;
    const decoded = decodeAssertionResult(encoded);
    if (decoded === null) throw new IdentityFailure('invalid');
    const handle = loadProviderFor(peer, decoded.idp.domain, decoded.idp.protocol);
    const location = pageLocation();
    const validation = await validateAssertionWith(handle, decoded.assertion, location.origin);
    if (identityDomainOf(validation.identity) !== hostWithoutPort(decoded.idp.domain)) {
      throw new IdentityFailure('invalid');
    }
    if (validation.contents !== contentsOf(sdp)) {
      throw new IdentityFailure('contents');
    }
    if (
      hasTarget &&
      peer.__peerIdentityTarget !== null &&
      validation.identity !== peer.__peerIdentityTarget
    ) {
      throw new IdentityFailure('invalid');
    }
    peer.__peerIdentityTarget = validation.identity;
    const assertion = new RTCIdentityAssertion(decoded.idp.domain, validation.identity);
    const resolve = peer.__peerIdentityResolve;
    peer.__peerIdentityResolve = null;
    peer.__peerIdentityReject = null;
    if (resolve !== null) resolve(assertion);
  } catch (error) {
    const failure = error instanceof IdentityFailure ? error : failureFromThrown(error);
    applyFailureFields(peer, failure);
    const peerError =
      failure.kind === 'invalid' || failure.kind === 'contents'
        ? operationError('Failed to validate the remote identity assertion.')
        : rtcerrorFor(failure);
    const reject = peer.__peerIdentityReject;
    peer.__peerIdentityResolve = null;
    peer.__peerIdentityReject = null;
    if (reject !== null) reject(peerError);
    if (!hasTarget) {
      resetPeerIdentity(peer);
    }
    if (failure.kind === 'contents') {
      throw domError(
        'IdpError',
        'The validated identity contents do not match the remote description.',
      );
    }
    throw peerError;
  }
}
