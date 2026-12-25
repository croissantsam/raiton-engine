// Host hooks that set up the worker realm state from Rust-provided values.
//
// Rust writes the values onto the host object and calls these zero-argument
// hooks at the matching points of the worker install and worker thread start.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';

(function () {
  'use strict';

  interface WorkerHookHost {
    __zipCSPWorkerDocument?: {
      cspAddPolicy?: unknown;
    };
    __zipCSPOwnerDocument?: unknown;
    __zipCSPInherit?: (owner: unknown, worker: unknown) => void;
    __zipWorkerCSP?: unknown;
    __zipInheritedCSP?: unknown[];
    __zipWorkerStorageTop?: unknown;
    __zipWorkerStorageOrigin?: unknown;
    __zipWorkerStorageAccess?: unknown;
    __zipWorkerReferrerPolicy?: unknown;
    __zipWorkerCSPInstall?: () => void;
    __zipWorkerStorageContext?: () => void;
    __zipWorkerReferrerPolicyHook?: () => void;
    __zipWorkerCSPInherited?: () => void;
  }

  var host = zipHost as unknown as WorkerHookHost;

  function cspAddPolicy(target: unknown, raw: unknown, disposition: unknown): void {
    var state = windowState(globalThis);
    var add = state['cspAddPolicy'];
    if (typeof add === 'function') {
      (add as (document_: unknown, policy: unknown, type: unknown) => void)(
        target,
        raw,
        disposition,
      );
    }
  }

  host.__zipWorkerCSPInstall = function (): void {
    if (!host.__zipCSPWorkerDocument) return;
    if (host.__zipCSPOwnerDocument && typeof host.__zipCSPInherit === 'function') {
      host.__zipCSPInherit(host.__zipCSPOwnerDocument, host.__zipCSPWorkerDocument);
    }
    if (typeof host.__zipWorkerCSP === 'string' && host.__zipWorkerCSP !== '') {
      cspAddPolicy(host.__zipCSPWorkerDocument, host.__zipWorkerCSP, 'enforce');
    }
  };

  host.__zipWorkerStorageContext = function (): void {
    var state = windowState(globalThis);
    var top = String(host.__zipWorkerStorageTop || '');
    var origin = String(host.__zipWorkerStorageOrigin || '');
    var hasAccess = host.__zipWorkerStorageAccess === true;
    state['storageAccessContext'] = function () {
      return { topLevelOrigin: top, origin: origin, hasAccess: hasAccess };
    };
  };

  host.__zipWorkerReferrerPolicyHook = function (): void {
    var state = windowState(globalThis);
    state['referrerPolicy'] = host.__zipWorkerReferrerPolicy;
  };

  host.__zipWorkerCSPInherited = function (): void {
    var workerDoc = host.__zipCSPWorkerDocument;
    if (!workerDoc) return;
    var inherited = host.__zipInheritedCSP || [];
    for (var index = 0; index < inherited.length; index++) {
      var policy = inherited[index] as unknown[];
      cspAddPolicy(workerDoc, policy[0], policy[2] ? 'header' : undefined);
    }
    if (typeof host.__zipWorkerCSP === 'string' && host.__zipWorkerCSP !== '') {
      cspAddPolicy(workerDoc, host.__zipWorkerCSP, 'enforce');
    }
    delete (zipHost as unknown as Record<string, unknown>)['__zipInheritedCSP'];
  };
})();
