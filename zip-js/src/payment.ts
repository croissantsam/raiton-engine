// The `PaymentRequest` and `MerchantValidationEvent` interfaces. The payment
// method identifier check lives in Rust (`zip-js/src/payment.rs`) and uses the
// URL parser of `zip-net`; this module owns the WebIDL argument conversion,
// the interface objects and the `onmerchantvalidation` handler attribute. The
// rest of the Payment Request and Merchant Validation APIs (`show`, `abort`,
// `canMakePayment`, responses, a merchant session flow) is not implemented yet
// (see `docs/conformance/gaps.md`).
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface PaymentHost {
    __zipPaymentMethodValid?: (method: string) => boolean;
  }

  var host = zipHost as unknown as PaymentHost;

  // `[SecureContext, Exposed=Window]`: both interfaces are absent outside a
  // secure context, and they are never installed in a worker realm. The lazy
  // registration already skips an insecure realm; this check keeps the
  // bundle from defining anything if it runs anyway.
  var record = globalThis as unknown as { isSecureContext?: unknown };
  if (record.isSecureContext !== true) return;

  function methodValid(value: string): boolean {
    if (typeof host.__zipPaymentMethodValid !== 'function') return false;
    return host.__zipPaymentMethodValid(value) === true;
  }

  function isObject(value: unknown): value is Record<string, unknown> {
    return value !== null && (typeof value === 'object' || typeof value === 'function');
  }

  function dictionary(value: unknown, name: string): Record<string, unknown> {
    if (!isObject(value)) {
      throw new TypeError(`Failed to construct 'PaymentRequest': ${name} is not an object.`);
    }
    return value;
  }

  function requiredMember(record: Record<string, unknown>, key: string, name: string): unknown {
    var value = record[key];
    if (value === undefined) {
      throw new TypeError(`Failed to construct 'PaymentRequest': ${name}.${key} is required.`);
    }
    return value;
  }

  function domString(value: unknown): string {
    if (typeof value === 'symbol') {
      throw new TypeError(
        "Failed to construct 'PaymentRequest': cannot convert a symbol to a string.",
      );
    }
    return String(value);
  }

  function convertMethodData(methodData: unknown): string[] {
    if (methodData === null || methodData === undefined) {
      throw new TypeError("Failed to construct 'PaymentRequest': methodData is not an iterable.");
    }
    var iterable = methodData as { [Symbol.iterator]?: unknown };
    if (typeof iterable[Symbol.iterator] !== 'function') {
      throw new TypeError("Failed to construct 'PaymentRequest': methodData is not an iterable.");
    }
    var methods: string[] = [];
    var index = 0;
    for (var item of methodData as Iterable<unknown>) {
      var record = dictionary(item, `methodData[${index}]`);
      var supported = requiredMember(record, 'supportedMethods', `methodData[${index}]`);
      methods.push(domString(supported));
      var data = record['data'];
      if (data !== undefined && (data === null || typeof data !== 'object')) {
        throw new TypeError(
          `Failed to construct 'PaymentRequest': methodData[${index}].data is not an object.`,
        );
      }
      index += 1;
    }
    return methods;
  }

  function convertDetails(details: unknown): void {
    var record = dictionary(details, 'details');
    var total = dictionary(requiredMember(record, 'total', 'details'), 'details.total');
    domString(requiredMember(total, 'label', 'details.total'));
    var amount = dictionary(
      requiredMember(total, 'amount', 'details.total'),
      'details.total.amount',
    );
    domString(requiredMember(amount, 'currency', 'details.total.amount'));
    domString(requiredMember(amount, 'value', 'details.total.amount'));
  }

  function PaymentRequest(this: object, methodData: unknown, details: unknown, options?: unknown) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'PaymentRequest': Please use the 'new' operator.");
    }
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to construct 'PaymentRequest': 2 arguments required, but only " +
          arguments.length +
          ' present.',
      );
    }
    var methods = convertMethodData(methodData);
    convertDetails(details);
    if (options !== undefined) {
      dictionary(options, 'options');
    }
    for (var index = 0; index < methods.length; index += 1) {
      var method = methods[index]!;
      if (!methodValid(method)) {
        throw new RangeError(
          `Failed to construct 'PaymentRequest': The payment method identifier '${method}' is invalid.`,
        );
      }
    }
  }

  Object.defineProperty(PaymentRequest.prototype, Symbol.toStringTag, {
    value: 'PaymentRequest',
    configurable: true,
  });
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(PaymentRequest.prototype, globalThis.EventTarget.prototype);
    Object.setPrototypeOf(PaymentRequest, globalThis.EventTarget);
  }

  // `onmerchantvalidation` is an event handler attribute: the setter keeps one
  // listener for `"merchantvalidation"` and the getter returns it, as
  // `audio_session.ts` does for `onstatechange`.
  interface ListenerTarget {
    addEventListener: (type: string, listener: (event: unknown) => void) => void;
    removeEventListener: (type: string, listener: (event: unknown) => void) => void;
  }

  var merchantHandlers = new WeakMap<object, ((event: unknown) => void) | null>();

  function getOnmerchantvalidation(this: unknown): unknown {
    if (!isObject(this)) return null;
    var handler = merchantHandlers.get(this);
    return handler === undefined ? null : handler;
  }

  function setOnmerchantvalidation(this: unknown, value: unknown): void {
    if (!isObject(this)) return;
    var target = this as unknown as ListenerTarget;
    var previous = merchantHandlers.get(this);
    if (typeof previous === 'function' && typeof target.removeEventListener === 'function') {
      target.removeEventListener('merchantvalidation', previous);
    }
    var next = typeof value === 'function' ? (value as (event: unknown) => void) : null;
    merchantHandlers.set(this, next);
    if (next !== null && typeof target.addEventListener === 'function') {
      target.addEventListener('merchantvalidation', next);
    }
  }

  function nameFunction(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  nameFunction(getOnmerchantvalidation, 'get onmerchantvalidation', 0);
  nameFunction(setOnmerchantvalidation, 'set onmerchantvalidation', 1);
  Object.defineProperty(PaymentRequest.prototype, 'onmerchantvalidation', {
    get: getOnmerchantvalidation,
    set: setOnmerchantvalidation,
    enumerable: true,
    configurable: true,
  });

  // `MerchantValidationEvent : Event`. A script-built event is never trusted,
  // so `isTrusted` reads false and `complete()` throws `InvalidStateError`.
  interface EventClass {
    prototype: object;
    call: (target: object, type: string, init?: Record<string, unknown>) => void;
  }

  var EventClass = (globalThis as unknown as { Event?: EventClass }).Event;

  var validationUrls = new WeakMap<object, string>();
  var methodNames = new WeakMap<object, string>();
  var validationEvents = new WeakSet<object>();

  function documentBase(): string | undefined {
    var doc = (globalThis as unknown as { document?: { baseURI?: unknown } }).document;
    if (
      doc !== undefined &&
      doc !== null &&
      typeof doc.baseURI === 'string' &&
      doc.baseURI !== ''
    ) {
      return doc.baseURI;
    }
    var location = (globalThis as unknown as { location?: { href?: unknown } }).location;
    if (
      location !== undefined &&
      location !== null &&
      typeof location.href === 'string' &&
      location.href !== ''
    ) {
      return location.href;
    }
    return undefined;
  }

  function resolveValidationUrl(value: string): string {
    var URLConstructor = (globalThis as unknown as { URL?: typeof URL }).URL;
    if (typeof URLConstructor !== 'function') {
      throw new TypeError(
        "Failed to construct 'MerchantValidationEvent': the URL parser is not available.",
      );
    }
    var base = documentBase();
    var parsed = base === undefined ? new URLConstructor(value) : new URLConstructor(value, base);
    return parsed.href;
  }

  function eventString(value: unknown, member: string): string {
    if (typeof value === 'symbol') {
      throw new TypeError(
        `Failed to construct 'MerchantValidationEvent': ${member} cannot convert a symbol to a string.`,
      );
    }
    return String(value);
  }

  function MerchantValidationEvent(this: object, type: unknown, eventInitDict?: unknown) {
    if (!(this instanceof MerchantValidationEvent)) {
      throw new TypeError(
        "Failed to construct 'MerchantValidationEvent': Please use the 'new' operator.",
      );
    }
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to construct 'MerchantValidationEvent': 1 argument required, but only 0 present.",
      );
    }
    if (EventClass === undefined || EventClass === null) {
      throw new TypeError("Failed to construct 'MerchantValidationEvent': Event is missing.");
    }
    var eventType = eventString(type, 'type');
    var init = eventInitDict === undefined || eventInitDict === null ? {} : eventInitDict;
    if (!isObject(init)) {
      throw new TypeError(
        "Failed to construct 'MerchantValidationEvent': eventInitDict is not an object.",
      );
    }
    var rawUrl = init['validationURL'];
    var urlValue = rawUrl === undefined ? '' : eventString(rawUrl, 'validationURL');
    var resolvedUrl = resolveValidationUrl(urlValue);
    var rawMethod = init['methodName'];
    var methodValue = rawMethod === undefined ? '' : eventString(rawMethod, 'methodName');
    // The empty string is the default value of `methodName` and is valid; any
    // other value follows the payment method identifier rule.
    if (methodValue !== '' && !methodValid(methodValue)) {
      throw new RangeError(
        `Failed to construct 'MerchantValidationEvent': The payment method identifier '${methodValue}' is invalid.`,
      );
    }
    EventClass.call(this, eventType, init);
    validationUrls.set(this, resolvedUrl);
    methodNames.set(this, methodValue);
    validationEvents.add(this);
  }

  if (EventClass !== undefined && EventClass !== null) {
    MerchantValidationEvent.prototype = Object.create(EventClass.prototype);
    Object.defineProperty(MerchantValidationEvent.prototype, 'constructor', {
      value: MerchantValidationEvent,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(MerchantValidationEvent.prototype, Symbol.toStringTag, {
      value: 'MerchantValidationEvent',
      configurable: true,
    });
    Object.defineProperty(MerchantValidationEvent, 'length', {
      value: 1,
      configurable: true,
    });

    function eventBrand(receiver: unknown): object {
      if (!isObject(receiver) || !validationEvents.has(receiver)) {
        throw new TypeError('Illegal invocation');
      }
      return receiver;
    }

    var getValidationUrl = function (this: unknown): string {
      return validationUrls.get(eventBrand(this)) ?? '';
    };
    nameFunction(getValidationUrl, 'get validationURL', 0);
    Object.defineProperty(MerchantValidationEvent.prototype, 'validationURL', {
      get: getValidationUrl,
      enumerable: true,
      configurable: true,
    });

    var getMethodName = function (this: unknown): string {
      return methodNames.get(eventBrand(this)) ?? '';
    };
    nameFunction(getMethodName, 'get methodName', 0);
    Object.defineProperty(MerchantValidationEvent.prototype, 'methodName', {
      get: getMethodName,
      enumerable: true,
      configurable: true,
    });

    var complete = function (this: unknown, _merchantSession: unknown): undefined {
      eventBrand(this);
      if ((this as { isTrusted?: unknown }).isTrusted !== true) {
        throw new globalThis.DOMException(
          "Failed to execute 'complete' on 'MerchantValidationEvent': the event is not trusted.",
          'InvalidStateError',
        );
      }
      // No payment sheet or merchant session flow exists, so a trusted event
      // is never built; the trusted branch stays a no-op until one does.
      return undefined;
    };
    nameFunction(complete, 'complete', 1);
    Object.defineProperty(MerchantValidationEvent.prototype, 'complete', {
      value: complete,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  Object.defineProperty(globalThis, 'PaymentRequest', {
    value: PaymentRequest,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  if (EventClass !== undefined && EventClass !== null) {
    Object.defineProperty(globalThis, 'MerchantValidationEvent', {
      value: MerchantValidationEvent,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
})();
