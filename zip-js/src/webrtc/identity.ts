// Identity for WebRTC 1.0: `RTCError`, `RTCIdentityAssertion`, the IdP proxy
// loader and the assertion helpers shared by `RTCPeerConnection`.
//
// The IdP proxy script is loaded through the host (`__zipIdentityLoad`) and
// evaluated in a function scope with its own `location` and an
// `rtcIdentityProvider` registrar. Zip has no worker runtime for the proxy
// global scope yet: the script reads the page realm globals (`URL`,
// `RTCError`, `Promise`) and sees the page realm identity. The limits are in
// `docs/conformance/gaps.md`.

import { host as zipHost } from 'zip:host';
import { domError, installGlobal } from './support';

interface IdentityLoadHost {
  __zipIdentityLoad?: (
    url: string,
    client: string,
  ) => { ok?: unknown; text?: unknown; url?: unknown } | null | undefined;
}

const bridgeHost = zipHost as unknown as IdentityLoadHost;

/// One registered identity provider as the proxy exposes it.
export interface IdentityProvider {
  generateAssertion?: unknown;
  validateAssertion?: unknown;
}

/// One loaded IdP proxy together with the origin of its script.
export interface IdentityHandle {
  provider: IdentityProvider;
  origin: string;
  url: string;
}

/// The failure categories of the identity procedures.
export type IdentityFailureKind =
  | 'load'
  | 'bad-script'
  | 'execution'
  | 'need-login'
  | 'invalid'
  | 'contents';

/// A typed identity failure before it becomes an `RTCError` or DOMException.
export class IdentityFailure extends Error {
  kind: IdentityFailureKind;
  errorInfo: string | null;
  loginUrl: string | null;
  status: number | null;

  constructor(
    kind: IdentityFailureKind,
    errorInfo: string | null = null,
    loginUrl: string | null = null,
    status: number | null = null,
  ) {
    super(kind);
    this.kind = kind;
    this.errorInfo = errorInfo;
    this.loginUrl = loginUrl;
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// RTCError

interface RTCErrorState {
  errorDetail: string;
  httpRequestStatusCode: number | null;
}

const RTC_ERROR_STATES = new WeakMap<object, RTCErrorState>();

const IDP_ERROR_DETAILS = new Set([
  'idp-bad-script-failure',
  'idp-execution-failure',
  'idp-load-failure',
  'idp-need-login',
  'idp-timeout',
  'idp-tls-failure',
  'idp-token-expired',
  'idp-token-invalid',
]);

type RTCErrorCtor = {
  (this: unknown, init: unknown, message?: unknown): Error;
  new (init: unknown, message?: unknown): Error;
  prototype: object;
};

// `RTCError` extends `DOMException`. `mock-idp.js` calls it with the detail
// string as the first argument, so the constructor accepts both that string
// and the `RTCErrorInit` dictionary of `webrtc.idl`.
export const RTCError = function RTCError(this: unknown, init: unknown, message?: unknown): Error {
  if (new.target === undefined) {
    throw new TypeError("Class constructor RTCError cannot be invoked without 'new'");
  }
  let detail = 'idp-execution-failure';
  let status: number | null = null;
  if (typeof init === 'string') {
    detail = init;
  } else if (init !== null && typeof init === 'object') {
    const dict = init as Record<string, unknown>;
    const rawDetail = dict['errorDetail'];
    if (rawDetail !== undefined && rawDetail !== null) detail = String(rawDetail);
    const rawStatus = dict['httpRequestStatusCode'];
    if (rawStatus !== undefined && rawStatus !== null) {
      const number = Number(rawStatus);
      if (Number.isFinite(number) && Math.floor(number) === number) status = number;
    }
  }
  if (!IDP_ERROR_DETAILS.has(detail)) {
    // The WebIDL enum is closed; keep the given text so a caller reads it back.
  }
  const text = message === undefined ? '' : String(message);
  const error = Reflect.construct(
    DOMException as unknown as new (message?: unknown, name?: unknown) => Error,
    [text, detail],
    new.target,
  );
  RTC_ERROR_STATES.set(error, { errorDetail: detail, httpRequestStatusCode: status });
  const record = error as unknown as Record<string, unknown>;
  record['idpLoginUrl'] = null;
  record['idpErrorInfo'] = null;
  return error;
} as unknown as RTCErrorCtor;

function rtcerrorStateOf(value: unknown, name: string): RTCErrorState {
  if (value === null || typeof value !== 'object') {
    throw new TypeError(`Failed to execute '${name}' on 'RTCError': Illegal invocation`);
  }
  const state = RTC_ERROR_STATES.get(value as object);
  if (state === undefined) {
    throw new TypeError(`Failed to execute '${name}' on 'RTCError': Illegal invocation`);
  }
  return state;
}

export class RTCErrorEvent extends Event {
  readonly error: unknown;

  constructor(type: string, init?: { error?: unknown }) {
    super(String(type));
    this.error = init?.error ?? null;
  }
}

// ---------------------------------------------------------------------------
// RTCIdentityAssertion

interface AssertionState {
  idp: string;
  name: string;
}

const ASSERTION_STATES = new WeakMap<object, AssertionState>();

export class RTCIdentityAssertion {
  constructor(idp: unknown, name: unknown) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'RTCIdentityAssertion': 2 arguments required.");
    }
    ASSERTION_STATES.set(this, { idp: String(idp), name: String(name) });
  }
}

