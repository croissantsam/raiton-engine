// PushManager, its per-registration and window objects, and installation on
// ServiceWorkerRegistration and window.
import type { PushHost, RegistrationRecordLike, SwInternalLike } from './30-push-helpers';
import {
  bytesToBinary,
  currentOrigin,
  defineGetter,
  defineMethod,
  domError,
  installInterface,
  isSecure,
  isTopLevel,
} from './30-push-helpers';
import type { MakeSubscription } from './30-push-subscription';
import { ownerForScope, ownerOrigin, parseAppKey, parseResult } from './30-push-subscription';

interface ManagerState {
  owner: string;
  origin: string;
  scope: string;
  workerRealm: () => number;
}

export function installPushManager(
  host: PushHost,
  internal: SwInternalLike | undefined,
  makeSubscription: MakeSubscription,
): void {
  var MANAGER_STATE = new WeakMap<object, ManagerState>();
  var WINDOW_MANAGER: object | null = null;
  var REGISTRATION_MANAGERS = new WeakMap<object, object>();

  function managerState(target: object): ManagerState {
    var state = MANAGER_STATE.get(target);
    if (state === undefined) throw new TypeError('Illegal invocation manager');
    return state;
  }

  function PushManager() {
    throw new TypeError('Illegal constructor');
  }
  var managerProto = installInterface('PushManager', PushManager, null);
  var encodings = Object.freeze(['aes128gcm']);
  Object.defineProperty(PushManager, 'supportedContentEncodings', {
    get: function () {
      return encodings;
    },
    enumerable: true,
    configurable: true,
  });

  function makeManager(state: ManagerState): object {
    var manager = Object.create(managerProto) as object;
    MANAGER_STATE.set(manager, state);
    return manager;
  }

  defineMethod(
    managerProto,
    'subscribe',
    function subscribe(this: object, options?: unknown) {
      var self = this;
      return Promise.resolve().then(function () {
        var state = managerState(self);
        if (options !== undefined && options !== null && typeof options !== 'object') {
          throw new TypeError('The options argument is not a PushSubscriptionOptionsInit');
        }
        var init = (options ?? {}) as {
          userVisibleOnly?: unknown;
          applicationServerKey?: unknown;
        };
        var userVisibleOnly = init.userVisibleOnly === true;
        var key = parseAppKey(init.applicationServerKey);
        var text = host.__zipPushSubscribe!(
          state.owner,
          state.origin,
          isTopLevel(host),
          userVisibleOnly,
          key.hasKey,
          bytesToBinary(key.bytes),
          state.workerRealm(),
        );
        var result = parseResult(text);
        if (!result.ok) throw domError(result.error.name, result.error.message);
        var appKeyBuffer: ArrayBuffer | null = null;
        if (result.json.appServerKey !== null) {
          appKeyBuffer = new Uint8Array(result.json.appServerKey).buffer;
        }
        return makeSubscription(result.json, state.owner, appKeyBuffer);
      });
    },
    0,
  );

  defineMethod(
    managerProto,
    'getSubscription',
    function getSubscription(this: object) {
      var self = this;
      return Promise.resolve().then(function () {
        var state = managerState(self);
        var text = host.__zipPushGetSubscription!(state.owner, state.workerRealm());
        var result = parseResult(text);
        if (!result.ok) throw domError(result.error.name, result.error.message);
        if ((result.json as unknown) === null) return null;
        var appKeyBuffer: ArrayBuffer | null = null;
        if (result.json.appServerKey !== null) {
          appKeyBuffer = new Uint8Array(result.json.appServerKey).buffer;
        }
        return makeSubscription(result.json, state.owner, appKeyBuffer);
      });
    },
    0,
  );

  defineMethod(
    managerProto,
    'permissionState',
    function permissionState(this: object, options?: unknown) {
      var self = this;
      return Promise.resolve().then(function () {
        managerState(self);
        var init = (options ?? {}) as { userVisibleOnly?: unknown };
        void init;
        var query = (
          globalThis as {
            navigator?: { permissions?: { query?: (d: unknown) => Promise<{ state: string }> } };
          }
        ).navigator?.permissions?.query;
        if (typeof query !== 'function') return 'prompt';
        return query
          .call(
            (globalThis as unknown as { navigator: { permissions: object } }).navigator.permissions,
            { name: 'push' },
          )
          .then(function (status) {
            return status.state;
          });
      });
    },
    0,
  );

  function registrationManager(registration: object): object {
    var existing = REGISTRATION_MANAGERS.get(registration);
    if (existing !== undefined) return existing;
    var record =
      internal !== undefined && typeof internal.registrationRecord === 'function'
        ? internal.registrationRecord(registration)
        : null;
    if (record === null) {
      record =
        (registration as unknown as { __zipRegistrationRecord?: RegistrationRecordLike })
          .__zipRegistrationRecord ?? null;
    }
    if (record === null) throw new TypeError('Illegal invocation record');
    var owner = ownerForScope(record.scope);
    var manager = makeManager({
      owner: owner,
      origin: ownerOrigin(owner, record.scope),
      scope: record.scope,
      workerRealm: function () {
        var active = record!.active;
        return active !== null && active !== undefined && typeof active.realmId === 'number'
          ? active.realmId
          : 0;
      },
    });
    REGISTRATION_MANAGERS.set(registration, manager);
    return manager;
  }

  var globalObject = globalThis as unknown as Record<string, unknown>;
  var RegistrationCtor = globalObject['ServiceWorkerRegistration'] as
    | { prototype: object }
    | undefined;
  if (RegistrationCtor !== undefined && RegistrationCtor !== null) {
    defineGetter(RegistrationCtor.prototype, 'pushManager', function (this: object) {
      return registrationManager(this);
    });
  }

  var hasDocument =
    (globalThis as { document?: unknown }).document !== undefined &&
    (globalThis as { document?: unknown }).document !== null;
  if (hasDocument && isSecure()) {
    WINDOW_MANAGER = makeManager({
      owner: 'window:' + currentOrigin(),
      origin: currentOrigin(),
      scope: currentOrigin() + '/',
      workerRealm: function () {
        return 0;
      },
    });
    var pushManagerGetter = Object.defineProperty(
      function (this: unknown) {
        if (this === undefined || this === globalThis || this === globalObject['window']) {
          return WINDOW_MANAGER;
        }
        if (this === null || typeof this !== 'object') {
          throw new TypeError('Illegal invocation');
        }
        var candidate = this as { document?: unknown; addEventListener?: unknown };
        if (
          candidate.document !== undefined &&
          candidate.document !== null &&
          typeof candidate.addEventListener === 'function'
        ) {
          return WINDOW_MANAGER;
        }
        throw new TypeError('Illegal invocation');
      },
      'name',
      { value: 'get pushManager', configurable: true },
    );
    Object.defineProperty(globalThis, 'pushManager', {
      get: pushManagerGetter,
      enumerable: true,
      configurable: true,
    });
  }
}
