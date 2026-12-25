// Event classes and message ports; each group lives in its own module and the
// install module registers the classes on the global object.
export {
  ErrorEvent,
  ClipboardEvent,
  BeforeUnloadEvent,
  HashChangeEvent,
  DeviceMotionEvent,
  DeviceOrientationEvent,
  TextEvent,
  GamepadEvent,
  AnimationEvent,
  TransitionEvent,
} from './event-classes-legacy';
export type { EventCtor } from './event-classes-create';
export { createEvent } from './event-classes-create';
export {
  PORT_PEERS,
  laterTask,
  MessagePort,
  PORT_HANDLERS,
  PORT_CLOSED,
  collectPorts,
  transferPorts,
  MessageChannel,
} from './event-classes-ports';
export { MessageEvent } from './event-classes-message';
export { ToggleEvent, CommandEvent } from './event-classes-toggle';
export { ProgressEvent, StorageEvent, PopStateEvent } from './event-classes-storage';
import './event-classes-install';
