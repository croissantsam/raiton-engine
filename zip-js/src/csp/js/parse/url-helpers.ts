import { host as zipHost } from 'zip:host';
import type { ZipCspDoc, ZipCspNode, ZipCspPolicy } from './types';
export function documentUrl(document_: ZipCspDoc | null | undefined): string {
  if (
    document_ !== null &&
    document_ !== undefined &&
    typeof document_.URL === 'string' &&
    document_.URL !== '' &&
    document_.URL !== 'about:blank' &&
    document_.URL !== 'about:srcdoc'
  ) {
    return document_.URL;
  }
  try {
    if (
      (globalThis as unknown as { parent?: unknown }).parent &&
      (globalThis as unknown as { parent?: unknown }).parent !== globalThis &&
      globalThis.parent.location &&
      typeof globalThis.parent.location.href === 'string' &&
      globalThis.parent.location.href !== 'about:blank' &&
      globalThis.parent.location.href !== 'about:srcdoc'
    ) {
      return globalThis.parent.location.href;
    }
  } catch (error) {}
  try {
    var loc = globalThis.location && globalThis.location.href;
    if (typeof loc === 'string' && loc !== '' && loc !== 'about:blank' && loc !== 'about:srcdoc') {
      return loc;
    }
  } catch (error) {}
  return '';
}

export function absoluteUrl(value: unknown, document_: ZipCspDoc | null | undefined): string {
  var text = String(value === null || value === undefined ? '' : value);
  var base = documentUrl(document_);
  try {
    if (typeof URL === 'function') {
      return base === '' ? new URL(text).href : new URL(text, base).href;
    }
  } catch (error) {}
  return text;
}

export function originOf(value: unknown): string {
  try {
    if (typeof URL === 'function') {
      var parsed = new URL(value as string);
      if (parsed.origin && parsed.origin !== 'null') {
        return String(parsed.origin).replace(/\/$/, '');
      }
      if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') {
        return 'null';
      }
      return parsed.protocol + '//' + parsed.host;
    }
  } catch (error) {}
  return '';
}

export function defaultPort(protocol: string): string {
  if (protocol === 'http:') return '80';
  if (protocol === 'https:') return '443';
  if (protocol === 'ws:') return '80';
  if (protocol === 'wss:') return '443';
  if (protocol === 'ftp:') return '21';
  return '';
}

export function sameOrigin(left: unknown, right: unknown): boolean {
  var a = originOf(left);
  var b = originOf(right);
  return a !== '' && a !== 'null' && a === b;
}

export function lowerTrim(value: unknown): string {
  return String(value).trim().toLowerCase();
}

export function isKeyword(token: string): boolean {
  return token.length >= 2 && token.charAt(0) === "'" && token.charAt(token.length - 1) === "'";
}

export function isNonceable(node: ZipCspNode): boolean {
  var names: string[];
  try {
    names = typeof node.getAttributeNames === 'function' ? node.getAttributeNames() : [];
  } catch (error) {
    return true;
  }
  for (var index = 0; index < names.length; index++) {
    var name = String(names[index]).toLowerCase();
    if (name.indexOf('<script') >= 0 || name.indexOf('<style') >= 0 || name.indexOf('<link') >= 0)
      return false;
    var value;
    try {
      value = typeof node.getAttribute === 'function' ? node.getAttribute(names[index]!) : null;
    } catch (error) {
      value = null;
    }
    if (value !== null && value !== undefined) {
      value = String(value).toLowerCase();
      if (
        value.indexOf('<script') >= 0 ||
        value.indexOf('<style') >= 0 ||
        value.indexOf('<link') >= 0
      )
        return false;
    }
  }
  return true;
}

export function base64ToHex(value: unknown): string | null {
  var binary;
  try {
    var normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
    if (normalized.length % 4 !== 0) {
      normalized += '===='.slice(normalized.length % 4);
    }
    binary = atob(normalized);
  } catch (error) {
    return null;
  }
  var hex = '';
  for (var index = 0; index < binary.length; index++) {
    var code = binary.charCodeAt(index);
    hex += (code < 16 ? '0' : '') + code.toString(16);
  }
  return hex.toLowerCase();
}

export function inlineHashMatches(list: ArrayLike<unknown>, text: unknown): boolean {
  if (typeof text !== 'string' || typeof zipHost.__zipCSPDigest !== 'function') {
    return false;
  }
  var computed: Record<string, string> = {};
  for (var index = 0; index < list.length; index++) {
    var token = String(list[index]).trim();
    if (token.length < 12 || token.charAt(0) !== "'" || token.charAt(token.length - 1) !== "'") {
      continue;
    }
    var inner = token.slice(1, -1);
    var dash = inner.indexOf('-');
    if (dash < 0) continue;
    var algorithm = inner.slice(0, dash).toLowerCase();
    if (algorithm !== 'sha256' && algorithm !== 'sha384' && algorithm !== 'sha512') {
      continue;
    }
    var expected = base64ToHex(inner.slice(dash + 1));
    if (expected === null) continue;
    if (computed[algorithm] === undefined) {
      computed[algorithm] = String(zipHost.__zipCSPDigest(algorithm, text)).toLowerCase();
    }
    if (computed[algorithm] === expected) return true;
  }
  return false;
}

export function directiveFor(
  policy: ZipCspPolicy,
  name: string,
): { name: string; list: string[] } | null {
  if (Object.prototype.hasOwnProperty.call(policy.directives, name)) {
    return { name: name, list: policy.directives[name]! };
  }
  return null;
}

export function directiveList(names: unknown[]): unknown[] {
  for (var index = 0; index < names.length; index++) {
    if (names[index] !== null && names[index] !== undefined) {
      names.push(names[index]);
    }
  }
  return names;
}

export function fetchDirectivesFor(kind: string): string[] {
  if (kind === 'img' || kind === 'img-src') return ['img-src', 'default-src'];
  if (kind === 'connect' || kind === 'connect-src') return ['connect-src', 'default-src'];
  if (kind === 'style' || kind === 'style-src')
    return ['style-src-elem', 'style-src', 'default-src'];
  if (kind === 'script' || kind === 'script-src')
    return ['script-src-elem', 'script-src', 'default-src'];
  if (kind === 'frame' || kind === 'frame-src') return ['frame-src', 'child-src', 'default-src'];
  if (kind === 'font' || kind === 'font-src') return ['font-src', 'default-src'];
  if (kind === 'media' || kind === 'media-src') return ['media-src', 'default-src'];
  if (kind === 'object' || kind === 'object-src') return ['object-src', 'default-src'];
  if (kind === 'worker' || kind === 'worker-src')
    return ['worker-src', 'child-src', 'script-src', 'default-src'];
  if (kind === 'base-uri') return ['base-uri'];
  if (kind === 'form-action') return ['form-action'];
  if (kind === 'frame-ancestors') return ['frame-ancestors'];
  return [kind, 'default-src'];
}

export function controllingDirective(
  policy: ZipCspPolicy,
  names: string[],
): { name: string; list: string[] } | null {
  for (var index = 0; index < names.length; index++) {
    var found = directiveFor(policy, names[index]!);
    if (found !== null) return found;
  }
  return null;
}

export function eventProperty(event: object, name: string, value: unknown): void {
  try {
    Object.defineProperty(event, name, {
      value: value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  } catch (error) {}
}
