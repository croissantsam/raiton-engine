// `RTCConfiguration` conversion and the `getConfiguration()` copy.
//
// The configuration follows the dictionary of `webrtc.idl`: iceServers,
// iceTransportPolicy, bundlePolicy, rtcpMuxPolicy, iceCandidatePoolSize,
// certificates and peerIdentity. The ICE agents are still loopback-only, so
// the values are validated and stored, not used for real network transport.

import { certificateExpires, isCertificate, type RTCCertificate } from './certificate';
import { domError } from './support';

export interface IceServerConfig {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface PeerConfiguration {
  iceServers: IceServerConfig[];
  iceTransportPolicy: 'all' | 'relay';
  bundlePolicy: 'balanced' | 'max-compat' | 'max-bundle';
  rtcpMuxPolicy: 'require';
  iceCandidatePoolSize: number;
  certificates: RTCCertificate[];
  peerIdentity: string | null;
}

export function defaultConfiguration(): PeerConfiguration {
  return {
    iceServers: [],
    iceTransportPolicy: 'all',
    bundlePolicy: 'balanced',
    rtcpMuxPolicy: 'require',
    iceCandidatePoolSize: 0,
    certificates: [],
    peerIdentity: null,
  };
}

function readDictionary(value: unknown, member: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object') {
    throw new TypeError(
      `Failed to convert the '${member}' dictionary: the value is not a dictionary.`,
    );
  }
  return value as Record<string, unknown>;
}

function readSequence(value: unknown, member: string): unknown[] {
  if (value === null || typeof value !== 'object') {
    throw new TypeError(`Failed to convert the '${member}' member: not a sequence.`);
  }
  const iterator = (value as { [Symbol.iterator]?: unknown })[Symbol.iterator];
  if (typeof iterator !== 'function') {
    throw new TypeError(`Failed to convert the '${member}' member: not a sequence.`);
  }
  return Array.from(value as Iterable<unknown>);
}

function isValidPort(text: string): boolean {
  if (!/^\d+$/.test(text)) return false;
  const port = Number(text);
  return port >= 1 && port <= 65535;
}

function hostValid(host: string): boolean {
  if (host === '') return false;
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end < 0) return false;
    const inside = host.slice(1, end);
    if (inside === '' || !inside.includes(':')) return false;
    if (end === host.length - 1) return true;
    if (host[end + 1] !== ':') return false;
    return isValidPort(host.slice(end + 2));
  }
  if (host.includes('[') || host.includes(']')) return false;
  const colon = host.indexOf(':');
  if (colon >= 0) {
    if (host.indexOf(':', colon + 1) >= 0) return false;
    const port = host.slice(colon + 1);
    if (!isValidPort(port)) return false;
    host = host.slice(0, colon);
  }
  if (host === '') return false;
  return /^[A-Za-z0-9._-]+$/.test(host);
}

function validateServerUrl(raw: string): string {
  const schemeMatch = /^(stuns?|turns?):(.*)$/i.exec(raw);
  if (schemeMatch === null) {
    throw domError('SyntaxError', 'The ICE server URL scheme is not supported.');
  }
  const scheme = (schemeMatch[1] ?? '').toLowerCase();
  let rest = schemeMatch[2] ?? '';
  if (rest === '') {
    throw domError('SyntaxError', 'The ICE server URL has no host.');
  }
  if (/[/\\#@]/.test(rest)) {
    throw domError('SyntaxError', 'The ICE server URL has invalid characters.');
  }
  const isTurn = scheme === 'turn' || scheme === 'turns';
  const question = rest.indexOf('?');
  if (question >= 0) {
    if (!isTurn) {
      throw domError('SyntaxError', 'A STUN URL has no query.');
    }
    const query = rest.slice(question + 1);
    rest = rest.slice(0, question);
    if (query !== 'transport=udp' && query !== 'transport=tcp') {
      throw domError('SyntaxError', 'The TURN transport is not valid.');
    }
  }
  if (!hostValid(rest)) {
    throw domError('SyntaxError', 'The ICE server URL host is not valid.');
  }
  return raw;
}

function convertIceServer(value: unknown): IceServerConfig {
  if (value === null || value === undefined || typeof value !== 'object') {
    throw new TypeError('An ICE server is not a dictionary.');
  }
  const dict = value as Record<string, unknown>;
  const rawUrls = dict['urls'];
  if (rawUrls === undefined) {
    throw new TypeError("An ICE server has no 'urls' member.");
  }
  let urls: string[];
  if (typeof rawUrls === 'string') {
    urls = [rawUrls];
  } else {
    const entries = readSequence(rawUrls, 'urls');
    urls = entries.map((entry) => String(entry));
  }
  if (urls.length === 0) {
    throw domError('SyntaxError', 'An ICE server has no URL.');
  }
  let hasTurn = false;
  for (const url of urls) {
    validateServerUrl(url);
    const scheme = url.slice(0, url.indexOf(':')).toLowerCase();
    if (scheme === 'turn' || scheme === 'turns') hasTurn = true;
  }
  const rawUsername = dict['username'];
  const rawCredential = dict['credential'];
  const username = rawUsername === undefined ? undefined : String(rawUsername);
  const credential = rawCredential === undefined ? undefined : String(rawCredential);
  if (hasTurn) {
    if (username === undefined || credential === undefined || credential === '') {
      throw domError(
        'InvalidAccessError',
        'A TURN server needs a username and a non-empty credential.',
      );
    }
    if (username.length > 509) {
      throw domError('InvalidAccessError', 'The TURN username is longer than 509 bytes.');
    }
  }
  const server: IceServerConfig = { urls };
  if (username !== undefined) server.username = username;
  if (credential !== undefined) server.credential = credential;
  return server;
}

function convertIceServers(value: unknown): IceServerConfig[] {
  if (value === undefined) return [];
  const entries = readSequence(value, 'iceServers');
  return entries.map(convertIceServer);
}

function convertEnum<T extends string>(
  value: unknown,
  defaultValue: T,
  allowed: readonly T[],
  member: string,
): T {
  if (value === undefined) return defaultValue;
  const text = String(value);
  if (!(allowed as readonly string[]).includes(text)) {
    throw new TypeError(`Failed to convert the '${member}' member: '${text}' is not valid.`);
  }
  return text as T;
}

function convertCandidatePoolSize(value: unknown): number {
  if (value === undefined) return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 255 || Math.floor(number) !== number) {
    throw new TypeError("Failed to convert the 'iceCandidatePoolSize' member: out of range.");
  }
  return number;
}

