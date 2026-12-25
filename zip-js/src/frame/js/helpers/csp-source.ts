import {
  defaultPortFor,
  expandHostSourceVariants,
  hasOwn,
  hashKey,
  isHashToken,
  isKeywordToken,
  isNonceToken,
  isSchemeSource,
  parseHostSource,
  pathMatchesPart,
  schemesMatch,
} from './csp-host';
import type { HostSourceHost } from './types';

export function effectiveSourceList(
  list: string[] | null | undefined,
  name: string,
  origin: string | null | undefined,
): string[] {
  if (!list || list.length === 0) return ["'none'"];
  if (list.length === 1 && list[0]!.toLowerCase() === "'none'") return ["'none'"];
  var containsNonce = false;
  var containsHash = false;
  var containsStrict = false;
  for (var index = 0; index < list.length; index++) {
    var lower = String(list[index]).toLowerCase();
    if (isNonceToken(lower)) containsNonce = true;
    if (isHashToken(lower)) containsHash = true;
    if (lower === "'strict-dynamic'") containsStrict = true;
  }
  var originScheme = '';
  var originMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(origin || '');
  if (originMatch) originScheme = originMatch[1]!.toLowerCase();
  var scriptLike =
    name === 'script-src' || name === 'script-src-elem' || name === 'script-src-attr';
  var styleLike = name === 'style-src' || name === 'style-src-elem' || name === 'style-src-attr';
  var result: string[] = [];
  var pushUnique = function (value: string) {
    for (var i = 0; i < result.length; i++) {
      if (result[i]!.toLowerCase() === String(value).toLowerCase()) return;
    }
    result.push(value);
  };
  for (var itemIndex = 0; itemIndex < list.length; itemIndex++) {
    var expression = String(list[itemIndex]);
    var tokenLower = expression.toLowerCase();
    if (tokenLower === "'none'") continue;
    if (tokenLower === "'self'") {
      if (origin === '') continue;
      if (scriptLike && containsStrict) continue;
      expandHostSourceVariants(origin as string, result);
      continue;
    }
    if (tokenLower === "'strict-dynamic'") {
      if (scriptLike) pushUnique(expression);
      continue;
    }
    if (tokenLower === "'unsafe-inline'") {
      if (
        (scriptLike || styleLike) &&
        (containsNonce || containsHash || (scriptLike && containsStrict))
      ) {
        continue;
      }
      pushUnique(expression);
      continue;
    }
    if (isNonceToken(tokenLower) || isHashToken(tokenLower)) {
      if (scriptLike || styleLike) pushUnique(expression);
      continue;
    }
    if (tokenLower === '*') {
      var schemes: string[] = ['ftp:', 'http:', 'https:', 'ws:', 'wss:'];
      if (originScheme) schemes.push(originScheme + ':');
      for (var schemeIndex = 0; schemeIndex < schemes.length; schemeIndex++) {
        pushUnique(schemes[schemeIndex]!);
      }
      continue;
    }
    if (
      scriptLike &&
      containsStrict &&
      (isSchemeSource(expression) || parseHostSource(expression) !== null)
    ) {
      continue;
    }
    if (isSchemeSource(expression)) {
      var lowerScheme = tokenLower;
      pushUnique(lowerScheme);
      if (lowerScheme === 'http:') pushUnique('https:');
      if (lowerScheme === 'ws:') pushUnique('wss:');
      continue;
    }
    if (parseHostSource(expression) !== null) {
      expandHostSourceVariants(expression, result);
      continue;
    }
    pushUnique(expression);
  }
  if (result.length === 0) return ["'none'"];
  var deduped: string[] = [];
  for (var resultIndex = 0; resultIndex < result.length; resultIndex++) {
    var seen = false;
    for (var previous = 0; previous < deduped.length; previous++) {
      if (deduped[previous]!.toLowerCase() === result[resultIndex]!.toLowerCase()) {
        seen = true;
        break;
      }
    }
    if (!seen) deduped.push(result[resultIndex]!);
  }
  return deduped;
}

