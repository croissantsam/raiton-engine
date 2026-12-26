import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
import {
  checkTransferPort,
  cloneNeedsFileList,
  commitTransferPorts,
  isTransferablePlatformObject,
  prepareCloneMessage,
  restoreFileLists,
} from './transfer';
type ZipWorkerScopeGlobals = {
  __zipWorkerShared?: boolean;
  __zipWorkerService?: boolean;
  __zipWorkerSharedPort?: ZipWorkerPort | null;
  __zipWorkerUrl?: string;
  __zipCSPWorkerDocument?: unknown;
  __zipCSPOwnerDocument?: unknown;
  __zipReferrerPolicy?: unknown;
  __zipWorkerLoadScript?: (url: string, base: string, policy: string) => unknown;
  __zipWorkerName?: string;
  __zipWorkerModule?: boolean;
  __zipObjectUrl?: (url: string) => unknown;
  __zipModuleLoadBlob?: (url: string) => string | null;
};
interface ZipWorkerPort {
  addEventListener?: (type: string, listener: unknown) => void;
  removeEventListener?: (type: string, listener: unknown) => void;
  dispatchEvent?: (event: Event) => boolean;
  onmessage?: ((event: Event) => unknown) | null;
  postMessage?: (message: unknown, transfer: unknown) => void;
  start?: () => void;
  close?: () => void;
}

