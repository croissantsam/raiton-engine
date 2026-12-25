// The WebHID page and worker API (`navigator.hid`, `HID`, `HIDDevice`,
// `HIDConnectionEvent` and `HIDInputReportEvent`).
//
// The engine has no HID device source, no permission prompt and no chooser.
// `getDevices()` resolves with an empty sequence when the `hid`
// permissions-policy feature allows the realm and rejects with `SecurityError`
// when it does not. `requestDevice()` validates its dictionary, then applies
// the policy check and rejects with `NotFoundError` because no device exists.
// All interfaces and `navigator.hid` are `[SecureContext]`. `HID` and the
// device and event interfaces are exposed in window and dedicated worker
// realms; `requestDevice` is window-only.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';

interface Allowlist {
  wildcard: boolean;
  origins: string[];
}

(function () {
  'use strict';

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  var isWindowRealm = typeof globalRecord['document'] !== 'undefined';
  if (isWindowRealm && globalRecord['isSecureContext'] !== true) {
    return;
  }
  if (globalRecord['HID'] !== undefined) {
    return;
  }

  // ---- permissions policy -------------------------------------------------

  function originOfUrl(url: unknown, base?: string): string {
    try {
      if (typeof url !== 'string' || url === '') return '';
      return new globalThis.URL(url, base).origin;
    } catch (error) {
      return '';
    }
  }

  function windowHref(win: unknown): string {
    if (win === null || win === undefined || typeof win !== 'object') return '';
    try {
      var state = windowState(win as object);
      var documentUrl = state['realmDocumentUrl'];
      if (typeof documentUrl === 'string' && documentUrl !== '') return documentUrl;
    } catch (error) {}
    try {
      var location = (win as { location?: { href?: unknown } }).location;
      if (location !== undefined && typeof location.href === 'string') return location.href;
    } catch (error) {}
    return '';
  }

  function windowOrigin(win: unknown): string {
    var href = windowHref(win);
    return href === '' ? '' : originOfUrl(href);
  }

  function parseAllowlist(value: string, selfOrigin: string, srcOrigin?: string): Allowlist {
    var text = value.trim();
    if (text === '*') return { wildcard: true, origins: [] };
    if (text === '') return { wildcard: false, origins: [] };
    if (text.charAt(0) === '(' && text.charAt(text.length - 1) === ')') {
      text = text.slice(1, -1).trim();
    }
    var result: Allowlist = { wildcard: false, origins: [] };
    if (text === '') return result;
    var tokens = text.split(/\s+/);
    for (var index = 0; index < tokens.length; index += 1) {
      var token = tokens[index]!;
      if (token === '') continue;
      if (token.charAt(0) === "'" && token.charAt(token.length - 1) === "'") {
        token = token.slice(1, -1);
      } else if (token.charAt(0) === '"' && token.charAt(token.length - 1) === '"') {
        token = token.slice(1, -1);
      }
      if (token === '*') {
        result.wildcard = true;
      } else if (token === 'self') {
        if (selfOrigin !== '' && result.origins.indexOf(selfOrigin) < 0) {
          result.origins.push(selfOrigin);
        }
      } else if (token === 'src') {
        if (srcOrigin !== undefined && srcOrigin !== '' && result.origins.indexOf(srcOrigin) < 0) {
          result.origins.push(srcOrigin);
        }
      } else if (token === 'none') {
        // An empty allowlist.
      } else {
        var origin = originOfUrl(token);
        if (origin !== '' && result.origins.indexOf(origin) < 0) {
          result.origins.push(origin);
        }
      }
    }
    return result;
  }

  function headerPolicyFor(
    document_: unknown,
    feature: string,
    selfOrigin: string,
  ): Allowlist | null {
    if (document_ === null || document_ === undefined || typeof document_ !== 'object') {
      return null;
    }
    var raw = (document_ as Record<string, unknown>)['__zipPermissionsPolicy'];
    if (typeof raw !== 'string' || raw.trim() === '') return null;
    var parts = raw.split(',');
    for (var index = 0; index < parts.length; index += 1) {
      var part = parts[index]!;
      var equals = part.indexOf('=');
      if (equals < 0) continue;
      var name = part.slice(0, equals).trim().toLowerCase();
      if (name !== feature) continue;
      return parseAllowlist(part.slice(equals + 1), selfOrigin);
    }
    return null;
  }

  function iframeAllowlist(
    frame: unknown,
    feature: string,
    parentOrigin: string,
    parentHref: string,
  ): Allowlist | null {
    if (frame === null || frame === undefined || typeof frame !== 'object') return null;
    var allow: unknown = null;
    try {
      var getAttribute = (frame as { getAttribute?: (name: string) => unknown }).getAttribute;
      if (typeof getAttribute === 'function') allow = getAttribute.call(frame, 'allow');
    } catch (error) {}
    if (allow === null || allow === undefined) return null;
    var entries = String(allow).split(';');
    for (var index = 0; index < entries.length; index += 1) {
      var tokens = entries[index]!.trim().split(/\s+/);
      if (tokens.length === 0 || tokens[0] === '') continue;
      if (tokens[0]!.toLowerCase() !== feature) continue;
      var listed = tokens.slice(1);
      if (listed.length === 0) {
        var stored = (frame as Record<string, unknown>)['__zipAllowSrcOrigin'];
        if (typeof stored === 'string') {
          return parseAllowlist("'src'", parentOrigin, stored);
        }
        var src = '';
        try {
          var srcAttribute = (frame as { getAttribute?: (name: string) => unknown }).getAttribute;
          if (typeof srcAttribute === 'function') {
            var raw = srcAttribute.call(frame, 'src');
            if (raw !== null && raw !== undefined) src = String(raw);
          }
        } catch (error) {}
        return parseAllowlist("'src'", parentOrigin, originOfUrl(src, parentHref));
      }
      return parseAllowlist(listed.join(' '), parentOrigin);
    }
    return null;
  }

  function intersectAllowlists(left: Allowlist, right: Allowlist): Allowlist {
    if (left.wildcard) return right;
    if (right.wildcard) return left;
    var origins: string[] = [];
    for (var index = 0; index < left.origins.length; index += 1) {
      var origin = left.origins[index]!;
      if (right.origins.indexOf(origin) >= 0) origins.push(origin);
    }
    return { wildcard: false, origins: origins };
  }

  function allowsOrigin(list: Allowlist, origin: string): boolean {
    if (list.wildcard) return true;
    return origin !== '' && list.origins.indexOf(origin) >= 0;
  }

  function realmAllowsHid(): boolean {
    if (!isWindowRealm) {
      return (
        (zipHost as unknown as Record<string, unknown>)['__zipWorkerPermissionsPolicyHid'] === true
      );
    }
    var document_ = (globalThis as unknown as { document?: unknown }).document;
    var selfOrigin = windowOrigin(globalThis);
    var frame: unknown = null;
    var parentWindow: unknown = null;
    try {
      frame = (globalThis as unknown as { frameElement?: unknown }).frameElement;
      parentWindow = (globalThis as unknown as { parent?: unknown }).parent;
    } catch (error) {}
    if (
      frame === null ||
      frame === undefined ||
      typeof frame !== 'object' ||
      parentWindow === null ||
      parentWindow === undefined ||
      parentWindow === globalThis
    ) {
      var topDeclared = headerPolicyFor(document_, 'hid', selfOrigin);
      if (topDeclared === null) return true;
      return allowsOrigin(topDeclared, selfOrigin);
    }
    var parentDocument: unknown = null;
    try {
      parentDocument = (parentWindow as { document?: unknown }).document;
    } catch (error) {}
    var parentOrigin = windowOrigin(parentWindow);
    var parentHref = windowHref(parentWindow);
    var parentDeclared = headerPolicyFor(parentDocument, 'hid', parentOrigin);
    var delegated = iframeAllowlist(frame, 'hid', parentOrigin, parentHref);
    var container: Allowlist;
    if (delegated !== null) {
      container =
        parentDeclared !== null ? intersectAllowlists(parentDeclared, delegated) : delegated;
    } else if (parentDeclared !== null) {
      container = parentDeclared;
    } else {
      container = { wildcard: false, origins: parentOrigin === '' ? [] : [parentOrigin] };
    }
    var ownDeclared = headerPolicyFor(document_, 'hid', selfOrigin);
    if (ownDeclared !== null) {
      container = intersectAllowlists(container, ownDeclared);
    }
    return allowsOrigin(container, selfOrigin);
  }

  globalRecord['__zipPolicyAllowsHid'] = realmAllowsHid;

  // ---- WebIDL helpers -----------------------------------------------------

  function setName(target: object, name: string, length: number): void {
    Object.defineProperty(target, 'name', { value: name, configurable: true });
    Object.defineProperty(target, 'length', { value: length, configurable: true });
  }

  function defineGlobal(name: string, value: unknown): void {
    Object.defineProperty(globalThis, name, {
      value: value,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }

  function eventTargetCtor(): { prototype: object } | null {
    var ctor = (globalThis as unknown as { EventTarget?: { prototype: object } }).EventTarget;
    return typeof ctor === 'function' ? ctor : null;
  }

  function eventCtor(): { prototype: object } | null {
    var ctor = (globalThis as unknown as { Event?: { prototype: object } }).Event;
    return typeof ctor === 'function' ? ctor : null;
  }

  function installInterface(
    name: string,
    ctor: object,
    parent: { prototype: object } | null,
  ): object {
    var proto = Object.create(parent !== null ? parent.prototype : Object.prototype) as object;
    if (parent !== null) {
      Object.setPrototypeOf(ctor, parent);
    }
    Object.defineProperty(ctor, 'prototype', {
      value: proto,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    Object.defineProperty(proto, 'constructor', {
      value: ctor,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(proto, Symbol.toStringTag, {
      value: name,
      configurable: true,
    });
    defineGlobal(name, ctor);
    return proto;
  }

  function defineMethod(proto: object, name: string, fn: object, length: number): void {
    setName(fn, name, length);
    Object.defineProperty(proto, name, {
      value: fn,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  function defineGetter(proto: object, attribute: string, getter: object): void {
    setName(getter, 'get ' + attribute, 0);
    Object.defineProperty(proto, attribute, {
      get: getter as unknown as () => unknown,
      enumerable: true,
      configurable: true,
    });
  }

  function defineAccessor(proto: object, attribute: string, getter: object, setter: object): void {
    setName(getter, 'get ' + attribute, 0);
    setName(setter, 'set ' + attribute, 1);
    Object.defineProperty(proto, attribute, {
      get: getter as unknown as () => unknown,
      set: setter as unknown as (value: unknown) => void,
      enumerable: true,
      configurable: true,
    });
  }

  function requireState<T>(states: WeakMap<object, T>, self: unknown): T {
    if (self === null || (typeof self !== 'object' && typeof self !== 'function')) {
      throw new TypeError('Illegal invocation');
    }
    var state = states.get(self as object);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  var handlerTables = new WeakMap<object, Record<string, unknown>>();

  function defineHandler(
    proto: object,
    attribute: string,
    require: (self: unknown) => object,
  ): void {
    var getter = function (this: unknown): unknown {
      var self = require(this);
      var table = handlerTables.get(self);
      return table === undefined || table[attribute] === undefined ? null : table[attribute];
    };
    var setter = function (this: unknown, value: unknown): void {
      var self = require(this);
      var table = handlerTables.get(self);
      if (table === undefined) {
        table = {};
        handlerTables.set(self, table);
      }
      table[attribute] = typeof value === 'function' ? value : null;
    };
    defineAccessor(proto, attribute, getter, setter);
  }

  function domException(message: string, name: string): unknown {
    return new globalThis.DOMException(message, name);
  }

  // ---- HIDDevice ----------------------------------------------------------

  interface DeviceState {
    opened: boolean;
    vendorId: number;
    productId: number;
    productName: string;
    collections: readonly unknown[];
  }

  var deviceStates = new WeakMap<object, DeviceState>();
  var deviceProto: object = {};

  function installDevice(): void {
    var parent = eventTargetCtor();
    function HIDDevice(this: object) {
      void this;
      throw new TypeError('Illegal constructor');
    }
    deviceProto = installInterface('HIDDevice', HIDDevice, parent);
    setName(HIDDevice, 'HIDDevice', 0);

    function requireDevice(self: unknown): object {
      requireState(deviceStates, self);
      return self as object;
    }
    defineHandler(deviceProto, 'oninputreport', requireDevice);
    defineGetter(deviceProto, 'opened', function (this: unknown): boolean {
      return requireState(deviceStates, this).opened;
    });
    defineGetter(deviceProto, 'vendorId', function (this: unknown): number {
      return requireState(deviceStates, this).vendorId;
    });
    defineGetter(deviceProto, 'productId', function (this: unknown): number {
      return requireState(deviceStates, this).productId;
    });
    defineGetter(deviceProto, 'productName', function (this: unknown): string {
      return requireState(deviceStates, this).productName;
    });
    defineGetter(deviceProto, 'collections', function (this: unknown): readonly unknown[] {
      return requireState(deviceStates, this).collections;
    });

    function rejectIllInvocation(): Promise<never> {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    defineMethod(
      deviceProto,
      'open',
      async function (this: unknown): Promise<undefined> {
        if (requireStateOrNull(deviceStates, this) === null) return rejectIllInvocation();
        return Promise.reject(
          domException(
            "Failed to execute 'open' on 'HIDDevice': The device is not available.",
            'NotFoundError',
          ),
        );
      },
      0,
    );
    defineMethod(
      deviceProto,
      'close',
      async function (this: unknown): Promise<undefined> {
        if (requireStateOrNull(deviceStates, this) === null) return rejectIllInvocation();
        return Promise.resolve(undefined);
      },
      0,
    );
    defineMethod(
      deviceProto,
      'forget',
      async function (this: unknown): Promise<undefined> {
        if (requireStateOrNull(deviceStates, this) === null) return rejectIllInvocation();
        return Promise.resolve(undefined);
      },
      0,
    );
    defineMethod(
      deviceProto,
      'sendReport',
      async function (this: unknown, reportId: unknown, data: unknown): Promise<undefined> {
        void reportId;
        void data;
        if (requireStateOrNull(deviceStates, this) === null) return rejectIllInvocation();
        return Promise.reject(
          domException(
            "Failed to execute 'sendReport' on 'HIDDevice': The device is not opened.",
            'InvalidStateError',
          ),
        );
      },
      2,
    );
    defineMethod(
      deviceProto,
      'sendFeatureReport',
      async function (this: unknown, reportId: unknown, data: unknown): Promise<undefined> {
        void reportId;
        void data;
        if (requireStateOrNull(deviceStates, this) === null) return rejectIllInvocation();
        return Promise.reject(
          domException(
            "Failed to execute 'sendFeatureReport' on 'HIDDevice': The device is not opened.",
            'InvalidStateError',
          ),
        );
      },
      2,
    );
    defineMethod(
      deviceProto,
      'receiveFeatureReport',
      async function (this: unknown, reportId: unknown): Promise<DataView> {
        void reportId;
        if (requireStateOrNull(deviceStates, this) === null) return rejectIllInvocation();
        return Promise.reject(
          domException(
            "Failed to execute 'receiveFeatureReport' on 'HIDDevice': The device is not opened.",
            'InvalidStateError',
          ),
        );
      },
      1,
    );
  }

  function requireStateOrNull<T>(states: WeakMap<object, T>, self: unknown): T | null {
    if (self === null || (typeof self !== 'object' && typeof self !== 'function')) return null;
    var state = states.get(self as object);
    return state === undefined ? null : state;
  }

  // ---- events -------------------------------------------------------------

  interface ConnectionEventState {
    device: object;
  }

  interface InputReportEventState {
    device: object;
    reportId: number;
    data: DataView;
  }

  var connectionStates = new WeakMap<object, ConnectionEventState>();
  var inputReportStates = new WeakMap<object, InputReportEventState>();

  function eventInitObject(init: unknown, name: string): Record<string, unknown> {
    if (init === null || init === undefined || typeof init !== 'object') {
      throw new TypeError(
        "Failed to construct '" + name + "': The provided value is not of type '" + name + "Init'.",
      );
    }
    return init as Record<string, unknown>;
  }

  function installConnectionEvent(): void {
    var event = eventCtor();
    function HIDConnectionEvent(this: object, type: unknown, init: unknown) {
      if (!(this instanceof HIDConnectionEvent)) {
        throw new TypeError(
          "Failed to construct 'HIDConnectionEvent': Please use the 'new' operator.",
        );
      }
      if (arguments.length < 2) {
        throw new TypeError(
          "Failed to construct 'HIDConnectionEvent': 2 arguments required, but only " +
            String(arguments.length) +
            ' present.',
        );
      }
      var dictionary = eventInitObject(init, 'HIDConnectionEvent');
      var device = dictionary['device'];
      if (device === undefined || device === null || typeof device !== 'object') {
        throw new TypeError(
          "Failed to construct 'HIDConnectionEvent': The provided value is not of type 'HIDDevice'.",
        );
      }
      var EventCtor = (globalThis as unknown as { Event: new (t: string, i?: unknown) => object })
        .Event;
      var base = new EventCtor(String(type), dictionary);
      Object.setPrototypeOf(base, HIDConnectionEvent.prototype);
      connectionStates.set(base, { device: device as object });
      return base;
    }
    var proto = installInterface('HIDConnectionEvent', HIDConnectionEvent, event);
    setName(HIDConnectionEvent, 'HIDConnectionEvent', 2);
    defineGetter(proto, 'device', function (this: unknown): object {
      return requireState(connectionStates, this).device;
    });
  }

  function installInputReportEvent(): void {
    var event = eventCtor();
    function HIDInputReportEvent(this: object, type: unknown, init: unknown) {
      if (!(this instanceof HIDInputReportEvent)) {
        throw new TypeError(
          "Failed to construct 'HIDInputReportEvent': Please use the 'new' operator.",
        );
      }
      if (arguments.length < 2) {
        throw new TypeError(
          "Failed to construct 'HIDInputReportEvent': 2 arguments required, but only " +
            String(arguments.length) +
            ' present.',
        );
      }
      var dictionary = eventInitObject(init, 'HIDInputReportEvent');
      var device = dictionary['device'];
      if (device === undefined || device === null || typeof device !== 'object') {
        throw new TypeError(
          "Failed to construct 'HIDInputReportEvent': The provided value is not of type 'HIDDevice'.",
        );
      }
      var rawReportId = dictionary['reportId'];
      if (rawReportId === undefined) {
        throw new TypeError(
          "Failed to construct 'HIDInputReportEvent': required member reportId is undefined.",
        );
      }
      var reportId = Number(rawReportId);
      if (!Number.isFinite(reportId)) reportId = 0;
      reportId = Math.trunc(reportId) & 0xff;
      var data = dictionary['data'];
      var DataViewCtor = (globalThis as unknown as { DataView?: new () => object }).DataView;
      if (
        data === undefined ||
        data === null ||
        (typeof DataViewCtor === 'function' && !(data instanceof DataViewCtor))
      ) {
        throw new TypeError(
          "Failed to construct 'HIDInputReportEvent': The provided value is not of type 'DataView'.",
        );
      }
      var EventCtor = (globalThis as unknown as { Event: new (t: string, i?: unknown) => object })
        .Event;
      var base = new EventCtor(String(type), dictionary);
      Object.setPrototypeOf(base, HIDInputReportEvent.prototype);
      inputReportStates.set(base, { device: device as object, reportId, data: data as DataView });
      return base;
    }
    var proto = installInterface('HIDInputReportEvent', HIDInputReportEvent, event);
    setName(HIDInputReportEvent, 'HIDInputReportEvent', 2);
    defineGetter(proto, 'device', function (this: unknown): object {
      return requireState(inputReportStates, this).device;
    });
    defineGetter(proto, 'reportId', function (this: unknown): number {
      return requireState(inputReportStates, this).reportId;
    });
    defineGetter(proto, 'data', function (this: unknown): DataView {
      return requireState(inputReportStates, this).data;
    });
  }

  // ---- dictionaries -------------------------------------------------------

  function convertHIDDeviceFilter(value: unknown): Record<string, unknown> {
    if (value === null || value === undefined || typeof value !== 'object') {
      throw new TypeError("The provided value is not of type 'HIDDeviceFilter'.");
    }
    var source = value as Record<string, unknown>;
    var result: Record<string, unknown> = {};
    var names = ['vendorId', 'productId', 'usagePage', 'usage'];
    for (var index = 0; index < names.length; index += 1) {
      var raw = source[names[index]!];
      if (raw === undefined) continue;
      var number = Number(raw);
      if (!Number.isFinite(number)) number = 0;
      result[names[index]!] = Math.trunc(number) & 0xffff;
    }
    return result;
  }

  function convertRequestOptions(options: unknown): Record<string, unknown> {
    if (options === null || options === undefined || typeof options !== 'object') {
      throw new TypeError("The provided value is not of type 'HIDDeviceRequestOptions'.");
    }
    var source = options as Record<string, unknown>;
    var filters = source['filters'];
    if (filters === undefined) {
      throw new TypeError('Required member filters is undefined.');
    }
    if (!Array.isArray(filters)) {
      throw new TypeError("The provided value is not of type 'sequence<HIDDeviceFilter>'.");
    }
    var convertedFilters: Record<string, unknown>[] = [];
    for (var index = 0; index < filters.length; index += 1) {
      convertedFilters.push(convertHIDDeviceFilter(filters[index]));
    }
    var result: Record<string, unknown> = { filters: convertedFilters };
    var exclusion = source['exclusionFilters'];
    if (exclusion !== undefined) {
      if (!Array.isArray(exclusion)) {
        throw new TypeError("The provided value is not of type 'sequence<HIDDeviceFilter>'.");
      }
      var convertedExclusion: Record<string, unknown>[] = [];
      for (var other = 0; other < exclusion.length; other += 1) {
        convertedExclusion.push(convertHIDDeviceFilter(exclusion[other]));
      }
      result['exclusionFilters'] = convertedExclusion;
    }
    return result;
  }

  // ---- HID ----------------------------------------------------------------

  interface HidState {
    object: object;
  }

  var hidStates = new WeakMap<object, HidState>();
  var hidProto: object = {};

  function installHid(): void {
    var parent = eventTargetCtor();
    function HID(this: object) {
      void this;
      throw new TypeError('Illegal constructor');
    }
    hidProto = installInterface('HID', HID, parent);
    setName(HID, 'HID', 0);

    function requireHid(self: unknown): object {
      requireState(hidStates, self);
      return self as object;
    }
    defineHandler(hidProto, 'onconnect', requireHid);
    defineHandler(hidProto, 'ondisconnect', requireHid);

    defineMethod(
      hidProto,
      'getDevices',
      async function (this: unknown): Promise<object[]> {
        if (requireStateOrNull(hidStates, this) === null) {
          return Promise.reject(new TypeError('Illegal invocation'));
        }
        if (!realmAllowsHid()) {
          return Promise.reject(
            domException(
              "Failed to execute 'getDevices' on 'HID': Access to the feature \"hid\" is disallowed by permissions policy.",
              'SecurityError',
            ),
          );
        }
        return Promise.resolve([]);
      },
      0,
    );

    if (isWindowRealm) {
      defineMethod(
        hidProto,
        'requestDevice',
        async function (this: unknown, options?: unknown): Promise<never> {
          if (requireStateOrNull(hidStates, this) === null) {
            return Promise.reject(new TypeError('Illegal invocation'));
          }
          try {
            convertRequestOptions(options);
          } catch (error) {
            return Promise.reject(error);
          }
          if (!realmAllowsHid()) {
            return Promise.reject(
              domException(
                "Failed to execute 'requestDevice' on 'HID': Access to the feature \"hid\" is disallowed by permissions policy.",
                'SecurityError',
              ),
            );
          }
          return Promise.reject(
            domException(
              "Failed to execute 'requestDevice' on 'HID': No device was found.",
              'NotFoundError',
            ),
          );
        },
        1,
      );
    }

    var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
    if (navigatorObject !== undefined && navigatorObject !== null) {
      var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
      if (navigatorPrototype !== null && navigatorPrototype !== Object.prototype) {
        var hidObject = Object.create(hidProto) as object;
        hidStates.set(hidObject, { object: hidObject });
        var getHid = function (this: unknown): object {
          if (this !== navigatorObject) {
            throw new TypeError('Illegal invocation');
          }
          return hidObject;
        };
        defineGetter(navigatorPrototype, 'hid', getHid);
      }
    }
  }

  installDevice();
  installConnectionEvent();
  installInputReportEvent();
  installHid();
})();
