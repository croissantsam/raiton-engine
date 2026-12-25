import type { CspPolicy, HostSource } from './types';

export function validRequiredCsp(text: unknown): string {
  var trimmed = String(text).trim();
  if (trimmed === '') return '';
  if (
    trimmed.length > 4096 ||
    /[\r\n]/.test(trimmed) ||
    trimmed.indexOf(',') >= 0 ||
    trimmed.indexOf('%') >= 0
  ) {
    return '';
  }
  if (/(^|;|\s)(report-uri|report-to)(;|\s|$)/i.test(trimmed)) {
    return '';
  }
  var parts = trimmed.split(';');
  var count = 0;
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!.trim();
    if (part === '') continue;
    var tokens = part.split(/\s+/);
    var name = tokens[0]!.toLowerCase();
    if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(name)) return '';
    count += 1;
  }
  return count === 0 ? '' : trimmed;
}

export function requiredCspCount(text: unknown): number {
  var count = 0;
  var parts = String(text).split(';');
  for (var index = 0; index < parts.length; index++) {
    if (parts[index]!.trim() !== '') count += 1;
  }
  return count;
}

export function combineRequiredCsp(parent: unknown, own: unknown): string {
  var first = validRequiredCsp(parent);
  var second = validRequiredCsp(own);
  if (first === '') return second;
  if (second === '') return first;
  return requiredCspCount(second) > requiredCspCount(first) ? second : first;
}

// ----- Embedded enforcement (iframe csp / Allow-CSP-From) -----
export function hasOwn(object: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

export function parsePolicyText(text: unknown): CspPolicy {
  var dirs: Record<string, string[]> = {};
  if (typeof text !== 'string') return { dirs: dirs };
  var parts = text.split(';');
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!.trim();
    if (part === '') continue;
    var tokens = part.split(/\s+/);
    var name = tokens[0]!.toLowerCase();
    if (!/^[a-z][a-z0-9-]*$/.test(name)) continue;
    if (hasOwn(dirs, name)) continue;
    var value = [];
    for (var tokenIndex = 1; tokenIndex < tokens.length; tokenIndex++) {
      if (tokens[tokenIndex]! !== '') value.push(tokens[tokenIndex]!);
    }
    dirs[name] = value;
  }
  return { dirs: dirs };
}

export function originOfUrl(url: unknown): string {
  try {
    var parsed = new globalThis.URL(String(url));
    if (parsed.origin && parsed.origin !== 'null') return parsed.origin;
  } catch (error) {}
  try {
    var here = globalThis.location && globalThis.location.href;
    if (here) return new globalThis.URL(here).origin;
  } catch (error) {}
  return '';
}

export function isKeywordToken(token: string): boolean {
  return /^'[^']*'$/.test(token);
}

export function isNonceToken(token: string): boolean {
  return /^'nonce-[^']*'$/i.test(token);
}

export function isHashToken(token: string): boolean {
  return /^'(?:sha256|sha384|sha512)-[^']*'$/i.test(token);
}

export function hashKey(token: string): string {
  var match = /^'(sha(?:256|384|512))-(.*)'$/i.exec(token);
  if (!match) return '';
  return match[1]!.toLowerCase() + '-' + match[2]!;
}

export function isSchemeSource(token: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:$/.test(token);
}

export function normalizeHost(host: unknown): string {
  var text = String(host).toLowerCase();
  var wildcard = text.indexOf('*.') === 0;
  if (wildcard) text = text.slice(2);
  try {
    var parsed = new globalThis.URL('http://' + text);
    if (parsed.hostname) text = parsed.hostname;
  } catch (error) {}
  return wildcard ? '*.' + text : text;
}

export function parseHostSource(token: unknown): HostSource | null {
  if (typeof token !== 'string' || token === '') return null;
  var scheme: string | null = null;
  var rest = token;
  var schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(token);
  if (schemeMatch) {
    scheme = schemeMatch[1]!.toLowerCase();
    rest = token.slice(schemeMatch[0].length);
  } else if (isSchemeSource(token)) {
    return { kind: 'scheme', scheme: token.slice(0, -1).toLowerCase() };
  }
  var slash = rest.indexOf('/');
  var authority = slash >= 0 ? rest.slice(0, slash) : rest;
  var path: string | null = slash >= 0 ? rest.slice(slash) : null;
  var host = authority;
  var port: string | null = null;
  var wildcardPort = false;
  var colon = authority.lastIndexOf(':');
  if (colon >= 0 && authority.indexOf(']') < colon) {
    var portText = authority.slice(colon + 1);
    if (portText === '*') {
      wildcardPort = true;
      host = authority.slice(0, colon);
    } else if (/^\d+$/.test(portText)) {
      port = portText;
      host = authority.slice(0, colon);
    }
  }
  if (host === '') return null;
  var lowerHost = normalizeHost(host);
  var wildcardHost = lowerHost.indexOf('*.') === 0;
  return {
    kind: 'host',
    scheme: scheme,
    host: lowerHost,
    wildcardHost: wildcardHost,
    port: port,
    wildcardPort: wildcardPort,
    path: path,
  };
}

export function defaultPortFor(scheme: string | null): number | null {
  if (scheme === 'http' || scheme === 'ws') return 80;
  if (scheme === 'https' || scheme === 'wss') return 443;
  if (scheme === 'ftp') return 21;
  return null;
}

export function schemesMatch(
  schemeA: string | null | undefined,
  schemeB: string | null | undefined,
): boolean {
  if (schemeA === null || schemeA === undefined) return true;
  if (schemeB === null || schemeB === undefined) return true;
  if (schemeA === schemeB) return true;
  if (schemeA === 'http' && schemeB === 'https') return true;
  if (schemeA === 'ws' && schemeB === 'wss') return true;
  return false;
}

export function hostMatchesHostPart(hostA: unknown, hostB: unknown): boolean {
  var a = String(hostA).toLowerCase();
  var b = String(hostB).toLowerCase();
  if (a.indexOf('*.') === 0) {
    var base = a.slice(2);
    return b.length > base.length && b.slice(-(base.length + 1)) === '.' + base;
  }
  return a === b;
}

export function pathMatchesPart(
  pathA: string | null | undefined,
  pathB: string | null | undefined,
): boolean {
  var a = pathA === null || pathA === undefined || pathA === '' ? '/' : String(pathA);
  var b = pathB === null || pathB === undefined || pathB === '' ? '/' : String(pathB);
  if (a === b || a === '/') return true;
  if (b.indexOf(a) !== 0) return false;
  if (a.charAt(a.length - 1) === '/') return true;
  var next = b.charAt(a.length);
  return next === '' || next === '/' || next === '?';
}

export function expandHostSourceVariants(token: string, output: string[]): void {
  var parsed = parseHostSource(token);
  if (parsed === null) return;
  output.push(token);
  if (parsed.kind !== 'host' || !parsed.scheme) return;
  var upgradedScheme: string | null = null;
  if (parsed.scheme === 'http') upgradedScheme = 'https';
  if (parsed.scheme === 'ws') upgradedScheme = 'wss';
  if (upgradedScheme === null) return;
  var hostPart = parsed.host;
  var portPart = parsed.wildcardPort ? ':*' : parsed.port !== null ? ':' + parsed.port : '';
  output.push(upgradedScheme + '://' + hostPart + portPart + (parsed.path || ''));
}