function assertionStateOf(value: unknown, name: string): AssertionState {
  if (value === null || typeof value !== 'object') {
    throw new TypeError(
      `Failed to execute '${name}' on 'RTCIdentityAssertion': Illegal invocation`,
    );
  }
  const state = ASSERTION_STATES.get(value as object);
  if (state === undefined) {
    throw new TypeError(
      `Failed to execute '${name}' on 'RTCIdentityAssertion': Illegal invocation`,
    );
  }
  return state;
}

// ---------------------------------------------------------------------------
// WebIDL property helpers

/// Defines one enumerable WebIDL attribute accessor on a prototype.
export function defineIdlAttribute(
  proto: object,
  name: string,
  getter: (this: unknown) => unknown,
  setter?: (this: unknown, value: unknown) => void,
): void {
  const get = function (this: unknown): unknown {
    return getter.call(this);
  };
  Object.defineProperty(get, 'name', { value: `get ${name}`, configurable: true });
  const descriptor: PropertyDescriptor = {
    get,
    enumerable: true,
    configurable: true,
  };
  if (setter !== undefined) {
    const set = function (this: unknown, value: unknown): void {
      setter.call(this, value);
    };
    Object.defineProperty(set, 'name', { value: `set ${name}`, configurable: true });
    descriptor.set = set;
  }
  Object.defineProperty(proto, name, descriptor);
}

/// Makes an existing prototype method enumerable, as WebIDL operations are.
export function makeIdlOperationsEnumerable(proto: object, names: string[]): void {
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (descriptor !== undefined && descriptor.configurable === true) {
      Object.defineProperty(proto, name, { ...descriptor, enumerable: true });
    }
  }
}

const PEER_INSTANCES = new WeakSet<object>();

/// Marks one constructed `RTCPeerConnection` as a genuine platform object.
export function brandPeerConnection(value: object): void {
  PEER_INSTANCES.add(value);
}

/// Reports whether one receiver is a constructed `RTCPeerConnection`.
export function isPeerConnection(value: unknown): boolean {
  return value !== null && typeof value === 'object' && PEER_INSTANCES.has(value);
}

function illegalPeerOperation(operation: string): TypeError {
  return new TypeError(
    `Failed to execute '${operation}' on 'RTCPeerConnection': Illegal invocation`,
  );
}

