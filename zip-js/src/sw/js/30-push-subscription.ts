// PushSubscriptionOptions and PushSubscription, with their owner keys.
import type { PushHost, SubscriptionJson } from './30-push-helpers';
import {
  currentOrigin,
  defineGetter,
  defineMethod,
  fromBase64Url,
  installInterface,
  toBase64Url,
  toBytes,
} from './30-push-helpers';

export interface SubscriptionFields {
  owner: string;
  endpoint: string;
  userVisibleOnly: boolean;
  applicationServerKey: ArrayBuffer | null;
  p256dh: Uint8Array;
  auth: Uint8Array;
  options: object;
}

export type MakeSubscription = (
  json: SubscriptionJson,
  owner: string,
  applicationServerKey: ArrayBuffer | null,
) => object;

export function ownerForScope(scope: string): string {
  var origin = '';
  try {
    origin = new URL(scope).origin;
  } catch (error) {}
  if (scope === origin + '/') return 'window:' + origin;
  return 'scope:' + scope;
}

export function ownerOrigin(owner: string, fallbackScope: string): string {
  try {
    if (owner.indexOf('window:') === 0) return owner.slice('window:'.length);
    return new URL(fallbackScope).origin;
  } catch (error) {}
  return currentOrigin();
}

export function parseAppKey(value: unknown): { hasKey: boolean; bytes: Uint8Array } {
  if (value === undefined || value === null) {
    return { hasKey: false, bytes: new Uint8Array(0) };
  }
  if (typeof value === 'string') {
    return { hasKey: true, bytes: fromBase64Url(value) };
  }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return { hasKey: true, bytes: new Uint8Array(toBytes(value)) };
  }
  throw new TypeError('applicationServerKey is not a BufferSource or DOMString');
}

export function parseResult(
  text: string,
): { ok: true; json: SubscriptionJson } | { ok: false; error: { name: string; message: string } } {
  var parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: { name: 'NotSupportedError', message: 'Bad push reply' } };
  }
  if (parsed !== null && typeof parsed === 'object' && 'error' in (parsed as object)) {
    var error = (parsed as { error: { name: string; message: string } }).error;
    return { ok: false, error: error };
  }
  return { ok: true, json: parsed as SubscriptionJson };
}

export function installSubscription(host: PushHost): { makeSubscription: MakeSubscription } {
  var optionsProto = (function () {
    function PushSubscriptionOptions() {
      throw new TypeError('Illegal constructor');
    }
    return installInterface('PushSubscriptionOptions', PushSubscriptionOptions, null);
  })();
  var SUBSCRIPTION_FIELDS = new WeakMap<object, SubscriptionFields>();

  function optionFields(owner: object): {
    userVisibleOnly: boolean;
    applicationServerKey: ArrayBuffer | null;
  } {
    var fields = SUBSCRIPTION_FIELDS.get(owner);
    if (fields === undefined) throw new TypeError('Illegal invocation');
    return {
      userVisibleOnly: fields.userVisibleOnly,
      applicationServerKey: fields.applicationServerKey,
    };
  }
  defineGetter(optionsProto, 'userVisibleOnly', function (this: unknown) {
    return optionFields(this as object).userVisibleOnly;
  });
  defineGetter(optionsProto, 'applicationServerKey', function (this: unknown) {
    return optionFields(this as object).applicationServerKey;
  });

  function PushSubscription() {
    throw new TypeError('Illegal constructor');
  }
  var subscriptionProto = installInterface('PushSubscription', PushSubscription, null);
  defineGetter(subscriptionProto, 'endpoint', function (this: object) {
    var fields = SUBSCRIPTION_FIELDS.get(this);
    if (fields === undefined) throw new TypeError('Illegal invocation');
    return fields.endpoint;
  });
  defineGetter(subscriptionProto, 'expirationTime', function (this: object) {
    if (!SUBSCRIPTION_FIELDS.has(this)) throw new TypeError('Illegal invocation');
    return null;
  });
  defineGetter(subscriptionProto, 'options', function (this: object) {
    var fields = SUBSCRIPTION_FIELDS.get(this);
    if (fields === undefined) throw new TypeError('Illegal invocation');
    return fields.options;
  });
  defineMethod(
    subscriptionProto,
    'getKey',
    function getKey(this: object, name: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'getKey' on 'PushSubscription': 1 argument required.",
        );
      }
      var fields = SUBSCRIPTION_FIELDS.get(this);
      if (fields === undefined) throw new TypeError('Illegal invocation');
      var keyName = String(name);
      var bytes: Uint8Array | null =
        keyName === 'p256dh' ? fields.p256dh : keyName === 'auth' ? fields.auth : null;
      if (bytes === null) return null;
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
    1,
  );
  defineMethod(
    subscriptionProto,
    'toJSON',
    function toJSON(this: object) {
      var fields = SUBSCRIPTION_FIELDS.get(this);
      if (fields === undefined) throw new TypeError('Illegal invocation');
      return {
        endpoint: fields.endpoint,
        expirationTime: null,
        keys: {
          p256dh: toBase64Url(fields.p256dh),
          auth: toBase64Url(fields.auth),
        },
      };
    },
    0,
  );
  defineMethod(
    subscriptionProto,
    'unsubscribe',
    function unsubscribe(this: object) {
      var fields = SUBSCRIPTION_FIELDS.get(this);
      if (fields === undefined) return Promise.reject(new TypeError('Illegal invocation'));
      var result =
        typeof host.__zipPushUnsubscribe === 'function'
          ? host.__zipPushUnsubscribe(fields.owner)
          : false;
      return Promise.resolve(result === true);
    },
    0,
  );

  function makeSubscription(
    json: SubscriptionJson,
    owner: string,
    applicationServerKey: ArrayBuffer | null,
  ): object {
    var p256dh = new Uint8Array(json.p256dh);
    var auth = new Uint8Array(json.auth);
    var optionValues = {
      userVisibleOnly: json.userVisibleOnly === true,
      applicationServerKey: applicationServerKey,
    };
    var options = Object.create(optionsProto) as object;
    var subscription = Object.create(subscriptionProto) as object;
    var fields: SubscriptionFields = {
      owner: owner,
      endpoint: json.endpoint,
      userVisibleOnly: json.userVisibleOnly === true,
      applicationServerKey: applicationServerKey,
      p256dh: p256dh,
      auth: auth,
      options: options,
    };
    SUBSCRIPTION_FIELDS.set(options, fields as unknown as SubscriptionFields);
    SUBSCRIPTION_FIELDS.set(subscription, fields);
    return subscription;
  }

  return { makeSubscription: makeSubscription };
}