export function sourceExpressionSubsumes(
  expressionA: string,
  expressionB: string,
  origin?: unknown,
): boolean {
  if (isNonceToken(expressionB)) {
    return isNonceToken(expressionA);
  }
  if (isHashToken(expressionB)) {
    return isHashToken(expressionA) && hashKey(expressionA) === hashKey(expressionB);
  }
  if (isKeywordToken(expressionB)) {
    return isKeywordToken(expressionA) && expressionA.toLowerCase() === expressionB.toLowerCase();
  }
  if (isKeywordToken(expressionA)) return false;
  var parsedA = parseHostSource(expressionA);
  var parsedB = parseHostSource(expressionB);
  if (parsedA === null || parsedB === null) return false;
  if (!schemesMatch(parsedA.scheme, parsedB.scheme)) return false;
  if (parsedA.kind === 'scheme' || parsedB.kind === 'scheme') {
    if (parsedA.kind === 'scheme') return true;
    return false;
  }
  if (parsedB.wildcardHost) {
    if (!parsedA.wildcardHost) return false;
    var remainingB = parsedB.host.slice(2);
    var requiredBase = parsedA.host.slice(2);
    if (!(
      remainingB === requiredBase ||
      (remainingB.length > requiredBase.length &&
        remainingB.slice(-(requiredBase.length + 1)) === '.' + requiredBase)
    )) {
      return false;
    }
  } else if (parsedA.wildcardHost) {
    var baseA = parsedA.host.slice(2);
    if (!(
      parsedB.host.length > baseA.length && parsedB.host.slice(-(baseA.length + 1)) === '.' + baseA
    )) {
      return false;
    }
  } else if (parsedA.host.toLowerCase() !== parsedB.host.toLowerCase()) {
    return false;
  }
  if (parsedB.wildcardPort && !parsedA.wildcardPort) return false;
  if (!parsedA.wildcardPort && !parsedB.wildcardPort) {
    var portA = parsedA.port;
    var portB = parsedB.port;
    if (portA === null && portB === null) {
      // Both default ports for their schemes.
    } else if (portA === null) {
      var numericB = Number(portB);
      var defaultB = defaultPortFor(parsedB.scheme);
      var defaultA = defaultPortFor(parsedA.scheme);
      if (!(numericB === defaultB || numericB === defaultA)) return false;
    } else if (portB === null) {
      var numericA = Number(portA);
      var defaultA2 = defaultPortFor(parsedA.scheme);
      var defaultB2 = defaultPortFor(parsedB.scheme);
      if (!(numericA === defaultA2 || numericA === defaultB2)) return false;
    } else {
      var numberA = Number(portA);
      var numberB = Number(portB);
      if (numberA !== numberB) {
        var defaultA3 = defaultPortFor(parsedA.scheme);
        var defaultB3 = defaultPortFor(parsedB.scheme);
        if (!(
          numberA === defaultA3 &&
          numberB === defaultB3 &&
          schemesMatch(parsedA.scheme, parsedB.scheme)
        )) {
          return false;
        }
      }
    }
  }
  if (!pathMatchesPart(parsedA.path, parsedB.path)) return false;
  return true;
}

export function intersectSchemes(schemeA: string | null, schemeB: string | null): string | null {
  if (schemeA === null) return schemeB;
  if (schemeB === null) return schemeA;
  if (schemeA === schemeB) return schemeA;
  var pair = schemeA + '|' + schemeB;
  if (pair === 'http|https' || pair === 'https|http') return 'https';
  if (pair === 'ws|wss' || pair === 'wss|ws') return 'wss';
  return null;
}

