import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { ZipCspAssign, ZipCspDocument, ZipCspPolicy } from './types';
export function splitPolicyList(text: string): string[] {
  var parts: string[] = [];
  var current = '';
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ',') {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

export function parsePolicy(raw: unknown, disposition: unknown): ZipCspPolicy {
  var directives: Record<string, string[]> = Object.create(null);
  var parts = String(raw).split(';');
  for (var index = 0; index < parts.length; index++) {
    var text = parts[index]!.trim();
    if (text === '') continue;
    var tokens = text.split(/[\t\n\f\r ]+/);
    if (tokens.length === 0) continue;
    var name = tokens.shift()!.toLowerCase();
    if (name === '' || Object.prototype.hasOwnProperty.call(directives, name)) {
      continue;
    }
    var invalidValue = false;
    for (var tokenIndex = 0; tokenIndex < tokens.length && !invalidValue; tokenIndex++) {
      var tokenText = String(tokens[tokenIndex]);
      for (var charIndex = 0; charIndex < tokenText.length; charIndex++) {
        var code = tokenText.charCodeAt(charIndex);
        if (code > 0x7f || code === 0x0b) {
          invalidValue = true;
          break;
        }
      }
    }
    if (invalidValue) continue;
    directives[name] = tokens;
  }
  return {
    raw: String(raw).trim(),
    directives: directives,
    disposition: disposition === 'report-only' ? 'report-only' : 'enforce',
  };
}

export function reportCleanBlockedUrl(value: unknown): string {
  var text = String(value === undefined || value === null ? '' : value);
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text)) return text.split('#')[0]!;
  var originOnly = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+$/.test(text);
  try {
    var parsed = new URL(text);
    parsed.username = '';
    parsed.password = '';
    parsed.hash = '';
    if (originOnly) return parsed.origin;
    return parsed.href;
  } catch (error) {
    return text.split('#')[0]!;
  }
}

export var POLICY_LISTS = new WeakMap<object, ZipCspPolicy[]>();

export function policiesOf(document_: unknown): ZipCspPolicy[] {
  if (document_ === null || document_ === undefined || typeof document_ !== 'object') {
    return [];
  }
  var list: unknown = null;
  try {
    list = (document_ as ZipCspDocument).__zipCSPPolicies;
  } catch (error) {
    list = null;
  }
  if (!Array.isArray(list)) {
    list = POLICY_LISTS.get(document_);
    if (!Array.isArray(list)) list = [];
    try {
      (document_ as ZipCspDocument).__zipCSPPolicies = list as ZipCspPolicy[];
    } catch (error) {}
  }
  if (Array.isArray(list)) POLICY_LISTS.set(document_, list as ZipCspPolicy[]);
  return list as ZipCspPolicy[];
}

export function installPolicy(): void {
  (zipHost as unknown as ZipCspAssign).__zipCSPParse = function (
    text: unknown,
    disposition: unknown,
  ) {
    var result: ZipCspPolicy[] = [];
    if (typeof text !== 'string' || text.trim() === '') return result;
    var raws = splitPolicyList(text);
    for (var index = 0; index < raws.length; index++) {
      var raw = raws[index]!.trim();
      if (raw === '') continue;
      result.push(parsePolicy(raw, disposition));
    }
    return result;
  };

  windowState(globalThis)['cspAddPolicy'] = function (
    document_: ZipCspDocument | null | undefined,
    text: unknown,
    disposition: unknown,
    source: unknown,
  ) {
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_ !== 'object' ||
      typeof text !== 'string' ||
      text.trim() === ''
    ) {
      return;
    }
    if (source === 'header') document_.__zipCSPHasHeaderPolicy = true;
    var list = policiesOf(document_);
    if (!Array.isArray(list)) list = [];
    var parsed = zipHost.__zipCSPParse(text, disposition) as ZipCspPolicy[];
    if (!Array.isArray(parsed)) parsed = [];
    for (var index = 0; index < parsed.length; index++) {
      var policy = parsed[index]!;
      var duplicate = false;
      for (var existing = 0; existing < list.length; existing++) {
        if (
          list[existing]!.raw === policy.raw &&
          list[existing]!.disposition === policy.disposition
        ) {
          duplicate = true;
          break;
        }
      }
      if (!duplicate) list.push(policy);
      if (
        policy.disposition !== 'report-only' &&
        Object.prototype.hasOwnProperty.call(policy.directives, 'upgrade-insecure-requests')
      ) {
        document_.__zipUpgradeInsecureRequests = true;
      }
      if (
        policy.disposition !== 'report-only' &&
        Object.prototype.hasOwnProperty.call(policy.directives, 'block-all-mixed-content')
      ) {
        document_.__zipBlockAllMixedContent = true;
      }
      // A `sandbox` directive without `allow-same-origin` gives the document
      // an opaque origin, as a sandboxed frame has. `location.origin` and
      // `window.origin` read `opaqueOrigin` through the location module.
      if (
        source === 'header' &&
        policy.disposition !== 'report-only' &&
        Object.prototype.hasOwnProperty.call(policy.directives, 'sandbox')
      ) {
        var sandboxTokens = policy.directives['sandbox'];
        if (!Array.isArray(sandboxTokens) || sandboxTokens.indexOf('allow-same-origin') < 0) {
          windowState(globalThis)['opaqueOrigin'] = true;
        }
      }
    }
  };
  (zipHost as unknown as Record<string, unknown>)['__zipCSPPoliciesOf'] = function (
    document_: unknown,
  ) {
    var list = policiesOf(document_);
    var header =
      document_ !== null &&
      document_ !== undefined &&
      typeof document_ === 'object' &&
      (document_ as ZipCspDocument).__zipCSPHasHeaderPolicy === true;
    var out: Array<{ raw: string; disposition: string; header: boolean }> = [];
    for (var index = 0; index < list.length; index++) {
      out.push({ raw: list[index]!.raw, disposition: list[index]!.disposition, header: header });
    }
    return out;
  };
}