/// Throws the TypeError of an operation called on a non-peer receiver.
export function requirePeerConnection(value: unknown, operation: string): void {
  if (!isPeerConnection(value)) throw illegalPeerOperation(operation);
}

/// Adds the `webrtc-identity.idl` partial members to `RTCPeerConnection.prototype`.
export function installPeerIdentitySurface(proto: object): void {
  defineIdlAttribute(proto, 'peerIdentity', function (this: unknown) {
    if (!isPeerConnection(this)) return Promise.reject(illegalPeerOperation('peerIdentity'));
    return (this as { __peerIdentityPromise: Promise<RTCIdentityAssertion> }).__peerIdentityPromise;
  });
  const peerIdentityGetter = Object.getOwnPropertyDescriptor(proto, 'peerIdentity')?.get;
  if (typeof peerIdentityGetter === 'function') {
    Object.defineProperty(peerIdentityGetter, '__zipPromiseGetter', {
      value: true,
      configurable: true,
    });
  }
  defineIdlAttribute(proto, 'idpLoginUrl', function (this: unknown) {
    if (!isPeerConnection(this)) throw illegalPeerOperation('idpLoginUrl');
    return (this as { __idpLoginUrl: string | null }).__idpLoginUrl;
  });
  defineIdlAttribute(proto, 'idpErrorInfo', function (this: unknown) {
    if (!isPeerConnection(this)) throw illegalPeerOperation('idpErrorInfo');
    return (this as { __idpErrorInfo: string | null }).__idpErrorInfo;
  });
  makeIdlOperationsEnumerable(proto, ['setIdentityProvider', 'getIdentityAssertion']);
  const setIdentityProvider = Object.getOwnPropertyDescriptor(proto, 'setIdentityProvider')?.value;
  if (typeof setIdentityProvider === 'function') {
    Object.defineProperty(setIdentityProvider, 'length', { value: 1, configurable: true });
  }
  const getIdentityAssertion = Object.getOwnPropertyDescriptor(
    proto,
    'getIdentityAssertion',
  )?.value;
  if (typeof getIdentityAssertion === 'function') {
    Object.defineProperty(getIdentityAssertion, 'length', { value: 0, configurable: true });
  }
}

