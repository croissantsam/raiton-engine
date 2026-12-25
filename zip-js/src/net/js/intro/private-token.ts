import { host as zipHost } from 'zip:host';

// One PrivateToken dictionary, as the Private State Token API defines it. The
// dictionary is shared by `RequestInit.privateToken` and
// `XMLHttpRequest.setPrivateToken`, so both surfaces convert and reject a
// value in the same order.

export interface PrivateTokenRecord {
  version: string;
  operation: string;
  refreshPolicy: string;
  issuers: string[];
}

var OPERATIONS = ['token-request', 'send-redemption-record', 'token-redemption'];
var REFRESH_POLICIES = ['none', 'refresh'];

function enumMember(value: unknown, member: string, allowed: string[]): string {
  var text = String(value);
  if (allowed.indexOf(text) === -1) {
    throw new TypeError(
      'The PrivateToken ' + member + " '" + text + "' is not one of " + allowed.join(', ') + '.',
    );
  }
  return text;
}

// The trust rule of an issuer URL: `https:` and loopback `http:` hosts are
// potentially trustworthy, as the secure-context rules of `zip-net` decide.
function trustworthyUrl(href: string): boolean {
  var host = zipHost as unknown as { __zipTrustworthyURL?: (url: string) => boolean };
  if (typeof host.__zipTrustworthyURL === 'function') {
    return host.__zipTrustworthyURL(href) === true;
  }
  try {
    var parsed = new globalThis.URL(href);
    if (parsed.protocol === 'https:' || parsed.protocol === 'wss:') return true;
    if (parsed.protocol === 'http:' || parsed.protocol === 'ws:') {
      return (
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '[::1]'
      );
    }
  } catch (error) {}
  return false;
}

// Converts a JavaScript value to the PrivateToken dictionary. Every failure is
// a `TypeError`, as the WebIDL dictionary conversion and the API steps say.
export function convertPrivateToken(input: unknown): PrivateTokenRecord {
  if (input === null || (typeof input !== 'object' && typeof input !== 'function')) {
    throw new TypeError(
      "Failed to convert the value to 'PrivateToken': the value is not an object.",
    );
  }
  var record = input as Record<string, unknown>;
  var versionValue = record['version'];
  if (versionValue === undefined) {
    throw new TypeError(
      "Failed to read the 'version' property from 'PrivateToken': Required member is undefined.",
    );
  }
  var version = String(versionValue);
  if (version !== '1') {
    throw new TypeError("The PrivateToken version '" + version + "' is not a valid TokenVersion.");
  }
  var operationValue = record['operation'];
  if (operationValue === undefined) {
    throw new TypeError(
      "Failed to read the 'operation' property from 'PrivateToken': Required member is undefined.",
    );
  }
  var operation = enumMember(operationValue, 'operation', OPERATIONS);
  var refreshValue = record['refreshPolicy'];
  var refreshPolicy =
    refreshValue === undefined
      ? 'none'
      : enumMember(refreshValue, 'refreshPolicy', REFRESH_POLICIES);
  // `sequence<USVString> issuers` has no default, so a missing member is an
  // empty sequence. Every value converts to a string; a bad URL refuses it.
  var rawIssuers = record['issuers'];
  var issuers: string[] = [];
  if (rawIssuers !== undefined) {
    if (rawIssuers === null || typeof rawIssuers !== 'object') {
      throw new TypeError(
        "Failed to read the 'issuers' property from 'PrivateToken': The provided value cannot be converted to a sequence.",
      );
    }
    var iteratorFn = (rawIssuers as Record<PropertyKey, unknown>)[Symbol.iterator];
    if (typeof iteratorFn !== 'function') {
      throw new TypeError(
        "Failed to read the 'issuers' property from 'PrivateToken': The provided value cannot be converted to a sequence.",
      );
    }
    var iterator = (iteratorFn as () => { next(): { done?: boolean; value?: unknown } }).call(
      rawIssuers,
    );
    for (;;) {
      var step = iterator.next();
      if (step.done === true) break;
      issuers.push(String(step.value));
    }
  }
  // A signing operation must name at least one issuer, and every issuer must
  // be an absolute, potentially trustworthy URL.
  if (operation === 'send-redemption-record') {
    if (issuers.length === 0) {
      throw new TypeError(
        "A 'send-redemption-record' PrivateToken operation requires at least one issuer.",
      );
    }
    for (var index = 0; index < issuers.length; index++) {
      var issuer = issuers[index]!;
      var href = '';
      try {
        href = new globalThis.URL(issuer).href;
      } catch (error) {
        throw new TypeError("The issuer '" + issuer + "' is not a valid URL.");
      }
      if (!trustworthyUrl(href)) {
        throw new TypeError("The issuer '" + issuer + "' is not a potentially trustworthy URL.");
      }
    }
  }
  return {
    version: version,
    operation: operation,
    refreshPolicy: refreshPolicy,
    issuers: issuers,
  };
}