(function () {
  'use strict';
  try {
    delete (globalThis as unknown as { event?: unknown }).event;
  } catch (error) {}
  function WorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  WorkerGlobalScope.prototype = Object.create(globalThis.EventTarget.prototype);
  Object.defineProperty(WorkerGlobalScope.prototype, 'constructor', {
    value: WorkerGlobalScope,
    writable: true,
    configurable: true,
  });
  WorkerGlobalScope.prototype.postMessage = function () {
    throw new TypeError('Illegal invocation');
  };
  WorkerGlobalScope.prototype.close = function () {};
  function DedicatedWorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  DedicatedWorkerGlobalScope.prototype = Object.create(WorkerGlobalScope.prototype);
  Object.defineProperty(DedicatedWorkerGlobalScope.prototype, 'constructor', {
    value: DedicatedWorkerGlobalScope,
    writable: true,
    configurable: true,
  });
  function SharedWorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  SharedWorkerGlobalScope.prototype = Object.create(WorkerGlobalScope.prototype);
  Object.defineProperty(SharedWorkerGlobalScope.prototype, 'constructor', {
    value: SharedWorkerGlobalScope,
    writable: true,
    configurable: true,
  });
  (globalThis as unknown as { WorkerGlobalScope: unknown }).WorkerGlobalScope = WorkerGlobalScope;
  (globalThis as unknown as { DedicatedWorkerGlobalScope: unknown }).DedicatedWorkerGlobalScope =
    DedicatedWorkerGlobalScope;
  (globalThis as unknown as { SharedWorkerGlobalScope: unknown }).SharedWorkerGlobalScope =
    SharedWorkerGlobalScope;
  var workerName = String((zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerName || '');
  Object.defineProperty(globalThis, 'name', {
    value: workerName,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  (globalThis as unknown as { onerror: unknown }).onerror = null;
  if ((zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerShared === true) {
    Object.setPrototypeOf(globalThis, SharedWorkerGlobalScope.prototype);
  } else {
    Object.setPrototypeOf(globalThis, DedicatedWorkerGlobalScope.prototype);
  }

  var href = String(zipHost.__zipWorkerUrl || '');
  var perfBase = Number((zipHost as unknown as Record<string, unknown>)['__zipWorkerPerfBase']);
  var dateBase = Number((zipHost as unknown as Record<string, unknown>)['__zipWorkerDateBase']);
  if (
    isFinite(perfBase) &&
    isFinite(dateBase) &&
    (zipHost as unknown as Record<string, unknown>)['__zipWorkerDateBase'] !== undefined &&
    typeof globalThis.performance === 'object' &&
    globalThis.performance !== null
  ) {
    globalThis.performance.now = function () {
      var elapsed = Date.now() - dateBase;
      var value = perfBase + (elapsed > 0 ? elapsed : 0) - 0.001;
      return value > 0.0001 ? value : 0.0001;
    };
  }
  var workerOrigin = '';
  if (typeof globalThis.URL === 'function') {
    try {
      workerOrigin = String(new globalThis.URL(href).origin);
    } catch (error) {
      workerOrigin = '';
    }
  }
  Object.defineProperty(WorkerGlobalScope.prototype, 'origin', {
    get: function () {
      return workerOrigin;
    },
    enumerable: true,
    configurable: true,
  });
  function WorkerLocation() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(WorkerLocation.prototype, Symbol.toStringTag, {
    value: 'WorkerLocation',
    configurable: true,
  });
  Object.defineProperty(WorkerLocation.prototype, Symbol.for('zip.workerUrl'), {
    value: null,
    writable: true,
    configurable: true,
  });
  var locationFields = [
    'href',
    'origin',
    'protocol',
    'host',
    'hostname',
    'port',
    'pathname',
    'search',
    'hash',
  ];
  var backingUrl;
  if (typeof globalThis.URL === 'function') {
    try {
      backingUrl = new globalThis.URL(href);
    } catch (error) {
      backingUrl = null;
    }
  }
  if (backingUrl === undefined || backingUrl === null) {
    backingUrl = {
      href: href,
      origin: workerOrigin,
      protocol: 'http:',
      host: '',
      hostname: '',
      port: '',
      pathname: '/',
      search: '',
      hash: '',
    };
  }
  var locationObject = Object.create(WorkerLocation.prototype);
  Object.defineProperty(locationObject, Symbol.for('zip.workerUrl'), {
    value: backingUrl,
    configurable: true,
  });
  for (var locationIndex = 0; locationIndex < locationFields.length; locationIndex++) {
    (function (field: string) {
      Object.defineProperty(WorkerLocation.prototype, field, {
        get: function () {
          var url = (this as Record<symbol, Record<string, string>>)[Symbol.for('zip.workerUrl')];
          return url === undefined ? '' : url[field] || '';
        },
        enumerable: true,
        configurable: true,
      });
    })(locationFields[locationIndex]!);
  }
  Object.defineProperty(WorkerLocation.prototype, 'toString', {
    value: function () {
      var url = (this as Record<symbol, Record<string, string>>)[Symbol.for('zip.workerUrl')];
      return url === undefined ? '' : url['href'] || '';
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  (globalThis as unknown as { WorkerLocation: unknown }).WorkerLocation = WorkerLocation;
  Object.defineProperty(WorkerGlobalScope.prototype, 'location', {
    get: function () {
      return locationObject;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'location', {
    value: locationObject,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  function WorkerNavigator() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(WorkerNavigator.prototype, Symbol.toStringTag, {
    value: 'WorkerNavigator',
    configurable: true,
  });
  var navigatorObject = (globalThis as unknown as { navigator: Record<string, unknown> }).navigator;
  if ((globalThis as unknown as { __zipSecureContext?: unknown }).__zipSecureContext === true) {
    function NavigatorUAData() {
      throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(NavigatorUAData.prototype, Symbol.toStringTag, {
      value: 'NavigatorUAData',
      configurable: true,
    });
    var uaData = Object.create(NavigatorUAData.prototype);
    Object.defineProperties(uaData, {
      brands: { value: [], enumerable: true },
      mobile: { value: false, enumerable: true },
      platform: { value: '', enumerable: true },
      getHighEntropyValues: {
        value: function (hints: string[]) {
          void hints;
          return Promise.resolve({
            brands: [],
            mobile: false,
            platform: '',
            architecture: 'x86',
            bitness: '64',
            model: '',
            platformVersion: '',
            fullVersionList: [],
            uaFullVersion: '',
            wow64: false,
            formFactors: [],
          });
        },
        enumerable: true,
      },
      toJSON: {
        value: function () {
          return { brands: [], mobile: false, platform: '' };
        },
        enumerable: true,
      },
    });
    Object.defineProperty(navigatorObject, 'userAgentData', {
      value: uaData,
      enumerable: true,
      configurable: true,
    });
    (globalThis as unknown as { NavigatorUAData: unknown }).NavigatorUAData = NavigatorUAData;
  }
  Object.setPrototypeOf(navigatorObject, WorkerNavigator.prototype);
  (globalThis as unknown as { WorkerNavigator: unknown }).WorkerNavigator = WorkerNavigator;
  (zipHost as unknown as ZipWorkerScopeGlobals).__zipCSPWorkerDocument = {
    URL: href,
    baseURI: href,
    defaultView: globalThis,
    __zipCSPPolicies: [],
    dispatchEvent: function (event: Event) {
      return (globalThis as unknown as EventTarget).dispatchEvent(event);
    },
  };

  if (workerOrigin === 'null') {
    (globalThis as unknown as { indexedDB: unknown }).indexedDB = {
      open: function () {
        throw new globalThis.DOMException('The origin is opaque.', 'SecurityError');
      },
    };
  }
  (globalThis as unknown as { importScripts: unknown }).importScripts = function importScripts() {
    if ((zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerModule === true) {
      throw new TypeError("Failed to execute 'importScripts': not allowed in a module worker.");
    }
    for (var index = 0; index < arguments.length; index += 1) {
      var rawUrl: unknown = arguments[index];
      var resolveSink =
        windowState(globalThis)['ttSink'] ||
        (globalThis as unknown as Record<string, unknown>)['__zipTTSink'];
      if (typeof resolveSink === 'function') {
        rawUrl = (resolveSink as (...args: unknown[]) => unknown)(
          zipHost.__zipCSPWorkerDocument,
          'TrustedScriptURL',
          rawUrl,
          'WorkerGlobalScope importScripts',
        );
      }
      var resolved = new globalThis.URL(String(rawUrl), href).href;
      if (typeof zipHost.__zipMixedContentURL === 'function') {
        var mixedScript = zipHost.__zipMixedContentURL(
          resolved,
          'script',
          zipHost.__zipCSPWorkerDocument,
        );
        if (mixedScript === null) {
          throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
        }
        resolved = mixedScript as string;
      }
      var cspDocument = zipHost.__zipCSPWorkerDocument || zipHost.__zipCSPOwnerDocument;
      if (
        cspDocument &&
        typeof zipHost.__zipCSPAllowFetch === 'function' &&
        zipHost.__zipCSPAllowFetch(cspDocument, 'worker-src', resolved, {}) === false
      ) {
        throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
      }
      var realmPolicy = windowState(globalThis)['referrerPolicy'];
      var policy =
        typeof realmPolicy === 'string' && realmPolicy !== ''
          ? realmPolicy
          : 'strict-origin-when-cross-origin';
      var text = zipHost.__zipWorkerLoadScript(resolved, href, policy, 'script', 'no-cors');
      if (typeof text !== 'string') {
        throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
      }
      try {
        var runner = windowState(globalThis)['evalTrusted'];
        if (typeof runner === 'function') runner(text);
        else (0, eval)(text);
      } catch (error) {
        if (
          error instanceof globalThis.SyntaxError &&
          error !== null &&
          typeof error === 'object'
        ) {
          var importError = error as { __zipImportUrl?: unknown };
          if (importError.__zipImportUrl === undefined) {
            importError.__zipImportUrl = resolved;
          }
        }
        throw error;
      }
    }
  };
  (zipHost as unknown as Record<string, unknown>)['__zipModuleLoadBlob'] = function (
    url: unknown,
  ): string | null {
    try {
      var scopeHost = zipHost as unknown as ZipWorkerScopeGlobals;
      var blob = scopeHost.__zipObjectUrl ? scopeHost.__zipObjectUrl(String(url)) : undefined;
      var blobClass = globalThis.Blob as unknown as {
        __bytes?: (value: unknown) => ArrayBufferLike;
      };
      if (blob !== undefined && blob !== null && typeof blobClass.__bytes === 'function') {
        var bytes = new Uint8Array(blobClass.__bytes(blob));
        return new globalThis.TextDecoder('utf-8').decode(bytes);
      }
    } catch (error) {}
    return null;
  };
  zipHost.__zipModuleImportContext = function () {
    var realmPolicy = windowState(globalThis)['referrerPolicy'];
    var policy =
      typeof realmPolicy === 'string' && realmPolicy !== ''
        ? realmPolicy
        : 'strict-origin-when-cross-origin';
    var credentials = (zipHost as unknown as Record<string, unknown>)['__zipWorkerCredentials'];
    return [
      String(zipHost.__zipWorkerUrl || href),
      policy,
      typeof credentials === 'string' && credentials !== '' ? credentials : 'same-origin',
    ];
  };
  zipHost.__zipCSPAllowModule = function (url, kind) {
    var moduleKind = kind ? String(kind).toLowerCase() : 'javascript';
    var doc =
      moduleKind === 'dynamic'
        ? zipHost.__zipCSPWorkerDocument || zipHost.__zipCSPOwnerDocument
        : zipHost.__zipCSPOwnerDocument || zipHost.__zipCSPWorkerDocument;
    if (doc && typeof zipHost.__zipCSPAllowFetch === 'function') {
      var directive = 'worker-src';
      if (moduleKind === 'dynamic') directive = 'script';
      else if (moduleKind === 'css') directive = 'style';
      else if (moduleKind === 'json' || moduleKind === 'text') directive = 'connect';
      return zipHost.__zipCSPAllowFetch(doc, directive, url, {});
    }
    return true;
  };
  function workerTransferPorts(transfer: unknown): unknown[] {
    if (transfer === undefined || transfer === null) return [];
    if (typeof transfer !== 'object') {
      throw new TypeError('The transfer list is not a sequence.');
    }
    var options = transfer as { transfer?: unknown; length?: unknown };
    if (typeof options.length !== 'number' && options.transfer !== undefined) {
      transfer = options.transfer;
      if (transfer === undefined || transfer === null) return [];
      if (typeof transfer !== 'object') {
        throw new TypeError('The transfer list is not a sequence.');
      }
    }
    var list = transfer as { length?: unknown; [index: number]: unknown };
    var length = typeof list.length === 'number' ? list.length : NaN;
    if (!isFinite(length) || length < 0) {
      throw new TypeError('The transfer list is not a sequence.');
    }
    var peers = (zipHost as unknown as Record<string, unknown>)['__zipMessagePortPeers'] as
      | WeakMap<object, unknown>
      | undefined;
    var ports: unknown[] = [];
    for (var index = 0; index < length; index += 1) {
      var item = list[index];
      if (item === null || item === undefined) {
        throw new TypeError('The transfer list has a null entry.');
      }
      if (isTransferablePlatformObject(item)) {
        checkTransferPort(item);
        ports.push(item);
        continue;
      }
      if (
        (typeof globalThis.ArrayBuffer === 'function' && item instanceof globalThis.ArrayBuffer) ||
        (typeof globalThis.ArrayBuffer === 'function' &&
          typeof globalThis.ArrayBuffer.isView === 'function' &&
          globalThis.ArrayBuffer.isView(item))
      ) {
        continue;
      }
      throw new globalThis.DOMException('The object cannot be transferred.', 'DataCloneError');
    }
    return ports;
  }
  function cloneRejection(error: unknown): unknown {
    if (typeof globalThis.DOMException === 'function' && error instanceof globalThis.DOMException) {
      return error;
    }
    var message =
      error && (error as { message?: unknown }).message !== undefined
        ? String((error as { message?: unknown }).message)
        : 'The object could not be cloned.';
    if (
      message.indexOf('DataCloneError') < 0 &&
      message.indexOf('could not be cloned') < 0 &&
      message.indexOf('cannot be transferred') < 0 &&
      message.indexOf('could not be serialized') < 0
    ) {
      return error;
    }
    return new globalThis.DOMException(message.replace(/^DataCloneError: /, ''), 'DataCloneError');
  }
  globalThis.postMessage = function postMessage(message, transfer) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'postMessage': 1 argument required, but only 0 present.",
      );
    }
    if (message === globalThis.navigator) {
      throw new globalThis.DOMException('The object could not be cloned.', 'DataCloneError');
    }
    var ports = workerTransferPorts(arguments.length > 1 ? transfer : undefined);
    var outgoing = ports.length > 0 ? prepareCloneMessage(message, ports) : message;
    var shared = (zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerShared === true;
    var posted = ports;
    if (!shared && ports.length > 0) {
      var exportPort = (zipHost as unknown as Record<string, unknown>)['__zipPortExport'] as
        | ((port: unknown) => unknown)
        | undefined;
      posted = ports.map(function (port) {
        if (
          typeof exportPort === 'function' &&
          port !== null &&
          typeof port === 'object' &&
          Object.prototype.toString.call(port) === '[object MessagePort]'
        ) {
          return exportPort(port);
        }
        return port;
      });
    }
    try {
      zipHost.__zipWorkerPostMessage(outgoing, transfer, posted);
      commitTransferPorts(ports);
    } catch (error) {
      if (cloneNeedsFileList(error)) {
        try {
          zipHost.__zipWorkerPostMessage(prepareCloneMessage(message, ports), transfer, posted);
          commitTransferPorts(ports);
          return;
        } catch (retryError) {
          throw cloneRejection(retryError);
        }
      }
      throw cloneRejection(error);
    }
  };
  var closed = false;
  var closedTimerId = 0;
  globalThis.close = function close() {
    closed = true;
    zipHost.__zipWorkerClose();
  };
  function reportCallbackError(error: unknown): void {
    var report = windowState(globalThis)['reportException'];
    if (typeof report === 'function') {
      (report as (e: unknown, t?: unknown) => void)(error, globalThis);
      return;
    }
    var reporter = windowState(globalThis)['workerReportError'];
    if (typeof reporter === 'function') {
      (reporter as (m: string, f: string, l: number, c: number, e: unknown) => void)(
        String(error),
        href,
        0,
        0,
        error,
      );
    }
  }
  function callHandler(target: unknown, handler: unknown, event: unknown): void {
    try {
      if (typeof handler === 'function') {
        (handler as (this: unknown, event: unknown) => unknown).call(target, event);
      } else if (
        handler !== null &&
        handler !== undefined &&
        typeof (handler as { handleEvent?: unknown }).handleEvent === 'function'
      ) {
        (handler as { handleEvent: (event: unknown) => unknown }).handleEvent(event);
      }
    } catch (error) {
      reportCallbackError(error);
    }
  }
  zipHost.__zipWorkerOnMessage = function (data, ports, clientId) {
    var rawList = Array.isArray(ports) ? ports : [];
    var fromMarker = (zipHost as unknown as Record<string, unknown>)['__zipPortFromMarker'] as
      | ((marker: unknown) => unknown)
      | undefined;
    var list =
      typeof fromMarker === 'function'
        ? rawList.map(function (marker) {
            return (fromMarker as (marker: unknown) => unknown)(marker);
          })
        : rawList;
    var source: MessageEventSource | null = null;
    if (
      (zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerShared === true ||
      (zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerService === true
    ) {
      var sourceLookup = (globalThis as unknown as Record<string, unknown>)['__zipSwClientSource'];
      if (typeof sourceLookup === 'function') {
        var lookedUp = (sourceLookup as (id: unknown) => unknown)(Number(clientId) || 0);
        if (lookedUp !== undefined && lookedUp !== null) {
          source = lookedUp as MessageEventSource;
        }
      }
    }
    var event = new globalThis.MessageEvent('message', {
      data: restoreFileLists(data, list),
      ports: list,
      source: source,
    });
    var adapt = (globalThis as unknown as Record<string, unknown>)['__zipSwAdaptMessage'];
    if (typeof adapt === 'function') {
      (adapt as (event: unknown) => void)(event);
    }
    if ((zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerShared === true) {
      var port = sharedPorts.get(Number(clientId) || 0);
      if (port === undefined) return;
      var listener = port.onmessage;
      var addListener = port.addEventListener;
      var removeListener = port.removeEventListener;
      var dispatch = port.dispatchEvent;
      if (typeof listener === 'function' && typeof addListener === 'function') {
        addListener.call(port, 'message', listener);
        try {
          if (typeof dispatch === 'function') dispatch.call(port, event);
        } catch (error) {
          reportCallbackError(error);
        }
        if (typeof removeListener === 'function') removeListener.call(port, 'message', listener);
        return;
      }
      if (typeof dispatch === 'function') {
        try {
          dispatch.call(port, event);
        } catch (error) {
          reportCallbackError(error);
        }
      }
      callHandler(port, port.onmessage, event);
      return;
    }
    (globalThis as unknown as EventTarget).dispatchEvent(event);
  };
  var sharedPorts = new Map<number, ZipWorkerPort>();
  if ((zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerShared === true) {
    try {
      delete (globalThis as unknown as { onmessage?: unknown }).onmessage;
    } catch (error) {}
    (globalThis as unknown as { onconnect: unknown }).onconnect = null;
    zipHost.__zipSharedWorkerConnect = function (clientId) {
      var key = Number(clientId) || 0;
      var sharedPort = Object.create(
        typeof globalThis.EventTarget === 'function'
          ? globalThis.EventTarget.prototype
          : Object.prototype,
      );
      sharedPort.onmessage = null;
      sharedPort.onmessageerror = null;
      sharedPort.postMessage = function postMessage(message: unknown, transfer: unknown) {
        if (arguments.length < 1) {
          throw new TypeError(
            "Failed to execute 'postMessage': 1 argument required, but only 0 present.",
          );
        }
        var ports = workerTransferPorts(arguments.length > 1 ? transfer : undefined);
        var outgoing = ports.length > 0 ? prepareCloneMessage(message, ports) : message;
        try {
          zipHost.__zipWorkerPostMessage(outgoing, transfer, ports, key);
          commitTransferPorts(ports);
        } catch (error) {
          if (cloneNeedsFileList(error)) {
            try {
              zipHost.__zipWorkerPostMessage(
                prepareCloneMessage(message, ports),
                transfer,
                ports,
                key,
              );
              commitTransferPorts(ports);
              return;
            } catch (retryError) {
              throw cloneRejection(retryError);
            }
          }
          throw cloneRejection(error);
        }
      };
      sharedPort.start = function start() {};
      sharedPort.close = function close() {
        sharedPort.onmessage = null;
      };
      sharedPorts.set(key, sharedPort as unknown as ZipWorkerPort);
      var event = new globalThis.MessageEvent('connect', {
        data: '',
        ports: [sharedPort],
        source: sharedPort,
      });
      var trustConnect = windowState(globalThis)['trustEvent'];
      if (typeof trustConnect === 'function') {
        (trustConnect as (event: unknown) => unknown)(event);
      }
      try {
        (globalThis as unknown as EventTarget).dispatchEvent(event);
      } catch (error) {
        reportCallbackError(error);
      }
      var connectHandler = (globalThis as unknown as { onconnect?: unknown }).onconnect;
      if (connectHandler !== undefined && connectHandler !== null) {
        callHandler(globalThis, connectHandler, event);
      }
    };
  }
  function timerCallback(callback: unknown, sinkName: string): (this: unknown) => unknown {
    if (typeof callback === 'function') {
      return callback as (this: unknown) => unknown;
    }
    var source = String(callback);
    var resolveSink =
      windowState(globalThis)['ttSink'] ||
      (globalThis as unknown as Record<string, unknown>)['__zipTTSink'];
    if (typeof resolveSink === 'function') {
      source = (resolveSink as (...args: unknown[]) => unknown)(
        zipHost.__zipCSPWorkerDocument,
        'TrustedScript',
        callback,
        sinkName,
      ) as string;
    }
    var allowEval = windowState(globalThis)['cspAllowEval'];
    if (
      typeof allowEval === 'function' &&
      (allowEval as (...args: unknown[]) => unknown)(zipHost.__zipCSPWorkerDocument, source) ===
        false
    ) {
      return function () {};
    }
    return function () {
      var runner = windowState(globalThis)['evalTrusted'];
      if (typeof runner === 'function') return runner(source);
      return (0, eval)(source);
    };
  }
  globalThis.setTimeout = function (callback, delay) {
    if (closed) return ++closedTimerId;
    return zipHost.__zipWorkerSetTimer(
      timerCallback(callback, 'WorkerGlobalScope setTimeout'),
      Number(delay) || 0,
      false,
    ) as number;
  };
  globalThis.setInterval = function (callback, delay) {
    if (closed) return ++closedTimerId;
    return zipHost.__zipWorkerSetTimer(
      timerCallback(callback, 'WorkerGlobalScope setInterval'),
      Number(delay) || 0,
      true,
    ) as number;
  };
  globalThis.clearTimeout = function (id) {
    zipHost.__zipWorkerClearTimer(Number(id));
  };
  globalThis.clearInterval = globalThis.clearTimeout;
  globalThis.requestAnimationFrame = function (callback) {
    return globalThis.setTimeout(callback, 0);
  };
  globalThis.cancelAnimationFrame = function () {};

  var reportingError = false;
  function errorMessageOf(thrown: unknown): string {
    try {
      if (
        thrown !== null &&
        thrown !== undefined &&
        (thrown as { message?: unknown }).message !== undefined
      ) {
        var name = (thrown as { name?: unknown }).name;
        var message = String((thrown as { message?: unknown }).message);
        return name ? String(name) + ': ' + message : message;
      }
      return String(thrown);
    } catch (error) {
      return '';
    }
  }
  function reportNestedError(thrown: unknown, fallbackFilename: string): void {
    var filename = fallbackFilename || href;
    var line = 0;
    try {
      var stack =
        thrown !== null && thrown !== undefined ? (thrown as { stack?: unknown }).stack : '';
      if (typeof stack === 'string') {
        var match = /(?:\(|\bat\s+)([^()\s]+):(\d+):(\d+)\)?/.exec(stack);
        if (match) {
          filename = match[1]!;
          line = Number(match[2]) || 0;
        }
      }
    } catch (error) {}
    zipHost.__zipWorkerErrorToPage(errorMessageOf(thrown), filename, line, 0);
  }
  zipHost.__zipWorkerReportError = function (
    message: unknown,
    filename: unknown,
    lineno: unknown,
    colno: unknown,
    error: unknown,
  ) {
    if (filename === undefined || filename === null || String(filename) === '') {
      filename = href;
    }
    if (reportingError) {
      zipHost.__zipWorkerErrorToPage(
        String(message || ''),
        String(filename || ''),
        Number(lineno) || 0,
        Number(colno) || 0,
      );
      return;
    }
    reportingError = true;
    try {
      var event = new globalThis.ErrorEvent('error', {
        message: String(message === undefined || message === null ? '' : message),
        filename: String(filename === undefined || filename === null ? '' : filename),
        lineno: Number(lineno) || 0,
        colno: Number(colno) || 0,
        error: error === undefined ? null : error,
        cancelable: true,
      });
      var trust = windowState(globalThis)['trustEvent'];
      if (typeof trust === 'function') {
        (trust as (event: unknown) => unknown)(event);
      }
      try {
        (globalThis as unknown as EventTarget).dispatchEvent(event);
      } catch (thrown) {
        reportNestedError(thrown, event.filename);
      }
      var handled = event.defaultPrevented;
      if (!handled && (zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerShared !== true) {
        zipHost.__zipWorkerErrorToPage(event.message, event.filename, event.lineno, event.colno);
      }
    } finally {
      reportingError = false;
    }
  };

  windowState(globalThis)['workerReportError'] = zipHost.__zipWorkerReportError;

  // A worker has no document, so responseXML is not exposed there.
  if (
    typeof globalThis.XMLHttpRequest === 'function' &&
    globalThis.XMLHttpRequest.prototype !== null &&
    globalThis.XMLHttpRequest.prototype !== undefined
  ) {
    try {
      delete (globalThis.XMLHttpRequest.prototype as unknown as { responseXML?: unknown })
        .responseXML;
    } catch (error) {}
  }
})();