/// Installs the globals of `webrtc-identity.idl` into one realm.
export function installIdentity(): void {
  Object.setPrototypeOf(RTCError, DOMException);
  const prototype = Object.create(
    (DOMException as unknown as { prototype: object }).prototype,
  ) as object;
  RTCError.prototype = prototype;
  Object.defineProperty(RTCError, 'prototype', { writable: false });
  Object.defineProperty(RTCError, 'length', { value: 1, configurable: true });
  Object.defineProperty(RTCError, 'name', {
    value: 'RTCError',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(prototype, 'constructor', {
    value: RTCError,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(prototype, Symbol.toStringTag, {
    value: 'RTCError',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  defineIdlAttribute(prototype, 'errorDetail', function (this: unknown) {
    return rtcerrorStateOf(this, 'errorDetail').errorDetail;
  });
  defineIdlAttribute(prototype, 'httpRequestStatusCode', function (this: unknown) {
    return rtcerrorStateOf(this, 'httpRequestStatusCode').httpRequestStatusCode;
  });

  defineIdlAttribute(
    RTCIdentityAssertion.prototype,
    'idp',
    function (this: unknown) {
      return assertionStateOf(this, 'idp').idp;
    },
    function (this: unknown, value: unknown) {
      const state = assertionStateOf(this, 'idp');
      state.idp = String(value);
    },
  );
  defineIdlAttribute(
    RTCIdentityAssertion.prototype,
    'name',
    function (this: unknown) {
      return assertionStateOf(this, 'name').name;
    },
    function (this: unknown, value: unknown) {
      const state = assertionStateOf(this, 'name');
      state.name = String(value);
    },
  );

  Object.defineProperty(RTCIdentityAssertion.prototype, Symbol.toStringTag, {
    value: 'RTCIdentityAssertion',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  installGlobal('RTCError', RTCError);
  installGlobal('RTCErrorEvent', RTCErrorEvent);
  installGlobal('RTCIdentityAssertion', RTCIdentityAssertion);
}

// ---------------------------------------------------------------------------
// Origin and IdP proxy loading

interface PageLocationInfo {
  href: string;
  protocol: string;
  origin: string;
}

/// Reads the page location fields the identity procedures need.
export function pageLocation(): PageLocationInfo {
  const location = (
    globalThis as unknown as {
      location?: { href?: unknown; protocol?: unknown; origin?: unknown };
    }
  ).location;
  const href = typeof location?.href === 'string' ? location.href : '';
  let protocol = typeof location?.protocol === 'string' ? location.protocol : '';
  if (protocol === '') protocol = href.startsWith('http://') ? 'http:' : 'https:';
  let origin = typeof location?.origin === 'string' ? location.origin : '';
  if (origin === '' && href !== '') {
    const schemeEnd = href.indexOf('://');
    if (schemeEnd >= 0) {
      const rest = href.slice(schemeEnd + 3);
      const slash = rest.indexOf('/');
      origin = `${href.slice(0, schemeEnd)}://${slash >= 0 ? rest.slice(0, slash) : rest}`;
    }
  }
  return { href, protocol, origin };
}

/// Builds the well-known URL of one IdP proxy protocol.
export function identityProviderUrl(provider: string, protocol: string): string {
  const location = pageLocation();
  return `${location.protocol}//${provider}/.well-known/idp-proxy/${protocol}`;
}

interface IdentityLocation {
  href: string;
  origin: string;
  host: string;
  hostname: string;
  port: string;
  protocol: string;
  pathname: string;
  search: string;
  toString(): string;
}

function locationForUrl(url: string): IdentityLocation {
  const schemeEnd = url.indexOf('://');
  const scheme = schemeEnd >= 0 ? `${url.slice(0, schemeEnd)}:` : 'https:';
  const afterScheme = schemeEnd >= 0 ? url.slice(schemeEnd + 3) : url;
  const pathStart = afterScheme.indexOf('/');
  const authority = pathStart >= 0 ? afterScheme.slice(0, pathStart) : afterScheme;
  const pathAndQuery = pathStart >= 0 ? afterScheme.slice(pathStart) : '/';
  const queryIndex = pathAndQuery.indexOf('?');
  const pathname = queryIndex >= 0 ? pathAndQuery.slice(0, queryIndex) : pathAndQuery;
  const search = queryIndex >= 0 ? pathAndQuery.slice(queryIndex) : '';
  const colon = authority.indexOf(':');
  const hostname = colon >= 0 ? authority.slice(0, colon) : authority;
  const port = colon >= 0 ? authority.slice(colon + 1) : '';
  const origin = `${scheme}//${authority}`;
  return {
    href: url,
    origin,
    host: authority,
    hostname,
    port,
    protocol: scheme,
    pathname,
    search,
    toString(): string {
      return url;
    },
  };
}

type ScriptFactory = (location: unknown, registrar: unknown) => void;

/// Loads and instantiates one IdP proxy script.
///
/// Throws an [`IdentityFailure`] with kind `load` when the script cannot be
/// loaded, and `bad-script` when it does not parse, throws, or does not
/// register both callbacks.
export function loadIdentityProvider(providerHost: string, protocol: string): IdentityHandle {
  const url = identityProviderUrl(providerHost, protocol);
  const load = bridgeHost.__zipIdentityLoad;
  if (typeof load !== 'function') {
    throw new IdentityFailure('load');
  }
  const location = pageLocation();
  const response = load(url, location.href);
  if (
    response === null ||
    response === undefined ||
    typeof response !== 'object' ||
    response.ok !== true ||
    typeof response.text !== 'string'
  ) {
    throw new IdentityFailure('load');
  }
  const idpLocation = locationForUrl(url);
  let registered: IdentityProvider | null = null;
  const registrar = {
    register(entry: unknown): void {
      if (registered !== null) return;
      if (entry === null || typeof entry !== 'object') return;
      registered = entry as IdentityProvider;
    },
  };
  let factory: ScriptFactory;
  try {
    const FunctionCtor = Function as unknown as (...args: string[]) => ScriptFactory;
    factory = FunctionCtor('location', 'rtcIdentityProvider', response.text);
  } catch {
    throw new IdentityFailure('bad-script');
  }
  try {
    factory(idpLocation, registrar);
  } catch {
    throw new IdentityFailure('bad-script');
  }
  const provider = registered as IdentityProvider | null;
  if (
    provider === null ||
    typeof provider.generateAssertion !== 'function' ||
    typeof provider.validateAssertion !== 'function'
  ) {
    throw new IdentityFailure('bad-script');
  }
  return { provider, origin: idpLocation.origin, url };
}

// ---------------------------------------------------------------------------
// Assertion generation and validation

/// One decoded identity assertion result.
export interface ParsedAssertionResult {
  idp: { domain: string; protocol: string };
  assertion: string;
}

/// One decoded identity validation result.
export interface ParsedValidationResult {
  identity: string;
  contents: string;
}

/// Converts one `RTCIdentityAssertionResult` dictionary, or `null` when a
/// required member is missing.
export function parseAssertionResultValue(value: unknown): ParsedAssertionResult | null {
  if (value === null || typeof value !== 'object') return null;
  const dict = value as Record<string, unknown>;
  const assertion = dict['assertion'];
  if (assertion === undefined || assertion === null) return null;
  const idp = dict['idp'];
  if (idp === null || typeof idp !== 'object') return null;
  const idpDict = idp as Record<string, unknown>;
  const domain = idpDict['domain'];
  if (domain === undefined || domain === null) return null;
  const protocol =
    idpDict['protocol'] === undefined || idpDict['protocol'] === null
      ? 'default'
      : String(idpDict['protocol']);
  return {
    idp: { domain: String(domain), protocol },
    assertion: String(assertion),
  };
}

/// Converts one `RTCIdentityValidationResult` dictionary, or `null` when a
/// required member is missing.
export function parseValidationResultValue(value: unknown): ParsedValidationResult | null {
  if (value === null || typeof value !== 'object') return null;
  const dict = value as Record<string, unknown>;
  const identity = dict['identity'];
  const contents = dict['contents'];
  if (identity === undefined || identity === null) return null;
  if (contents === undefined || contents === null) return null;
  return { identity: String(identity), contents: String(contents) };
}

/// Turns an error thrown by an IdP callback into a typed failure.
export function failureFromThrown(error: unknown): IdentityFailure {
  if (error instanceof IdentityFailure) return error;
  let errorInfo: string | null = null;
  if (error !== null && typeof error === 'object') {
    const rawInfo = (error as { idpErrorInfo?: unknown }).idpErrorInfo;
    if (typeof rawInfo === 'string') errorInfo = rawInfo;
  }
  if (error instanceof RTCError) {
    const detail = rtcerrorStateOf(error, 'errorDetail').errorDetail;
    const status = rtcerrorStateOf(error, 'httpRequestStatusCode').httpRequestStatusCode;
    const record = error as unknown as Record<string, unknown>;
    const loginUrl = typeof record['idpLoginUrl'] === 'string' ? record['idpLoginUrl'] : null;
    if (typeof record['idpErrorInfo'] === 'string') errorInfo = record['idpErrorInfo'];
    if (detail === 'idp-need-login') {
      return new IdentityFailure('need-login', errorInfo, loginUrl, status);
    }
    if (detail === 'idp-load-failure') {
      return new IdentityFailure('load', errorInfo, loginUrl, status);
    }
    if (detail === 'idp-bad-script-failure') {
      return new IdentityFailure('bad-script', errorInfo, loginUrl, status);
    }
    return new IdentityFailure('execution', errorInfo, loginUrl, status);
  }
  return new IdentityFailure('execution', errorInfo);
}

/// Builds the `RTCError` the page sees for one identity failure.
export function rtcerrorFor(failure: IdentityFailure): Error {
  const detail =
    failure.kind === 'load'
      ? 'idp-load-failure'
      : failure.kind === 'bad-script'
        ? 'idp-bad-script-failure'
        : failure.kind === 'need-login'
          ? 'idp-need-login'
          : 'idp-execution-failure';
  const error = new RTCError(
    failure.status === null
      ? { errorDetail: detail }
      : { errorDetail: detail, httpRequestStatusCode: failure.status },
    `The identity provider failed with ${detail}.`,
  );
  const record = error as unknown as Record<string, unknown>;
  if (failure.loginUrl !== null) record['idpLoginUrl'] = failure.loginUrl;
  if (failure.errorInfo !== null) record['idpErrorInfo'] = failure.errorInfo;
  return error;
}

/// Calls `generateAssertion` on one loaded proxy.
export async function generateAssertionWith(
  handle: IdentityHandle,
  contents: string,
  origin: string,
  options: Record<string, unknown>,
): Promise<ParsedAssertionResult> {
  const callback = handle.provider.generateAssertion as (
    contents: string,
    origin: string,
    options: Record<string, unknown>,
  ) => unknown;
  let raw: unknown;
  try {
    raw = await Promise.resolve(callback(contents, origin, options));
  } catch (error) {
    throw failureFromThrown(error);
  }
  const result = parseAssertionResultValue(raw);
  if (result === null) throw new IdentityFailure('invalid');
  return result;
}

/// Calls `validateAssertion` on one loaded proxy.
export async function validateAssertionWith(
  handle: IdentityHandle,
  assertion: string,
  origin: string,
): Promise<ParsedValidationResult> {
  const callback = handle.provider.validateAssertion as (
    assertion: string,
    origin: string,
  ) => unknown;
  let raw: unknown;
  try {
    raw = await Promise.resolve(callback(assertion, origin));
  } catch (error) {
    throw failureFromThrown(error);
  }
  const result = parseValidationResultValue(raw);
  if (result === null) throw new IdentityFailure('invalid');
  return result;
}

/// Base64-encodes one assertion result as `getIdentityAssertion` returns it.
export function encodeAssertionResult(result: ParsedAssertionResult): string {
  const json = JSON.stringify({
    idp: { domain: result.idp.domain, protocol: result.idp.protocol },
    assertion: result.assertion,
  });
  return btoa(json);
}

/// Decodes one base64 assertion string, or `null` when it is not valid.
export function decodeAssertionResult(encoded: string): ParsedAssertionResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(atob(encoded));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object') return null;
  const dict = parsed as Record<string, unknown>;
  const idp = dict['idp'];
  if (idp === null || typeof idp !== 'object') return null;
  const idpDict = idp as Record<string, unknown>;
  const domain = idpDict['domain'];
  const assertion = dict['assertion'];
  if (domain === undefined || domain === null) return null;
  if (assertion === undefined || assertion === null) return null;
  const protocol =
    idpDict['protocol'] === undefined || idpDict['protocol'] === null
      ? 'default'
      : String(idpDict['protocol']);
  return {
    idp: { domain: String(domain), protocol },
    assertion: String(assertion),
  };
}

/// Returns the DOMException of one invalid identity operation.
export function operationError(message: string): DOMException {
  return domError('OperationError', message);
}

/// Returns the domain of an identity string such as `alice@example.test`.
export function identityDomainOf(identity: string): string {
  const at = identity.lastIndexOf('@');
  return at >= 0 ? identity.slice(at + 1) : '';
}

/// Returns one provider host without its port.
export function hostWithoutPort(host: string): string {
  const colon = host.indexOf(':');
  return colon >= 0 ? host.slice(0, colon) : host;
}
