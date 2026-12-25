import { hasParseableUrlHash } from './reports';
import type { ZipCspDoc, ZipCspNode } from './types';
import { documentUrl, isKeyword, isNonceable } from './url-helpers';
// ----- Source list matching helpers -----

export function hasToken(list: ArrayLike<unknown>, wanted: string): boolean {
  for (var index = 0; index < list.length; index++) {
    if (String(list[index]).trim().toLowerCase() === wanted) return true;
  }
  return false;
}

export function hasNonceSource(list: ArrayLike<unknown>): boolean {
  for (var index = 0; index < list.length; index++) {
    var token = String(list[index]).trim();
    if (token.slice(0, 7).toLowerCase() === "'nonce-" && token.slice(-1) === "'") {
      return true;
    }
  }
  return false;
}

export function hasHashSource(list: ArrayLike<unknown>): boolean {
  for (var index = 0; index < list.length; index++) {
    var token = String(list[index]).trim();
    if (token.charAt(0) === "'" && token.charAt(token.length - 1) === "'") {
      var inner = token.slice(1, -1).toLowerCase();
      if (
        inner.indexOf('sha256-') === 0 ||
        inner.indexOf('sha384-') === 0 ||
        inner.indexOf('sha512-') === 0
      ) {
        return true;
      }
    }
  }
  return false;
}

export function hasStrictDynamic(list: ArrayLike<unknown>): boolean {
  return (
    (hasToken(list, "'strict-dynamic'") || hasToken(list, "'strict-dynamic-url'")) &&
    (hasNonceSource(list) || hasHashSource(list) || hasParseableUrlHash(list))
  );
}

export function nonceMatches(
  list: ArrayLike<unknown>,
  node: ZipCspNode | null | undefined,
): boolean {
  if (node === null || node === undefined || node.nodeType !== 1) return false;
  if (!isNonceable(node)) return false;
  var nonce: string | null | undefined = null;
  try {
    if (typeof node.nonce === 'string') nonce = node.nonce;
    if (nonce === null && typeof node.getAttribute === 'function') {
      nonce = node.getAttribute('nonce');
    }
  } catch (error) {
    nonce = null;
  }
  if (nonce === null || nonce === undefined) return false;
  nonce = String(nonce).trim();
  if (nonce === '') return false;
  for (var index = 0; index < list.length; index++) {
    var token = String(list[index]).trim();
    if (token.slice(0, 7).toLowerCase() === "'nonce-" && token.slice(-1) === "'") {
      if (token.slice(7, -1) === nonce) return true;
    }
  }
  return false;
}

export function effectivePortValue(protocol: string): string {
  if (protocol === 'http:' || protocol === 'ws:') return '80';
  if (protocol === 'https:' || protocol === 'wss:') return '443';
  if (protocol === 'ftp:') return '21';
  return '';
}

export function effectivePortOf(url: URL): string {
  if (url.port !== '') return String(url.port);
  return effectivePortValue(url.protocol);
}

export function schemeMatches(sourceScheme: string, targetScheme: string): boolean {
  if (sourceScheme === targetScheme) return true;
  if (sourceScheme === 'http:' && targetScheme === 'https:') return true;
  if (sourceScheme === 'ws:' && targetScheme === 'wss:') return true;
  return false;
}

export function selfMatches(url: string, document_: ZipCspDoc | null | undefined): boolean {
  var docValue = documentUrl(document_);
  if (docValue === '') return false;
  var target: URL;
  var docUrl: URL;
  try {
    target = new URL(url);
    docUrl = new URL(docValue);
  } catch (error) {
    return false;
  }
  var targetProtocol = target.protocol;
  var docProtocol = docUrl.protocol;
  if (
    targetProtocol === 'data:' ||
    targetProtocol === 'blob:' ||
    targetProtocol === 'filesystem:' ||
    targetProtocol === 'javascript:' ||
    targetProtocol === 'about:'
  ) {
    return false;
  }
  if (
    docProtocol === 'data:' ||
    docProtocol === 'blob:' ||
    docProtocol === 'filesystem:' ||
    docProtocol === 'about:'
  ) {
    return false;
  }
  if (target.hostname.toLowerCase() !== docUrl.hostname.toLowerCase()) {
    return false;
  }
  if (effectivePortOf(target) !== effectivePortOf(docUrl)) return false;
  if (targetProtocol === docProtocol) return true;
  function base(scheme: string): string {
    if (scheme === 'ws:') return 'http:';
    if (scheme === 'wss:') return 'https:';
    return scheme;
  }
  var targetBase = base(targetProtocol);
  var docBase = base(docProtocol);
  if (targetBase === docBase) return true;
  if (docBase === 'http:' && targetBase === 'https:') return true;
  return false;
}

