// The ServiceWorkerContainer interface and its registration methods.
import { windowState } from '../../shared/window-state';
import type { RegistrationData, RegistryData, SwHost, WorkerData } from './container-types';
import {
  baseHref,
  collectPorts,
  defineGetter,
  defineHandler,
  defineMethod,
  fire,
  installInterface,
  installServiceWorkerNavigator,
  inScope,
  originOf,
  withoutFragment,
} from './container-helpers';

export interface ServiceWorkerContainerDeps {
  host: SwHost;
  hasDocument: boolean;
  eventTargetCtor: { prototype: object };
  registry: RegistryData;
  workerWrapperOf: (data: WorkerData | null) => object | null;
  createRegistration: (record: RegistrationData) => object;
  registrationWrapperOf: (record: RegistrationData | null) => object | null;
  createWorkerData: (record: RegistrationData, script: string, scope: string) => WorkerData;
  startInstall: (record: RegistrationData, data: WorkerData) => void;
  setWorkerState: (data: WorkerData, state: string) => void;
  removeRecord: (record: RegistrationData) => void;
  realmTopLevel: () => boolean;
}

export interface ServiceWorkerContainerResult {
  container: object;
  containerHandlers: WeakMap<object, unknown>;
  documentUrl: string;
  isDocumentRealm: boolean;
  currentDocumentUrl: () => string;
  currentRealmHref: () => string;
  resolveInitialController: (force: boolean) => void;
  noteReadyActive: () => void;
  isReadySettled: () => boolean;
  getController: () => WorkerData | null;
  setController: (data: WorkerData | null) => void;
}