export function intersectHosts(hostA: string, hostB: string): string | null {
  var wildcardA = hostA.indexOf('*.') === 0;
  var wildcardB = hostB.indexOf('*.') === 0;
  var baseA = wildcardA ? hostA.slice(2) : hostA;
  var baseB = wildcardB ? hostB.slice(2) : hostB;
  if (!wildcardA && !wildcardB) {
    return baseA === baseB ? baseA : null;
  }
  if (wildcardA && wildcardB) {
    if (baseA === baseB) return '*.' + baseA;
    if (baseB.length > baseA.length && baseB.slice(-(baseA.length + 1)) === '.' + baseA) {
      return '*.' + baseB;
    }
    if (baseA.length > baseB.length && baseA.slice(-(baseB.length + 1)) === '.' + baseB) {
      return '*.' + baseA;
    }
    return null;
  }
  if (wildcardA) {
    if (baseB.length > baseA.length && baseB.slice(-(baseA.length + 1)) === '.' + baseA) {
      return baseB;
    }
    return null;
  }
  if (baseA.length > baseB.length && baseA.slice(-(baseB.length + 1)) === '.' + baseB) {
    return baseA;
  }
  return null;
}

export function intersectPorts(
  portA: string | null,
  wildcardA: boolean,
  schemeA: string | null,
  portB: string | null,
  wildcardB: boolean,
  schemeB: string | null,
): { ok: boolean; wildcard?: boolean; port?: string | null } {
  if (wildcardA && wildcardB) return { ok: true, wildcard: true, port: null };
  if (wildcardA) return { ok: true, wildcard: false, port: portB };
  if (wildcardB) return { ok: true, wildcard: false, port: portA };
  var a = portA === null ? null : Number(portA);
  var b = portB === null ? null : Number(portB);
  if (a === null && b === null) return { ok: true, wildcard: false, port: null };
  var defaultA = defaultPortFor(schemeA);
  var defaultB = defaultPortFor(schemeB);
  if (a === null) {
    if (b === defaultB || b === defaultA) return { ok: true, wildcard: false, port: null };
    return { ok: false };
  }
  if (b === null) {
    if (a === defaultA || a === defaultB) return { ok: true, wildcard: false, port: null };
    return { ok: false };
  }
  if (a === b) return { ok: true, wildcard: false, port: String(a) };
  if (a === defaultA && b === defaultB && schemesMatch(schemeA, schemeB)) {
    return { ok: true, wildcard: false, port: null };
  }
  return { ok: false };
}

export function pathString(path: unknown): string | null {
  if (path === null || path === undefined || path === '/' || path === '') return null;
  return String(path);
}

export function intersectPaths(
  pathA: unknown,
  pathB: unknown,
): { ok: boolean; path?: string | null } {
  var a = pathString(pathA);
  var b = pathString(pathB);
  if (a === null) return { ok: true, path: b };
  if (b === null) return { ok: true, path: a };
  if (a === b) return { ok: true, path: a };
  if (
    b.indexOf(a) === 0 &&
    (a.charAt(a.length - 1) === '/' || b.charAt(a.length) === '/' || b.charAt(a.length) === '')
  ) {
    return { ok: true, path: a };
  }
  if (
    a.indexOf(b) === 0 &&
    (b.charAt(b.length - 1) === '/' || a.charAt(b.length) === '/' || a.charAt(b.length) === '')
  ) {
    return { ok: true, path: b };
  }
  return { ok: false };
}

export function formatHostSource(
  scheme: string | null,
  host: string,
  wildcardPort: boolean,
  port: string | null | undefined,
  path: string | null | undefined,
): string {
  var text = scheme ? scheme + '://' : '//';
  text += host;
  if (wildcardPort) text += ':*';
  else if (port !== null && port !== undefined) text += ':' + port;
  if (path !== null && path !== undefined && path !== '/') text += path;
  return text;
}

