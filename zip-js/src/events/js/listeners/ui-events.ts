import {
  getter,
  field,
  dictionary,
  member,
  numberMember,
  booleanMember,
  windowMember,
  modifiers,
  editableState,
} from './event-helpers';
import { Event } from './event';
import { states, stateOf, noType } from './state';
import { windowState } from '../../../shared/window-state';
import { capabilitiesWrapper, isInputDeviceCapabilities } from './input-device-capabilities';
import type { EventState, EventInitDict, EventMethodHost, TouchListLike } from './types';

// Converts `UIEventInit.sourceCapabilities`: a nullable interface value that
// accepts an InputDeviceCapabilities of any realm.
function sourceCapabilitiesMember(init: EventInitDict): unknown {
  var value = init['sourceCapabilities'];
  if (value === undefined || value === null) return null;
  if (!isInputDeviceCapabilities(value)) {
    throw new TypeError(
      "Failed to construct: member sourceCapabilities is not of type 'InputDeviceCapabilities'.",
    );
  }
  return value;
}

export function CustomEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (arguments.length < 1) throw noType('CustomEvent');
  Event.call(this, type, eventInitDict);
  var detail =
    eventInitDict === undefined || eventInitDict === null ? undefined : eventInitDict.detail;
  states.get(this)!.detail = detail === undefined ? null : detail;
}

// The UI event interface family. Each constructor validates its dictionary
// and copies the members into the state of the base event, so a dispatch and
// every getter keep working the same way for a subclass.

export function UIEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof UIEvent)) {
    throw new TypeError("Failed to construct 'UIEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('UIEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.view = windowMember(init);
  state.detail = numberMember(init, 'detail');
  state.sourceCapabilities = sourceCapabilitiesMember(init);
}

UIEvent.prototype = Object.create(Event.prototype);
getter(UIEvent.prototype, 'view', field('view'));
getter(UIEvent.prototype, 'detail', field('detail'));
getter(UIEvent.prototype, 'sourceCapabilities', function (this: object) {
  var state = stateOf(this);
  if (state.sourceCapabilitiesToken !== undefined) {
    return capabilitiesWrapper(state.sourceCapabilitiesToken);
  }
  return state.sourceCapabilities === undefined ? null : state.sourceCapabilities;
});
UIEvent.prototype.getModifierState = function (key: unknown) {
  var state = stateOf(this);
  var name = String(key) + 'Key';
  return state[name] === true;
};

export function FocusEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof FocusEvent)) {
    throw new TypeError("Failed to construct 'FocusEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('FocusEvent');
  var init = dictionary(eventInitDict);
  UIEvent.call(this, type, init);
  states.get(this)!.relatedTarget = member(init, 'relatedTarget', null);
}

FocusEvent.prototype = Object.create(UIEvent.prototype);
getter(FocusEvent.prototype, 'relatedTarget', field('relatedTarget'));

export function MouseEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof MouseEvent)) {
    throw new TypeError("Failed to construct 'MouseEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('MouseEvent');
  var init = dictionary(eventInitDict);
  UIEvent.call(this, type, init);
  var state = states.get(this)!;
  modifiers(init, state);
  state.screenX = numberMember(init, 'screenX');
  state.screenY = numberMember(init, 'screenY');
  state.clientX = numberMember(init, 'clientX');
  state.clientY = numberMember(init, 'clientY');
  state.offsetX = 0;
  state.offsetY = 0;
  var pseudoTarget = init['pseudoTarget'];
  state.pseudoTarget = pseudoTarget === undefined ? undefined : pseudoTarget;
  state.button = numberMember(init, 'button');
  state.buttons = numberMember(init, 'buttons');
  state.relatedTarget = member(init, 'relatedTarget', null);
}

MouseEvent.prototype = Object.create(UIEvent.prototype);
[
  'ctrlKey',
  'shiftKey',
  'altKey',
  'metaKey',
  'screenX',
  'screenY',
  'clientX',
  'clientY',
  'button',
  'buttons',
  'relatedTarget',
].forEach(function (name) {
  getter(MouseEvent.prototype, name, field(name));
});

function lengthPx(value: unknown): number {
  var text = String(value === null || value === undefined ? '' : value).trim();
  if (text === '' || text.toLowerCase() === 'auto' || text.toLowerCase() === 'none') return 0;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))px$/i.exec(text);
  if (match !== null) return Number(match[1]);
  var number = parseFloat(text);
  return isFinite(number) ? number : 0;
}