export function createServiceWorkerContainer(
  deps: ServiceWorkerContainerDeps,
): ServiceWorkerContainerResult {
  var host = deps.host;
  var hasDocument = deps.hasDocument;
  var eventTargetCtor = deps.eventTargetCtor;
  var registry = deps.registry;
  var workerWrapperOf = deps.workerWrapperOf;
  var createRegistration = deps.createRegistration;
  var registrationWrapperOf = deps.registrationWrapperOf;
  var createWorkerData = deps.createWorkerData;
  var startInstall = deps.startInstall;
  var setWorkerState = deps.setWorkerState;
  var removeRecord = deps.removeRecord;
  var realmTopLevel = deps.realmTopLevel;

  var containerHandlers = new WeakMap<object, unknown>();
  var controllerData: WorkerData | null = null;
  var pendingClientMessages = 0;

  function ServiceWorkerContainer() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ServiceWorkerContainer', ServiceWorkerContainer, eventTargetCtor);

  function parseUrl(raw: unknown, label: string): URL {
    var base = baseHref();
    if (base === '') throw new TypeError('Failed to register a ServiceWorker: no base URL');
    var parsed: URL;
    try {
      parsed = new URL(String(raw), base);
    } catch (error) {
      throw new TypeError('Failed to register a ServiceWorker: ' + label + ' is not a valid URL');
    }
    return parsed;
  }
  function scriptDirectory(href: string): string {
    try {
      var parsed = new URL(href);
      var slash = parsed.pathname.lastIndexOf('/');
      parsed.pathname = parsed.pathname.slice(0, slash + 1);
      parsed.search = '';
      parsed.hash = '';
      return parsed.href;
    } catch (error) {
      var slash = href.lastIndexOf('/');
      return slash === -1 ? href : href.slice(0, slash + 1);
    }
  }
  function isHttp(url: URL): boolean {
    return url.protocol === 'https:' || url.protocol === 'http:';
  }
  function hasEncodedSlash(url: URL): boolean {
    return /%2f|%5c/i.test(url.pathname);
  }

  var container = Object.create(ServiceWorkerContainer.prototype) as object;
  function resolveInitialController(force: boolean): void {
    if (controllerData !== null) return;
    if (!isDocumentRealm) return;
    void force;
    var url = withoutFragment(realmHref());
    if (url === '' || url === 'about:blank') return;
    documentUrl = url;
    var bestScope: string | null = null;
    var bestWorker: WorkerData | null = null;
    for (var index = 0; index < initialCandidates.length; index++) {
      var candidate = initialCandidates[index]!;
      if (originOf(url) !== originOf(candidate.scope)) continue;
      if (!inScope(url, candidate.scope)) continue;
      if (bestScope === null || candidate.scope.length > bestScope.length) {
        bestScope = candidate.scope;
        bestWorker = candidate.worker;
      }
    }
    if (bestWorker !== null) {
      controllerData = bestWorker;
    }
  }
  function realmConnected(): boolean {
    if (!hasDocument) return false;
    var frameElement = (globalThis as { frameElement?: { isConnected?: boolean } | null })
      .frameElement;
    if (frameElement !== undefined && frameElement !== null && frameElement.isConnected === false) {
      return false;
    }
    var doc = (globalThis as { document?: { documentElement?: { isConnected?: boolean } } })
      .document;
    if (doc === undefined || doc === null) return false;
    var root = doc.documentElement;
    return root === undefined || root.isConnected !== false;
  }
  defineGetter(ServiceWorkerContainer.prototype, 'controller', function (this: object) {
    if (this !== container) throw new TypeError('Illegal invocation');
    resolveInitialController(true);
    if (controllerData !== null && !realmConnected()) controllerData = null;
    return workerWrapperOf(controllerData);
  });

  var readyResolve: ((registration: object | null) => void) | null = null;
  var readySettled = false;
  var readyAccessed = false;
  var readyPromise = new Promise(function (resolve) {
    readyResolve = resolve as (registration: object | null) => void;
  });

  function settleReady(record: RegistrationData | null): void {
    if (readySettled) return;
    readySettled = true;
    if (readyResolve !== null) {
      var resolveReady = readyResolve;
      readyResolve = null;
      resolveReady(registrationWrapperOf(record));
    }
  }

  function trySettleReady(): void {
    if (readySettled || !hasDocument) return;
    var href = currentDocumentUrl();
    if (href === '' || href === 'about:blank') return;
    var origin = originOf(href);
    var best: RegistrationData | null = null;
    for (var index = 0; index < registry!.scopes.length; index++) {
      var candidate = registry!.records[registry!.scopes[index]!];
      if (candidate === undefined || candidate.unregistered) continue;
      if (originOf(candidate.scope) !== origin) continue;
      if (!inScope(href, candidate.scope)) continue;
      if (best === null || candidate.scope.length > best.scope.length) best = candidate;
    }
    if (best !== null && best.active !== null) settleReady(best);
  }

  defineGetter(ServiceWorkerContainer.prototype, 'ready', function (this: object) {
    if (this !== container) return Promise.reject(new TypeError('Illegal invocation'));
    readyAccessed = true;
    trySettleReady();
    return readyPromise;
  });
  defineMethod(
    ServiceWorkerContainer.prototype,
    'register',
    function register(this: object, scriptURL: unknown, options: unknown): Promise<object> {
      if (this !== container) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      if (arguments.length < 1) {
        return Promise.reject(
          new TypeError(
            "Failed to execute 'register' on 'ServiceWorkerContainer': 1 argument required.",
          ),
        );
      }
      try {
        if (typeof host.__zipSwCreate !== 'function') {
          throw new TypeError('Failed to register a ServiceWorker: service workers unavailable');
        }
        var base = parseUrl(baseHref(), 'base URL');
        var script = parseUrl(scriptURL, 'script URL');
        if (!isHttp(script)) {
          throw new TypeError('Failed to register a ServiceWorker: script URL must be http(s)');
        }
        if (script.origin !== base.origin) {
          throw new TypeError('Failed to register a ServiceWorker: script URL is not same origin');
        }
        if (hasEncodedSlash(script)) {
          throw new TypeError(
            'Failed to register a ServiceWorker: script URL must not contain an encoded slash',
          );
        }
        var scriptHref = withoutFragment(script.href);
        var setting: Record<string, unknown> =
          options === undefined || options === null ? {} : (options as Record<string, unknown>);
        var scopeRaw = setting['scope'];
        var scope = parseUrl(
          scopeRaw === undefined ? scriptDirectory(scriptHref) : scopeRaw,
          'scope URL',
        );
        if (!isHttp(scope)) {
          throw new TypeError('Failed to register a ServiceWorker: scope URL must be http(s)');
        }
        if (scope.origin !== base.origin) {
          throw new TypeError('Failed to register a ServiceWorker: scope URL is not same origin');
        }
        if (hasEncodedSlash(scope)) {
          throw new TypeError(
            'Failed to register a ServiceWorker: scope URL must not contain an encoded slash',
          );
        }
        var scopeHref = withoutFragment(scope.href);
        if (scopeHref.indexOf(scriptDirectory(scriptHref)) !== 0) {
          var allowedHref = '';
          if (typeof host.__zipSwAllowedScope === 'function') {
            var allowedRaw = host.__zipSwAllowedScope(scriptHref, baseHref());
            if (typeof allowedRaw === 'string' && allowedRaw !== '') {
              try {
                allowedHref = new URL(allowedRaw, scriptHref).href;
              } catch (error) {}
            }
          }
          if (allowedHref === '' || scopeHref.indexOf(allowedHref) !== 0) {
            throw new DOMException(
              'Failed to register a ServiceWorker: scope ' +
                scopeHref +
                ' is not within script directory ' +
                scriptDirectory(scriptHref),
              'SecurityError',
            );
          }
        }
        var typeValue = setting['type'];
        if (typeValue !== undefined && String(typeValue) !== 'classic') {
          throw new TypeError('Failed to register a ServiceWorker: unsupported worker type');
        }
        var updateViaCache = setting['updateViaCache'];
        var cacheMode = updateViaCache === undefined ? 'imports' : String(updateViaCache);
        if (cacheMode !== 'imports' && cacheMode !== 'all' && cacheMode !== 'none') {
          throw new TypeError('Failed to register a ServiceWorker: invalid updateViaCache');
        }
        var existing = registry!.records[scopeHref];
        if (
          existing !== undefined &&
          !existing.unregistered &&
          existing.scriptURL === scriptHref &&
          (existing.installing !== null || existing.waiting !== null || existing.active !== null)
        ) {
          existing.updateViaCache = cacheMode;
          return Promise.resolve(createRegistration(existing));
        }
        var record: RegistrationData;
        if (existing !== undefined && !existing.unregistered) {
          record = existing;
        } else {
          record = {
            scope: scopeHref,
            scriptURL: scriptHref,
            updateViaCache: cacheMode,
            installing: null,
            waiting: null,
            active: null,
            preloadState: { enabled: false, headerValue: '' },
            unregistered: false,
            hadActive: false,
          };
          registry!.records[scopeHref] = record;
          if (registry!.scopes.indexOf(scopeHref) === -1) registry!.scopes.push(scopeHref);
        }
        record.scriptURL = scriptHref;
        record.updateViaCache = cacheMode;
        record.unregistered = false;
        try {
          var usageState = windowState(globalThis) as Record<string, unknown>;
          var keyOf = usageState['storageKey'];
          (record as unknown as Record<string, unknown>)['storageKey'] =
            typeof keyOf === 'function' ? String((keyOf as () => unknown)() || '') : '';
          (record as unknown as Record<string, unknown>)['size'] =
            (scriptHref.length + scopeHref.length) * 2 + 1024;
        } catch (error) {}
        var data = createWorkerData(record, scriptHref, scopeHref);
        if (record.installing !== null && record.installing !== data) {
          setWorkerState(record.installing, 'redundant');
        }
        record.installing = data;
        var workerId = host.__zipSwCreate(
          scriptHref,
          baseHref(),
          scopeHref,
          data.key,
          realmTopLevel(),
        );
        if (workerId === -1 || workerId === -3) {
          record.installing = null;
          Reflect.deleteProperty(registry!.workers, String(data.key));
          if (record.active === null && record.waiting === null) removeRecord(record);
          throw new TypeError(
            'Failed to register a ServiceWorker for scope ' +
              scopeHref +
              ' with script ' +
              scriptHref +
              ': the script failed',
          );
        }
        if (workerId === -2) {
          record.installing = null;
          Reflect.deleteProperty(registry!.workers, String(data.key));
          if (record.active === null && record.waiting === null) removeRecord(record);
          throw new DOMException(
            'Failed to register a ServiceWorker for scope ' +
              scopeHref +
              ' with script ' +
              scriptHref +
              ': the script has an unsupported MIME type',
            'SecurityError',
          );
        }
        if (typeof workerId !== 'number' || workerId <= 0) {
          record.installing = null;
          Reflect.deleteProperty(registry!.workers, String(data.key));
          if (record.active === null && record.waiting === null) removeRecord(record);
          throw new TypeError(
            'Failed to register a ServiceWorker for scope ' +
              scopeHref +
              ' with script ' +
              scriptHref +
              ': the script failed to load',
          );
        }
        data.realmId = workerId;
        registry!.realmKeys[String(workerId)] = data.key;
        startInstall(record, data);
        return Promise.resolve(createRegistration(record));
      } catch (error) {
        return Promise.reject(error);
      }
    },
    1,
  );
  defineMethod(
    ServiceWorkerContainer.prototype,
    'getRegistration',
    function getRegistration(this: object, clientURL: unknown = '') {
      if (this !== container) return Promise.reject(new TypeError('Illegal invocation'));
      try {
        var base = parseUrl(baseHref(), 'base URL');
        var target =
          clientURL === undefined || String(clientURL) === ''
            ? base
            : parseUrl(clientURL, 'client URL');
        var targetHref = withoutFragment(target.href);
        var realmOrigin = originOf(base.href);
        if (originOf(targetHref) !== realmOrigin) {
          throw new DOMException(
            'Failed to get a ServiceWorkerRegistration: the client URL is out of origin',
            'SecurityError',
          );
        }
        var best: RegistrationData | null = null;
        for (var index = 0; index < registry!.scopes.length; index++) {
          var record = registry!.records[registry!.scopes[index]!];
          if (record === undefined || record.unregistered) continue;
          if (originOf(record.scope) !== realmOrigin) continue;
          if (!inScope(targetHref, record.scope)) continue;
          if (best === null || record.scope.length > best.scope.length) best = record;
        }
        var found = best === null ? undefined : createRegistration(best);
        var body = hasDocument
          ? (globalThis as { document?: { body?: unknown } }).document?.body
          : null;
        if (hasDocument && (body === null || body === undefined)) {
          return new Promise(function (resolve) {
            setTimeout(function () {
              resolve(found);
            }, 0);
          });
        }
        return Promise.resolve(found);
      } catch (error) {
        return Promise.reject(error);
      }
    },
  );
  defineMethod(
    ServiceWorkerContainer.prototype,
    'getRegistrations',
    function getRegistrations(this: object) {
      if (this !== container) return Promise.reject(new TypeError('Illegal invocation'));
      var result: object[] = [];
      var realmOrigin = originOf(realmHref());
      for (var index = 0; index < registry!.scopes.length; index++) {
        var record = registry!.records[registry!.scopes[index]!];
        if (
          record !== undefined &&
          !record.unregistered &&
          originOf(record.scope) === realmOrigin
        ) {
          result.push(createRegistration(record));
        }
      }
      return Promise.resolve(result);
    },
  );
  defineMethod(
    ServiceWorkerContainer.prototype,
    'startMessages',
    function startMessages(this: object) {
      if (this !== container) throw new TypeError('Illegal invocation');
    },
  );
  defineHandler(
    ServiceWorkerContainer.prototype,
    containerHandlers,
    'oncontrollerchange',
    function (target: object) {
      return target === container;
    },
  );
  defineHandler(
    ServiceWorkerContainer.prototype,
    containerHandlers,
    'onmessage',
    function (target: object) {
      return target === container;
    },
  );
  defineHandler(
    ServiceWorkerContainer.prototype,
    containerHandlers,
    'onmessageerror',
    function (target: object) {
      return target === container;
    },
  );

  // ---- Navigator.serviceWorker --------------------------------------------
  installServiceWorkerNavigator(container, hasDocument);

  function realmHref(): string {
    var state = windowState(globalThis);
    var realmUrl = state['realmDocumentUrl'];
    if (typeof realmUrl === 'string' && realmUrl !== '') {
      return realmUrl;
    }
    var doc = (globalThis as { document?: { URL?: string } }).document;
    if (doc !== undefined && doc !== null && typeof doc.URL === 'string' && doc.URL !== '') {
      return doc.URL;
    }
    var loc = (globalThis as { location?: { href?: string } }).location;
    if (loc !== undefined && loc !== null && typeof loc.href === 'string' && loc.href !== '') {
      return loc.href;
    }
    return baseHref();
  }
  function currentDocumentUrl(): string {
    return withoutFragment(realmHref());
  }
  var documentUrl = currentDocumentUrl();
  var isDocumentRealm = hasDocument;
  var initialCandidates: Array<{ scope: string; worker: WorkerData }> = [];
  if (hasDocument) {
    for (var initialIndex = 0; initialIndex < registry!.scopes.length; initialIndex++) {
      var initialRecord = registry!.records[registry!.scopes[initialIndex]!];
      if (initialRecord === undefined || initialRecord.unregistered) continue;
      if (initialRecord.active === null) continue;
      initialCandidates.push({ scope: initialRecord.scope, worker: initialRecord.active });
    }
  }

  return {
    container: container,
    containerHandlers: containerHandlers,
    documentUrl: documentUrl,
    isDocumentRealm: isDocumentRealm,
    currentDocumentUrl: currentDocumentUrl,
    currentRealmHref: realmHref,
    resolveInitialController: resolveInitialController,
    noteReadyActive: function (): void {
      if (readyAccessed) trySettleReady();
    },
    isReadySettled: function () {
      return readySettled;
    },
    getController: function () {
      return controllerData;
    },
    setController: function (data: WorkerData | null) {
      controllerData = data;
    },
  };
}