export function sourceExpressionIntersection(
  expressionA: string,
  expressionB: string,
): string | null {
  var parsedA = parseHostSource(expressionA);
  var parsedB = parseHostSource(expressionB);
  if (parsedA === null || parsedB === null) return null;
  var scheme = intersectSchemes(parsedA.scheme, parsedB.scheme);
  if (parsedA.scheme !== null && parsedB.scheme !== null && scheme === null) return null;
  if (parsedA.kind === 'scheme' && parsedB.kind === 'scheme') {
    return scheme + ':';
  }
  if (parsedA.kind === 'scheme') {
    var portInfoB = {
      ok: true,
      wildcard: (parsedB as HostSourceHost).wildcardPort,
      port: (parsedB as HostSourceHost).port,
    };
    var pathInfoB = intersectPaths(null, (parsedB as HostSourceHost).path);
    if (!pathInfoB.ok) return null;
    return formatHostSource(
      scheme,
      (parsedB as HostSourceHost).host,
      portInfoB.wildcard,
      portInfoB.port,
      pathInfoB.path,
    );
  }
  if (parsedB.kind === 'scheme') {
    var pathInfoA = intersectPaths(parsedA.path, null);
    if (!pathInfoA.ok) return null;
    return formatHostSource(
      scheme,
      parsedA.host,
      parsedA.wildcardPort,
      parsedA.port,
      pathInfoA.path,
    );
  }
  var host = intersectHosts(parsedA.host, parsedB.host);
  if (host === null) return null;
  var ports = intersectPorts(
    parsedA.port,
    parsedA.wildcardPort,
    parsedA.scheme,
    parsedB.port,
    parsedB.wildcardPort,
    parsedB.scheme,
  );
  if (!ports.ok) return null;
  var paths = intersectPaths(parsedA.path, parsedB.path);
  if (!paths.ok) return null;
  return formatHostSource(scheme, host, ports.wildcard!, ports.port, paths.path);
}

export function sourceListIntersection(
  listA: string[],
  listB: string[],
  name: string,
  origin: string | undefined,
): string[] {
  if (
    (listA.length === 1 && listA[0]!.toLowerCase() === "'none'") ||
    (listB.length === 1 && listB[0]!.toLowerCase() === "'none'")
  ) {
    return ["'none'"];
  }
  var schemes: Record<string, boolean> = {};
  for (var indexA = 0; indexA < listA.length; indexA++) {
    var tokenA = listA[indexA]!;
    if (!isSchemeSource(tokenA)) continue;
    for (var indexB = 0; indexB < listB.length; indexB++) {
      if (tokenA.toLowerCase() === listB[indexB]!.toLowerCase()) {
        schemes[tokenA.toLowerCase()] = true;
        break;
      }
    }
  }
  var intersection: string[] = [];
  var addUnique = function (value: unknown) {
    if (value === null || value === undefined) return;
    for (var i = 0; i < intersection.length; i++) {
      if (intersection[i]!.toLowerCase() === String(value).toLowerCase()) return;
    }
    intersection.push(value as string);
  };
  for (var scheme in schemes) {
    if (!hasOwn(schemes, scheme)) continue;
    if (scheme === 'https:' && hasOwn(schemes, 'http:')) continue;
    if (scheme === 'wss:' && hasOwn(schemes, 'ws:')) continue;
    addUnique(scheme);
  }
  for (var aIndex = 0; aIndex < listA.length; aIndex++) {
    var a = listA[aIndex]!;
    var aLower = a.toLowerCase();
    if (isSchemeSource(a) && hasOwn(schemes, aLower)) continue;
    for (var bIndex = 0; bIndex < listB.length; bIndex++) {
      var b = listB[bIndex]!;
      var bLower = b.toLowerCase();
      if (!isSchemeSource(a) || !isSchemeSource(b)) {
        var aKey = isKeywordToken(a)
          ? 'keyword'
          : isNonceToken(a)
            ? 'nonce'
            : isHashToken(a)
              ? 'hash'
              : parseHostSource(a) !== null
                ? 'host'
                : 'other';
        var bKey = isKeywordToken(b)
          ? 'keyword'
          : isNonceToken(b)
            ? 'nonce'
            : isHashToken(b)
              ? 'hash'
              : parseHostSource(b) !== null
                ? 'host'
                : 'other';
        if (aKey === 'host' && bKey === 'host') {
          // Fall through to host intersection below.
        } else {
          if (
            aKey === 'keyword' &&
            bKey === 'keyword' &&
            aLower === bLower &&
            aLower !== "'none'"
          ) {
            addUnique(a);
          }
          if (aKey === 'nonce' && bKey === 'nonce' && a === b) {
            addUnique(a);
          }
          if (aKey === 'hash' && bKey === 'hash' && hashKey(a) === hashKey(b)) {
            addUnique(a);
          }
          if (aKey === 'other' && bKey === 'other' && a === b) {
            addUnique(a);
          }
          continue;
        }
      }
      if (isSchemeSource(a) && isSchemeSource(b) && schemes[aLower]) continue;
      var parsedB = parseHostSource(b);
      if (parsedB !== null && parsedB.scheme && hasOwn(schemes, parsedB.scheme + ':')) {
        continue;
      }
      var intersect = sourceExpressionIntersection(a, b);
      if (intersect !== null) addUnique(intersect);
    }
  }
  if (intersection.length === 0) return ["'none'"];
  return intersection;
}

