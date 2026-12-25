import { FormData } from './formdata';

function FormDataEvent(type: unknown, init: unknown) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'FormDataEvent': use 'new'");
  }
  if (arguments.length < 2 || init === null || typeof init !== 'object') {
    throw new TypeError("Failed to construct 'FormDataEvent': a dictionary is required");
  }
  var dict = init as { formData?: unknown };
  if (
    dict.formData === null ||
    dict.formData === undefined ||
    !(dict.formData instanceof FormData)
  ) {
    throw new TypeError("Failed to construct 'FormDataEvent': formData is not a FormData");
  }
  if (Object.getPrototypeOf(FormDataEvent.prototype) !== Event.prototype) {
    Object.setPrototypeOf(FormDataEvent.prototype, Event.prototype);
  }
  var event = Reflect.construct(Event, [type, init], new.target);
  Object.defineProperty(event, 'formData', {
    value: dict.formData,
    enumerable: true,
    configurable: true,
  });
  return event;
}

function SubmitEvent(type: unknown, init: unknown) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'SubmitEvent': use 'new'");
  }
  if (arguments.length < 1) {
    throw new TypeError("Failed to construct 'SubmitEvent': 1 argument required");
  }
  if (Object.getPrototypeOf(SubmitEvent.prototype) !== Event.prototype) {
    Object.setPrototypeOf(SubmitEvent.prototype, Event.prototype);
  }
  var submitter: unknown = null;
  var dict = init as { submitter?: unknown } | null | undefined;
  if (
    dict !== null &&
    dict !== undefined &&
    typeof dict === 'object' &&
    dict.submitter !== null &&
    dict.submitter !== undefined
  ) {
    var candidate = dict.submitter as { nodeType?: unknown };
    if (typeof candidate !== 'object' || candidate.nodeType !== 1) {
      throw new TypeError("Failed to construct 'SubmitEvent': submitter is not an element");
    }
    submitter = dict.submitter;
  }
  var event = Reflect.construct(Event, [type, init], new.target);
  Object.defineProperty(event, 'submitter', {
    value: submitter,
    enumerable: true,
    configurable: true,
  });
  return event;
}

export function installEvents(): void {
  Object.defineProperty(FormDataEvent.prototype, Symbol.toStringTag, {
    value: 'FormDataEvent',
    configurable: true,
  });
  (globalThis as unknown as { FormDataEvent: unknown }).FormDataEvent = FormDataEvent;
  Object.defineProperty(SubmitEvent.prototype, Symbol.toStringTag, {
    value: 'SubmitEvent',
    configurable: true,
  });
  (globalThis as unknown as { SubmitEvent: unknown }).SubmitEvent = SubmitEvent;
}