function styleLength(element: Element, name: string): number {
  if (typeof globalThis.getComputedStyle !== 'function') return 0;
  try {
    var view = element.ownerDocument && element.ownerDocument.defaultView;
    var getterFn = (view && view.getComputedStyle) || globalThis.getComputedStyle;
    var style = getterFn.call(view || globalThis, element);
    return style === null || style === undefined ? 0 : lengthPx(style.getPropertyValue(name));
  } catch (error) {
    return 0;
  }
}

function paddingEdge(target: Element, vertical: boolean): number {
  var reverse = vertical ? 'top' : 'left';
  var styleName = function (part: string): string {
    return vertical ? part + '-top' : part + '-left';
  };
  var total = 0;
  var node: Element | null = target;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 128) {
    total += styleLength(node, styleName('margin'));
    total += styleLength(node, vertical ? 'border-top-width' : 'border-left-width');
    if (node !== target) total += styleLength(node, styleName('padding'));
    var parent = node.parentNode as Element | null;
    node = parent !== null && parent !== undefined && parent.nodeType === 1 ? parent : null;
    depth += 1;
  }
  void reverse;
  return total;
}

function positionOffset(this: object, vertical: boolean): number {
  var state = states.get(this)!;
  var target = state.target;
  var explicit = vertical ? state.offsetY : state.offsetX;
  if (typeof explicit === 'number' && explicit !== 0) return explicit;
  if (
    target === null ||
    target === undefined ||
    typeof target !== 'object' ||
    (target as Element).nodeType !== 1
  ) {
    return typeof explicit === 'number' ? explicit : 0;
  }
  var client = vertical ? state.clientY : state.clientX;
  if (typeof client !== 'number' || !isFinite(client)) return 0;
  return client - paddingEdge(target as Element, vertical);
}

getter(MouseEvent.prototype, 'offsetX', function (this: object) {
  return positionOffset.call(this, false);
});
getter(MouseEvent.prototype, 'offsetY', function (this: object) {
  return positionOffset.call(this, true);
});
getter(MouseEvent.prototype, 'pseudoTarget', function (this: object) {
  var state = states.get(this)!;
  if (state.pseudoTarget !== undefined && state.pseudoTarget !== null) {
    return state.pseudoTarget;
  }
  if (state.pseudoTarget === null) return null;
  var target = state.target;
  if (
    target === null ||
    target === undefined ||
    typeof target !== 'object' ||
    (target as Element).nodeType !== 1
  ) {
    return null;
  }
  var view: unknown = globalThis;
  try {
    var owner = (target as Element).ownerDocument;
    if (owner !== null && owner !== undefined && owner.defaultView) view = owner.defaultView;
  } catch (error) {}
  var hook = windowState(view)['pseudoAtPoint'];
  if (typeof hook === 'function') {
    try {
      var result = (hook as (element: unknown) => unknown)(target);
      if (result !== undefined) return result;
    } catch (error) {}
  }
  return null;
});
MouseEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;