export function sourceListSubsumes(listA: string[], listB: string[], directive: string): boolean {
  var onlyNoneA = listA.length === 1 && listA[0]!.toLowerCase() === "'none'";
  var onlyNoneB = listB.length === 1 && listB[0]!.toLowerCase() === "'none'";
  if (onlyNoneB) return true;
  if (onlyNoneA) return false;
  var containsNonceA = false;
  var containsHashA = false;
  var containsStrictA = false;
  var containsUnsafeInlineA = false;
  var containsNonceB = false;
  var containsHashB = false;
  var containsStrictB = false;
  var containsUnsafeInlineB = false;
  var index;
  for (index = 0; index < listA.length; index++) {
    var lowerA = listA[index]!.toLowerCase();
    if (isNonceToken(lowerA)) containsNonceA = true;
    if (isHashToken(lowerA)) containsHashA = true;
    if (lowerA === "'strict-dynamic'") containsStrictA = true;
    if (lowerA === "'unsafe-inline'") containsUnsafeInlineA = true;
  }
  for (index = 0; index < listB.length; index++) {
    var lowerB = listB[index]!.toLowerCase();
    if (isNonceToken(lowerB)) containsNonceB = true;
    if (isHashToken(lowerB)) containsHashB = true;
    if (lowerB === "'strict-dynamic'") containsStrictB = true;
    if (lowerB === "'unsafe-inline'") containsUnsafeInlineB = true;
  }
  var scriptLike =
    directive === 'script-src' ||
    directive === 'script-src-elem' ||
    directive === 'script-src-attr';
  var styleLike =
    directive === 'style-src' || directive === 'style-src-elem' || directive === 'style-src-attr';
  var scriptOrStyle = scriptLike || styleLike;
  if (scriptOrStyle) {
    if (scriptLike && containsStrictB && !containsStrictA) return false;
    var allowsAllInlineA =
      containsUnsafeInlineA &&
      !containsNonceA &&
      !containsHashA &&
      !(scriptLike && containsStrictA);
    var allowsAllInlineB =
      containsUnsafeInlineB &&
      !containsNonceB &&
      !containsHashB &&
      !(scriptLike && containsStrictB);
    if (allowsAllInlineB && !allowsAllInlineA) return false;
  }
  var bIndex;
  for (bIndex = 0; bIndex < listB.length; bIndex++) {
    var expressionB = listB[bIndex]!;
    var lowerExpressionB = expressionB.toLowerCase();
    if (scriptOrStyle && containsHashB && containsUnsafeInlineB) {
      // Unsafe-inline is ineffective and already removed from the effective list.
    }
    var found = false;
    for (var aIndex = 0; aIndex < listA.length; aIndex++) {
      if (sourceExpressionSubsumes(listA[aIndex]!, expressionB)) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}
