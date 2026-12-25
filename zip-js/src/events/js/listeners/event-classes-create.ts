import { notSupported } from './event-helpers';
import { Event } from './event';
import { states } from './state';
import type { EventLike, EventInitDict } from './types';
import {
  CustomEvent,
  UIEvent,
  FocusEvent,
  MouseEvent,
  DragEvent,
  WheelEvent,
  KeyboardEvent,
  CompositionEvent,
  TouchEvent,
} from './ui-events';
import {
  HashChangeEvent,
  BeforeUnloadEvent,
  DeviceMotionEvent,
  DeviceOrientationEvent,
  TextEvent,
} from './event-classes-legacy';
import { MessageEvent } from './event-classes-message';
import { StorageEvent } from './event-classes-storage';

// `document.createEvent` returns an uninitialized event, as the legacy API
// requires. The lookup is ASCII case-insensitive over the table of the DOM
// standard; every name outside the table, including the plural of a listed
// name, throws `NotSupportedError`.
export type EventCtor = new (type: string, init?: EventInitDict | null) => EventLike;
var CREATE_EVENT = Object.assign(Object.create(null), {
  event: Event,
  events: Event,
  htmlevents: Event,
  svgevents: Event,
  customevent: CustomEvent,
  uievent: UIEvent,
  uievents: UIEvent,
  focusevent: FocusEvent,
  mouseevent: MouseEvent,
  mouseevents: MouseEvent,
  dragevent: DragEvent,
  keyboardevent: KeyboardEvent,
  compositionevent: CompositionEvent,
  textevent: TextEvent,
  messageevent: MessageEvent,
  storageevent: StorageEvent,
  hashchangeevent: HashChangeEvent,
  beforeunloadevent: BeforeUnloadEvent,
  devicemotionevent: DeviceMotionEvent,
  deviceorientationevent: DeviceOrientationEvent,
  touchevent: TouchEvent,
}) as unknown as Record<string, EventCtor | undefined>;

export function createEvent(interfaceName: unknown) {
  var name = String(interfaceName);
  var constructor = CREATE_EVENT[name.toLowerCase()];
  if (constructor === undefined) throw notSupported(name);
  var event = new constructor('');
  states.get(event)!.initialized = false;
  return event;
}