function convertCertificates(value: unknown): RTCCertificate[] | undefined {
  if (value === undefined) return undefined;
  const entries = readSequence(value, 'certificates');
  const result: RTCCertificate[] = [];
  for (const entry of entries) {
    if (!isCertificate(entry)) {
      if (entry === null || entry === undefined) {
        throw new TypeError('A configuration certificate is not an RTCCertificate.');
      }
      throw domError(
        'InvalidAccessError',
        'A configuration certificate was not created in this realm.',
      );
    }
    result.push(entry);
  }
  return result;
}

export interface ParsedConfiguration {
  config: PeerConfiguration;
  certificatesProvided: boolean;
}

export function parseConfiguration(
  value: unknown,
  existing: PeerConfiguration | null,
): ParsedConfiguration {
  const dict = readDictionary(value, 'RTCConfiguration');
  const config: PeerConfiguration = defaultConfiguration();
  config.iceServers = convertIceServers(dict['iceServers']);
  config.iceTransportPolicy = convertEnum(
    dict['iceTransportPolicy'],
    'all',
    ['all', 'relay'] as const,
    'iceTransportPolicy',
  );
  config.bundlePolicy = convertEnum(
    dict['bundlePolicy'],
    'balanced',
    ['balanced', 'max-compat', 'max-bundle'] as const,
    'bundlePolicy',
  );
  config.rtcpMuxPolicy = convertEnum(
    dict['rtcpMuxPolicy'],
    'require',
    ['require'] as const,
    'rtcpMuxPolicy',
  );
  config.iceCandidatePoolSize = convertCandidatePoolSize(dict['iceCandidatePoolSize']);
  const certificates = convertCertificates(dict['certificates']);
  if (certificates === undefined) {
    config.certificates = existing === null ? [] : existing.certificates.slice();
  } else {
    for (const certificate of certificates) {
      if (certificateExpires(certificate) <= Date.now()) {
        throw domError('InvalidAccessError', 'A configuration certificate is expired.');
      }
    }
    config.certificates = certificates;
  }
  const rawPeerIdentity = dict['peerIdentity'];
  if (rawPeerIdentity === undefined) {
    config.peerIdentity = existing === null ? null : existing.peerIdentity;
  } else {
    config.peerIdentity = String(rawPeerIdentity);
  }
  return { config, certificatesProvided: certificates !== undefined };
}

export function sameCertificateList(first: RTCCertificate[], second: RTCCertificate[]): boolean {
  if (first.length !== second.length) return false;
  for (let index = 0; index < first.length; index += 1) {
    if (first[index] !== second[index]) return false;
  }
  return true;
}

export function checkConfigurationChange(
  existing: PeerConfiguration,
  next: PeerConfiguration,
  certificatesProvided: boolean,
): void {
  if (next.bundlePolicy !== existing.bundlePolicy) {
    throw domError(
      'InvalidModificationError',
      'The bundlePolicy cannot change after the connection is created.',
    );
  }
  if (next.rtcpMuxPolicy !== existing.rtcpMuxPolicy) {
    throw domError(
      'InvalidModificationError',
      'The rtcpMuxPolicy cannot change after the connection is created.',
    );
  }
  if (certificatesProvided && !sameCertificateList(existing.certificates, next.certificates)) {
    throw domError(
      'InvalidModificationError',
      'The certificates cannot change after the connection is created.',
    );
  }
}

export function configurationCopy(config: PeerConfiguration): Record<string, unknown> {
  const iceServers = config.iceServers.map((server) => {
    const copy: Record<string, unknown> = { urls: server.urls.slice() };
    if (server.username !== undefined) copy['username'] = server.username;
    if (server.credential !== undefined) copy['credential'] = server.credential;
    return copy;
  });
  const copy: Record<string, unknown> = {
    iceServers,
    iceTransportPolicy: config.iceTransportPolicy,
    bundlePolicy: config.bundlePolicy,
    rtcpMuxPolicy: config.rtcpMuxPolicy,
    iceCandidatePoolSize: config.iceCandidatePoolSize,
    certificates: config.certificates.slice(),
  };
  if (config.peerIdentity !== null) copy['peerIdentity'] = config.peerIdentity;
  return copy;
}