export function PointerEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof PointerEvent)) {
    throw new TypeError("Failed to construct 'PointerEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('PointerEvent');
  var init = dictionary(eventInitDict);
  MouseEvent.call(this, type, init);
  var state = states.get(this)!;
  var width = init['width'];
  var height = init['height'];
  state['pointerId'] = numberMember(init, 'pointerId');
  state['width'] = width === undefined ? 1 : Number(width);
  state['height'] = height === undefined ? 1 : Number(height);
  state['pressure'] = numberMember(init, 'pressure');
  state['tangentialPressure'] = numberMember(init, 'tangentialPressure');
  state['tiltX'] = numberMember(init, 'tiltX');
  state['tiltY'] = numberMember(init, 'tiltY');
  state['twist'] = numberMember(init, 'twist');
  state['pointerType'] = String(member(init, 'pointerType', ''));
  state['isPrimary'] = booleanMember(init, 'isPrimary');
}

PointerEvent.prototype = Object.create(MouseEvent.prototype);
[
  'pointerId',
  'width',
  'height',
  'pressure',
  'tangentialPressure',
  'tiltX',
  'tiltY',
  'twist',
  'pointerType',
  'isPrimary',
].forEach(function (name) {
  getter(PointerEvent.prototype, name, field(name));
});
PointerEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;
Object.defineProperty(PointerEvent.prototype, Symbol.toStringTag, {
  value: 'PointerEvent',
  configurable: true,
});

export function DragEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof DragEvent)) {
    throw new TypeError("Failed to construct 'DragEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('DragEvent');
  var init = dictionary(eventInitDict);
  MouseEvent.call(this, type, init);
  var dataTransfer = init['dataTransfer'];
  if (dataTransfer === undefined || dataTransfer === null) {
    states.get(this)!.dataTransfer = null;
    return;
  }
  var isTransfer =
    typeof dataTransfer === 'object' &&
    (Object.prototype.toString.call(dataTransfer) === '[object DataTransfer]' ||
      (typeof globalThis.DataTransfer === 'function' &&
        dataTransfer instanceof globalThis.DataTransfer));
  if (!isTransfer) {
    throw new TypeError(
      "Failed to construct 'DragEvent': member dataTransfer is not of type 'DataTransfer'.",
    );
  }
  states.get(this)!.dataTransfer = dataTransfer;
}

DragEvent.prototype = Object.create(MouseEvent.prototype);
getter(DragEvent.prototype, 'dataTransfer', field('dataTransfer'));
Object.defineProperty(DragEvent.prototype, 'constructor', {
  value: DragEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(DragEvent.prototype, Symbol.toStringTag, {
  value: 'DragEvent',
  configurable: true,
});
Object.defineProperty(DragEvent, 'length', { value: 1, configurable: true });
Object.defineProperty(DragEvent, 'prototype', {
  value: DragEvent.prototype,
  writable: false,
  enumerable: false,
  configurable: false,
});

MouseEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;

export function WheelEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof WheelEvent)) {
    throw new TypeError("Failed to construct 'WheelEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('WheelEvent');
  var init = dictionary(eventInitDict);
  MouseEvent.call(this, type, init);
  var state = states.get(this)!;
  state.deltaX = numberMember(init, 'deltaX');
  state.deltaY = numberMember(init, 'deltaY');
  state.deltaZ = numberMember(init, 'deltaZ');
  state.deltaMode = numberMember(init, 'deltaMode');
}

WheelEvent.prototype = Object.create(MouseEvent.prototype);
['deltaX', 'deltaY', 'deltaZ', 'deltaMode'].forEach(function (name) {
  getter(WheelEvent.prototype, name, field(name));
});

export function KeyboardEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof KeyboardEvent)) {
    throw new TypeError("Failed to construct 'KeyboardEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('KeyboardEvent');
  var init = dictionary(eventInitDict);
  UIEvent.call(this, type, init);
  var state = states.get(this)!;
  modifiers(init, state);
  state.key = String(member(init, 'key', ''));
  state.code = String(member(init, 'code', ''));
  state.location = numberMember(init, 'location');
  state.repeat = booleanMember(init, 'repeat');
  state.isComposing = booleanMember(init, 'isComposing');
  state.charCode = numberMember(init, 'charCode');
  state.keyCode = numberMember(init, 'keyCode');
  state.which = numberMember(init, 'which');
}

KeyboardEvent.prototype = Object.create(UIEvent.prototype);
[
  'ctrlKey',
  'shiftKey',
  'altKey',
  'metaKey',
  'key',
  'code',
  'location',
  'repeat',
  'isComposing',
  'charCode',
  'keyCode',
  'which',
].forEach(function (name) {
  getter(KeyboardEvent.prototype, name, field(name));
});
KeyboardEvent.prototype.getModifierState = UIEvent.prototype.getModifierState;

export function CompositionEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof CompositionEvent)) {
    throw new TypeError("Failed to construct 'CompositionEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('CompositionEvent');
  var init = dictionary(eventInitDict);
  UIEvent.call(this, type, init);
  states.get(this)!.data = String(member(init, 'data', ''));
}

CompositionEvent.prototype = Object.create(UIEvent.prototype);
getter(CompositionEvent.prototype, 'data', field('data'));

// `Touch` and `TouchList`: one touch point, and the list a touch event
// carries. The engine receives no touch input, so a list comes from the init
// dictionary alone.

export function TouchList(this: TouchListLike, items: unknown[]) {
  for (var index = 0; index < items.length; index += 1) this[index] = items[index];
  this.length = items.length;
}

TouchList.prototype.item = function (this: TouchListLike, index: unknown) {
  if (arguments.length < 1) {
    throw new TypeError(
      "Failed to execute 'item' on 'TouchList': 1 argument required, but only 0 present.",
    );
  }
  var item = this[Number(index)];
  return item === undefined ? null : item;
};

export function Touch(this: object, init: unknown) {
  if (!(this instanceof Touch)) {
    throw new TypeError("Failed to construct 'Touch': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('Touch');
  var dict = dictionary(init);
  // `identifier` is a required member, so a missing one is a TypeError.
  if (dict.identifier === undefined || dict.identifier === null) {
    throw new TypeError("Failed to construct 'Touch': required member identifier is undefined.");
  }
  var touch = {
    identifier: Number(dict.identifier),
    target: member(dict, 'target', null),
    clientX: numberMember(dict, 'clientX'),
    clientY: numberMember(dict, 'clientY'),
    pageX: numberMember(dict, 'pageX'),
    pageY: numberMember(dict, 'pageY'),
    screenX: numberMember(dict, 'screenX'),
    screenY: numberMember(dict, 'screenY'),
    radiusX: numberMember(dict, 'radiusX'),
    radiusY: numberMember(dict, 'radiusY'),
    rotationAngle: numberMember(dict, 'rotationAngle'),
    force: numberMember(dict, 'force'),
    altitudeAngle: numberMember(dict, 'altitudeAngle'),
    azimuthAngle: numberMember(dict, 'azimuthAngle'),
    touchType: String(member(dict, 'touchType', 'direct')),
  };
  states.set(this, touch as unknown as EventState);
}

[
  'identifier',
  'target',
  'clientX',
  'clientY',
  'pageX',
  'pageY',
  'screenX',
  'screenY',
  'radiusX',
  'radiusY',
  'rotationAngle',
  'force',
  'altitudeAngle',
  'azimuthAngle',
  'touchType',
].forEach(function (name) {
  getter(Touch.prototype, name, field(name));
});

export function touchListOf(init: EventInitDict, name: string) {
  var value = init[name];
  if (value === undefined || value === null) {
    return new (TouchList as unknown as new (items: unknown[]) => TouchListLike)([]);
  }
  return new (TouchList as unknown as new (items: unknown[]) => TouchListLike)(
    Array.prototype.slice.call(value),
  );
}

export function TouchEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof TouchEvent)) {
    throw new TypeError("Failed to construct 'TouchEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('TouchEvent');
  var init = dictionary(eventInitDict);
  UIEvent.call(this, type, init);
  var state = states.get(this)!;
  modifiers(init, state);
  state.touches = touchListOf(init, 'touches');
  state.targetTouches = touchListOf(init, 'targetTouches');
  state.changedTouches = touchListOf(init, 'changedTouches');
}

TouchEvent.prototype = Object.create(UIEvent.prototype);
['touches', 'targetTouches', 'changedTouches', 'ctrlKey', 'shiftKey', 'altKey', 'metaKey'].forEach(
  function (name) {
    getter(TouchEvent.prototype, name, field(name));
  },
);

[
  ['UIEvent', UIEvent],
  ['FocusEvent', FocusEvent],
  ['MouseEvent', MouseEvent],
  ['PointerEvent', PointerEvent],
  ['DragEvent', DragEvent],
  ['WheelEvent', WheelEvent],
  ['KeyboardEvent', KeyboardEvent],
  ['CompositionEvent', CompositionEvent],
  ['Touch', Touch],
  ['TouchList', TouchList],
  ['TouchEvent', TouchEvent],
].forEach(function (pair: Array<string | { prototype: object }>) {
  Object.defineProperty((pair[1] as { prototype: object }).prototype, 'constructor', {
    value: pair[1],
    writable: true,
    configurable: true,
  });
  (globalThis as unknown as Record<string, unknown>)[pair[0] as string] = pair[1];
});

// The legacy init methods of the same interfaces. A call during a dispatch
// changes nothing, as the DOM standard says of `initEvent`.

UIEvent.prototype.initUIEvent = function (
  this: EventMethodHost,
  type: unknown,
  bubbles: unknown,
  cancelable: unknown,
  view: unknown,
  detail: unknown,
) {
  var state = editableState(this, 'initUIEvent');
  if (state === null) return;
  this.initEvent(type, bubbles, cancelable);
  state.view = view === undefined || view === null ? null : view;
  state.detail = detail === undefined ? 0 : Number(detail);
};

MouseEvent.prototype.initMouseEvent = function (
  this: EventMethodHost,
  type: unknown,
  bubbles: unknown,
  cancelable: unknown,
  view: unknown,
  detail: unknown,
  screenX: unknown,
  screenY: unknown,
  clientX: unknown,
  clientY: unknown,
  ctrlKey: unknown,
  altKey: unknown,
  shiftKey: unknown,
  metaKey: unknown,
  button: unknown,
  relatedTarget: unknown,
) {
  var state = editableState(this, 'initMouseEvent');
  if (state === null) return;
  this.initUIEvent(type, bubbles, cancelable, view, detail);
  state.screenX = Number(screenX) || 0;
  state.screenY = Number(screenY) || 0;
  state.clientX = Number(clientX) || 0;
  state.clientY = Number(clientY) || 0;
  state.ctrlKey = Boolean(ctrlKey);
  state.altKey = Boolean(altKey);
  state.shiftKey = Boolean(shiftKey);
  state.metaKey = Boolean(metaKey);
  state.button = Number(button) || 0;
  state.relatedTarget = relatedTarget === undefined ? null : relatedTarget;
};

KeyboardEvent.prototype.initKeyboardEvent = function (
  this: EventMethodHost,
  type: unknown,
  bubbles: unknown,
  cancelable: unknown,
  view: unknown,
  key: unknown,
  location: unknown,
  modifiers: unknown,
  repeat: unknown,
) {
  var state = editableState(this, 'initKeyboardEvent');
  if (state === null) return;
  this.initUIEvent(type, bubbles, cancelable, view, location);
  state.key = key === undefined ? '' : String(key);
  state.location = Number(location) || 0;
  state.repeat = Boolean(repeat);
  // The modifiers are a list of names, such as "Control Shift".
  var names = modifiers === undefined || modifiers === null ? '' : String(modifiers);
  state.ctrlKey = names.indexOf('Control') !== -1;
  state.shiftKey = names.indexOf('Shift') !== -1;
  state.altKey = names.indexOf('Alt') !== -1;
  state.metaKey = names.indexOf('Meta') !== -1;
};

CustomEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(CustomEvent.prototype, 'constructor', {
  value: CustomEvent,
  writable: true,
  configurable: true,
});
getter(CustomEvent.prototype, 'detail', function (this: object) {
  return stateOf(this).detail;
});
CustomEvent.prototype.initCustomEvent = function (
  this: EventMethodHost,
  type: unknown,
  bubbles: unknown,
  cancelable: unknown,
  detail: unknown,
) {
  if (arguments.length < 1) throw noType('initCustomEvent');
  var state = stateOf(this);
  if (state.dispatching) return;
  this.initEvent(type, bubbles, cancelable);
  state.detail = detail === undefined ? null : detail;
};