export function hostMatches(
  token: unknown,
  url: string,
  document_: ZipCspDoc | null | undefined,
): boolean {
  var target: URL;
  try {
    target = new URL(url);
  } catch (error) {
    return false;
  }
  var scheme = '';
  var rest = String(token);
  var schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(rest);
  if (schemeMatch !== null) {
    scheme = schemeMatch[1]!.toLowerCase() + ':';
    rest = rest.slice(schemeMatch[0]!.length);
  } else if (rest.slice(0, 2) === '//') {
    rest = rest.slice(2);
  }
  if (scheme !== '') {
    if (!schemeMatches(scheme, target.protocol)) return false;
  } else {
    var docScheme = '';
    try {
      docScheme = new URL(documentUrl(document_)).protocol;
    } catch (error) {
      docScheme = '';
    }
    if (docScheme !== '') {
      if (!schemeMatches(docScheme, target.protocol)) {
        if (
          !(docScheme === 'http:' && (target.protocol === 'ws:' || target.protocol === 'wss:')) &&
          !(docScheme === 'https:' && target.protocol === 'wss:')
        ) {
          return false;
        }
      }
    }
  }
  var slash = rest.indexOf('/');
  var hostPort = slash < 0 ? rest : rest.slice(0, slash);
  var pathPart = slash < 0 ? '' : rest.slice(slash);
  if (hostPort === '') return false;
  var host = hostPort;
  var port = '';
  if (hostPort.charAt(0) === '[') {
    var close = hostPort.indexOf(']');
    if (close < 0) return false;
    host = hostPort.slice(0, close + 1);
    if (hostPort.charAt(close + 1) === ':') {
      port = hostPort.slice(close + 2);
    }
  } else {
    var colon = hostPort.lastIndexOf(':');
    if (colon >= 0) {
      host = hostPort.slice(0, colon);
      port = hostPort.slice(colon + 1);
    }
  }
  host = host.toLowerCase();
  if (/^[0-9]+$/.test(port)) port = port.replace(/^0+(?=[0-9])/, '');
  var targetHost = target.hostname.toLowerCase();
  if (host === '*') {
    // Any host matches.
  } else if (host.slice(0, 2) === '*.') {
    var suffix = host.slice(1);
    if (
      targetHost.length <= suffix.length ||
      targetHost.slice(targetHost.length - suffix.length) !== suffix
    ) {
      return false;
    }
  } else if (targetHost !== host) {
    return false;
  }
  if (port === '*') {
    // Any port matches.
  } else if (port === '') {
    if (target.port !== '' && target.port !== effectivePortValue(target.protocol)) {
      return false;
    }
  } else if (effectivePortOf(target) !== port) {
    return false;
  }
  if (pathPart !== '' && pathPart !== '/') {
    var actualPath: string;
    try {
      actualPath = target.pathname;
    } catch (error) {
      actualPath = '/';
    }
    if (pathPart.charAt(pathPart.length - 1) === '/') {
      if (actualPath.indexOf(pathPart) !== 0) return false;
    } else if (actualPath !== pathPart) {
      return false;
    }
  }
  return true;
}

export function urlMatchesSource(
  url: string,
  token: unknown,
  document_: ZipCspDoc | null | undefined,
): boolean {
  if (url === '' || token === null || token === undefined) return false;
  var trimmed = String(token).trim();
  if (trimmed === '') return false;
  var lowered = trimmed.toLowerCase();
  if (isKeyword(lowered)) {
    if (lowered === "'none'") return false;
    if (lowered === "'self'") return selfMatches(url, document_);
    return false;
  }
  if (trimmed === '*') {
    return /^(https?|wss?|ftp):/i.test(url);
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:$/.test(trimmed)) {
    try {
      var parsed = new URL(url);
      return schemeMatches(lowered, parsed.protocol);
    } catch (error) {
      return false;
    }
  }
  return hostMatches(trimmed, url, document_);
}
