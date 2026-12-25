// Frame navigation interception by an active service worker: the active worker
// whose scope matches the frame URL gets a `fetch` event before the network
// loader runs. A synchronous `Response` from `respondWith` becomes the frame
// resource; anything else falls back to the network path.
import { host as zipHost } from 'zip:host';
import type { FrameResource } from './types';

interface WorkerDataLike {
  realmId: number;
  scope: string;
  state: string;
}
interface RegistrationLike {
  scope: string;
  active: WorkerDataLike | null;
  unregistered: boolean;
}
interface RegistryLike {
  records?: Record<string, RegistrationLike>;
}

function registryOf(): RegistryLike | null {
  var host = zipHost as unknown as { __zipSwRegistry?: RegistryLike };
  if (host.__zipSwRegistry) return host.__zipSwRegistry;
  var shared = globalThis as unknown as { __zipSwRegistry?: RegistryLike };
  if (shared.__zipSwRegistry) return shared.__zipSwRegistry;
  return null;
}

function activeWorkerFor(url: string): WorkerDataLike | null {
  var registry = registryOf();
  if (registry === null || registry.records === undefined) return null;
  var target: URL;
  try {
    target = new URL(url);
  } catch (error) {
    return null;
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return null;
  var best: WorkerDataLike | null = null;
  var bestLength = -1;
  for (var key in registry.records) {
    var record = registry.records[key];
    if (record === undefined || record === null || record.unregistered === true) continue;
    var active = record.active;
    if (
      active === null ||
      active === undefined ||
      !(active.realmId > 0) ||
      active.state === 'redundant'
    ) {
      continue;
    }
    var scopeUrl: URL;
    try {
      scopeUrl = new URL(record.scope);
    } catch (error) {
      continue;
    }
    if (scopeUrl.origin !== target.origin) continue;
    var scopePath = scopeUrl.pathname === '' ? '/' : scopeUrl.pathname;
    if (target.pathname.indexOf(scopePath) !== 0) continue;
    if (scopePath.length > bestLength) {
      best = active;
      bestLength = scopePath.length;
    }
  }
  return best;
}

function decodeBytes(byteString: string): string {
  var bytes = new Uint8Array(byteString.length);
  for (var index = 0; index < byteString.length; index += 1) {
    bytes[index] = byteString.charCodeAt(index) & 0xff;
  }
  var Decoder = (
    globalThis as { TextDecoder?: new (label?: string) => { decode(input: Uint8Array): string } }
  ).TextDecoder;
  if (typeof Decoder === 'function') {
    try {
      return new Decoder('utf-8').decode(bytes);
    } catch (error) {}
  }
  var out = '';
  for (var next = 0; next < bytes.length; next += 1) {
    out += String.fromCharCode(bytes[next]!);
  }
  return out;
}

function headerValues(headers: string[][], name: string): string[] {
  var values: string[] = [];
  for (var index = 0; index < headers.length; index += 1) {
    var pair = headers[index]!;
    if (pair[0]!.toLowerCase() === name) values.push(pair[1]!);
  }
  return values;
}

export function serviceWorkerFrameResource(url: string): FrameResource | null {
  var worker = activeWorkerFor(url);
  if (worker === null) return null;
  var host = zipHost as unknown as {
    __zipSwFetch?: (
      id: number,
      url: string,
      method: string,
      headers: string,
      referrer: string,
    ) => string | undefined;
  };
  if (typeof host.__zipSwFetch !== 'function') return null;
  var target: URL;
  try {
    target = new URL(url);
  } catch (error) {
    return null;
  }
  target.hash = '';
  var raw: unknown;
  try {
    raw = host.__zipSwFetch(worker.realmId, target.href, 'GET', '', '');
  } catch (error) {
    return null;
  }
  if (typeof raw !== 'string' || raw === '') return null;
  var parsed: { status?: unknown; headers?: unknown; body?: unknown };
  try {
    parsed = JSON.parse(raw) as { status?: unknown; headers?: unknown; body?: unknown };
  } catch (error) {
    return null;
  }
  if (typeof parsed.body !== 'string') return null;
  var headers: string[][] = [];
  if (Array.isArray(parsed.headers)) {
    for (var index = 0; index < parsed.headers.length; index += 1) {
      var pair = parsed.headers[index];
      if (Array.isArray(pair) && pair.length >= 2) {
        headers.push([String(pair[0]), String(pair[1])]);
      }
    }
  }
  var resource: FrameResource = {
    text: decodeBytes(parsed.body),
    url: url,
    urlList: url,
  };
  var contentType = headerValues(headers, 'content-type');
  if (contentType.length > 0) resource.contentType = contentType[0];
  var xfo = headerValues(headers, 'x-frame-options');
  if (xfo.length > 0) resource.xFrameOptions = xfo.join('\n');
  var csp = headerValues(headers, 'content-security-policy');
  if (csp.length > 0) resource.contentSecurityPolicy = csp.join('\n');
  var cspReportOnly = headerValues(headers, 'content-security-policy-report-only');
  if (cspReportOnly.length > 0) resource.contentSecurityPolicyReportOnly = cspReportOnly.join('\n');
  var referrerPolicy = headerValues(headers, 'referrer-policy');
  if (referrerPolicy.length > 0) resource.referrerPolicy = referrerPolicy[0];
  var refresh = headerValues(headers, 'refresh');
  if (refresh.length > 0) resource.refresh = refresh[0];
  return resource;
}
