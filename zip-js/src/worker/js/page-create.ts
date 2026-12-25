// Creates a dedicated or shared worker through the host bridges.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
import type { WorkerCreateResult } from './page-types';
import { blobSource, crossOriginScript, pageOrigin, partitionSite, resolveUrl } from './page-url';

export function createWorker(
  name: string,
  isNew: boolean,
  count: number,
  url: unknown,
  shared: boolean,
  options: unknown,
): WorkerCreateResult {
  if (!isNew) {
    throw new TypeError("Failed to construct '" + name + "': use 'new'");
  }
  if (count < 1) {
    throw new TypeError("Failed to construct '" + name + "': 1 argument required");
  }
  var href = resolveUrl(url);
  var source = blobSource(href);
  var optionsRecord = options as { type?: unknown; name?: unknown };
  var typeValue = options !== null && typeof options === 'object' ? optionsRecord.type : undefined;
  var isModule = false;
  if (typeValue !== undefined) {
    var typeText = String(typeValue);
    if (typeText !== 'classic' && typeText !== 'module') {
      throw new TypeError('The provided value is not a valid WorkerType.');
    }
    isModule = typeText === 'module';
  }
  var page =
    typeof zipHost.__zipPolicyPageUrl === 'function'
      ? zipHost.__zipPolicyPageUrl(typeof document === 'undefined' ? null : document)
      : '';
  var policy =
    typeof zipHost.__zipReferrerPolicyOf === 'function'
      ? zipHost.__zipReferrerPolicyOf(typeof document === 'undefined' ? null : document)
      : 'strict-origin-when-cross-origin';
  var workerName =
    options !== null &&
    typeof options === 'object' &&
    optionsRecord.name !== undefined &&
    optionsRecord.name !== null
      ? String(optionsRecord.name)
      : shared && options !== null && options !== undefined && typeof options !== 'object'
        ? String(options)
        : '';
  var cspDocument =
    typeof document !== 'undefined' && document !== null
      ? document
      : zipHost.__zipCSPWorkerDocument || null;
  if (typeof zipHost.__zipMixedContentURL === 'function') {
    var mixedWorker = zipHost.__zipMixedContentURL(href, 'worker', cspDocument) as string | null;
    if (mixedWorker === null) {
      throw new TypeError('Failed to load worker script');
    }
    href = mixedWorker;
  }
  if (cspDocument !== null && typeof zipHost.__zipCSPAllowFetch === 'function') {
    if (zipHost.__zipCSPAllowFetch(cspDocument, 'worker-src', href, {}) === false) {
      throw new TypeError('Failed to load worker script');
    }
    var importMatch = /[?&]import_url=([^&#]*)/.exec(href);
    if (importMatch) {
      var importTarget: string | null = null;
      try {
        importTarget = decodeURIComponent(importMatch[1]!);
      } catch (error) {
        importTarget = null;
      }
      if (importTarget !== null && typeof zipHost.__zipMixedContentURL === 'function') {
        var mixedImport = zipHost.__zipMixedContentURL(importTarget, 'script', cspDocument) as
          | string
          | null;
        if (mixedImport === null) {
          throw new TypeError('Failed to load worker script');
        }
        importTarget = mixedImport;
      }
      if (
        importTarget !== null &&
        zipHost.__zipCSPAllowFetch(cspDocument, 'worker-src', importTarget, {}) === false
      ) {
        throw new TypeError('Failed to load worker script');
      }
      if (importTarget !== null && typeof zipHost.__zipFetchSync === 'function') {
        var current = importTarget;
        var allowed = false;
        for (var hops = 0; hops < 20; hops++) {
          var answer = zipHost.__zipFetchSync(
            'GET',
            current,
            '',
            null,
            'manual',
            page,
            policy,
            '',
            'same-origin',
            'no-cors',
            false,
            false,
            page,
          ) as unknown[] | null;
          if (!answer) break;
          var status = answer[1] as number;
          if (status >= 300 && status <= 399) {
            var location = '';
            var rows = String(answer[3] || '').split('\n');
            for (var row = 0; row < rows.length; row++) {
              var parts = rows[row]!.split('\u0000');
              if (parts.length >= 2 && parts[0]!.toLowerCase() === 'location') {
                location = parts[1]!;
                break;
              }
            }
            if (!location) break;
            var next = new URL(location, current).href;
            if (zipHost.__zipCSPAllowFetch(cspDocument, 'worker-src', next, {}) === false) {
              break;
            }
            current = next;
            continue;
          }
          allowed = status >= 200 && status < 300;
          break;
        }
        if (!allowed) throw new TypeError('Failed to load worker script');
      }
    }
  }
  var secureContextOf = windowState(globalThis)['secureContextOf'] as
    | ((doc?: unknown) => boolean | null)
    | undefined;
  var workerSecure = typeof secureContextOf === 'function' ? secureContextOf(cspDocument) : true;
  var perfBase =
    typeof globalThis.performance === 'object' &&
    globalThis.performance !== null &&
    typeof globalThis.performance.now === 'function'
      ? Number(globalThis.performance.now()) || 0
      : 0;
  var dateBase = Date.now();
  var forceFailure = crossOriginScript(href);
  var sharedKey = '';
  var credentials = 'same-origin';
  var extendedLifetime = false;
  var credentialsValue =
    options !== null && typeof options === 'object'
      ? (options as { credentials?: unknown }).credentials
      : undefined;
  if (credentialsValue !== undefined) {
    credentials = String(credentialsValue);
    if (credentials !== 'omit' && credentials !== 'same-origin' && credentials !== 'include') {
      throw new TypeError('The provided value is not a valid RequestCredentials.');
    }
  }
  var credentialOption = credentials;
  if (!isModule) {
    credentials = 'same-origin';
  }
  if (shared) {
    var extendedValue =
      options !== null && typeof options === 'object'
        ? (options as { extendedLifetime?: unknown }).extendedLifetime
        : undefined;
    extendedLifetime = extendedValue === true;
    sharedKey = partitionSite() + '\n' + pageOrigin() + '\n' + href + '\n' + workerName;
    var existing = zipHost.__zipSharedWorkerLookup(
      sharedKey,
      isModule,
      credentialOption,
      extendedLifetime,
    ) as unknown[] | null | undefined;
    if (existing !== null && existing !== undefined) {
      var existingId = Number(existing[0]) || 0;
      if (Number(existing[1]) !== 0) {
        return { id: 0, clientId: 0, mismatch: true };
      }
      var existingClient = Number(zipHost.__zipWorkerAddClient(existingId)) || 0;
      return { id: existingId, clientId: existingClient, mismatch: false };
    }
  }
  var allowHid = (globalThis as unknown as Record<string, unknown>)['__zipPolicyAllowsHid'];
  var hidAllowed = typeof allowHid === 'function' ? (allowHid as () => boolean)() === true : false;
  var storageTop = '';
  var storageOrigin = '';
  var storageHasAccess = false;
  var creatorState = windowState(globalThis);
  if (typeof creatorState['storageAccessContext'] === 'function') {
    try {
      var storageContext = (
        creatorState['storageAccessContext'] as () => {
          topLevelOrigin?: unknown;
          origin?: unknown;
          hasAccess?: unknown;
        }
      )();
      if (storageContext && typeof storageContext === 'object') {
        storageTop = String(storageContext.topLevelOrigin || '');
        storageOrigin = String(storageContext.origin || '');
        storageHasAccess = storageContext.hasAccess === true;
      }
    } catch (error) {}
  }
  var id = zipHost.__zipWorkerCreate(
    href,
    forceFailure ? null : source,
    shared,
    page,
    policy,
    isModule,
    cspDocument,
    workerSecure,
    workerName,
    perfBase,
    dateBase,
    forceFailure,
    credentials,
    (function () {
      var topObject = (globalThis as { top?: unknown }).top;
      if (topObject === undefined) {
        return (
          (zipHost as unknown as { __zipWorkerTopLevel?: boolean }).__zipWorkerTopLevel === true
        );
      }
      return topObject === globalThis;
    })(),
    hidAllowed,
    storageTop,
    storageOrigin,
    storageHasAccess,
  ) as number;
  if (!(id > 0)) {
    throw new TypeError('Failed to load worker script');
  }
  if (shared) {
    var createdClient = Number(zipHost.__zipWorkerAddClient(id)) || 0;
    zipHost.__zipSharedWorkerRegister(sharedKey, id, isModule, credentialOption, extendedLifetime);
    return { id: id, clientId: createdClient, mismatch: false };
  }
  return { id: id, clientId: 0, mismatch: false };
}
