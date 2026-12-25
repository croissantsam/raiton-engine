import { host as zipHost } from 'zip:host';
import { EventTarget } from './dispatch';
import { Event } from './event';
import { states, stateOf } from './state';
import { isCapabilityRecord } from './input-device-capabilities';
import type { EventLike, EventInitDict, EventState } from './types';
import { setTrustedEvent } from '../../../shared/trusted-event';
import { CustomEvent } from './ui-events';
import { windowState } from '../../../shared/window-state';
import {
  PORT_PEERS,
  PORT_HANDLERS,
  PORT_REMOTE,
  MessagePort,
  MessageChannel,
  deliverRemotePortMessage,
  ensureRemotePort,
  exportPortMarker,
  portFromMarker,
  remotePortMarker,
} from './event-classes-ports';
import { MessageEvent } from './event-classes-message';
import { ToggleEvent, CommandEvent, InterestEvent } from './event-classes-toggle';
import { ProgressEvent, StorageEvent, PopStateEvent } from './event-classes-storage';
import { ErrorEvent } from './event-classes-legacy';

(globalThis as unknown as { __zipMessagePortPeers?: unknown })['__zipMessagePortPeers'] =
  PORT_PEERS;
(zipHost as unknown as Record<string, unknown>)['__zipMessagePortPeers'] = PORT_PEERS;
(zipHost as unknown as Record<string, unknown>)['__zipMessagePortHandlers'] = PORT_HANDLERS;
(zipHost as unknown as Record<string, unknown>)['__zipMessagePortRemote'] = PORT_REMOTE;
(zipHost as unknown as Record<string, unknown>)['__zipPortDeliver'] = deliverRemotePortMessage;
(zipHost as unknown as Record<string, unknown>)['__zipPortEnsure'] = ensureRemotePort;
(zipHost as unknown as Record<string, unknown>)['__zipPortFromMarker'] = portFromMarker;
(zipHost as unknown as Record<string, unknown>)['__zipPortExport'] = exportPortMarker;
(zipHost as unknown as Record<string, unknown>)['__zipPortRemote'] = remotePortMarker;

(globalThis as unknown as { CommandEvent: unknown }).CommandEvent = CommandEvent;

(globalThis as unknown as { Event: unknown }).Event = Event;
// The realm keeps its own constructor, so a page that deletes the global
// `Event` still receives the events the engine makes.
(zipHost as unknown as { __zipEventClass: unknown }).__zipEventClass = Event;
(globalThis as unknown as { CustomEvent: unknown }).CustomEvent = CustomEvent;
(globalThis as unknown as { ToggleEvent: unknown }).ToggleEvent = ToggleEvent;
(globalThis as unknown as { InterestEvent: unknown }).InterestEvent = InterestEvent;

// The modules of this crate build the events they dispatch: a progress event
// for a transfer, a plain event for a state change, both trusted.
(zipHost as unknown as { __zipEventSetup: unknown }).__zipEventSetup = function (
  event: unknown,
  source: unknown,
  trusted: unknown,
) {
  if (event === null || typeof event !== 'object') return;
  var eventState: EventState | undefined = states.get(event);
  if (eventState === undefined) {
    try {
      eventState = stateOf(event);
    } catch (error) {}
  }
  if (eventState === undefined) return;
  eventState.source = source === undefined ? null : source;
  eventState.sourceRetargets = true;
  if (trusted === true) {
    eventState.trusted = true;
    eventState.freshTrust = true;
  }
};

setTrustedEvent(function (kind: unknown, type: unknown, init: unknown, target: unknown) {
  var EventCtor = Event as unknown as new (type: unknown, init?: EventInitDict | null) => EventLike;
  var ToggleCtor = ToggleEvent as unknown as new (
    type: unknown,
    init?: EventInitDict | null,
  ) => EventLike;
  var ProgressCtor = ProgressEvent as unknown as new (type: unknown, init?: unknown) => EventLike;
  var event =
    kind === 'progress'
      ? new ProgressCtor(type, init)
      : kind === 'toggle'
        ? new ToggleCtor(type, init as EventInitDict | null)
        : new EventCtor(type, init as EventInitDict | null);
  var state = stateOf(event);
  state.trusted = true;
  state.freshTrust = true;
  state.target = target;
  state.currentTarget = target;
  return event;
});
// Marks an event the host built as trusted, so `isTrusted` is true and the
// passive-listener rule of a wheel or touch event applies. The harness sends
// its input events through this.
Object.defineProperty(windowState(globalThis), 'trustEvent', {
  value: function (event: unknown, capabilities?: unknown) {
    if (event !== null && typeof event === 'object') {
      var eventState: EventState | undefined = states.get(event);
      if (eventState === undefined) {
        try {
          eventState = stateOf(event);
        } catch (error) {}
      }
      if (eventState !== undefined) {
        eventState.trusted = true;
        eventState.freshTrust = true;
        // A trusted input event carries the canonical record of its input
        // source. An explicit init object of the event keeps precedence.
        if (
          isCapabilityRecord(capabilities) &&
          (eventState.sourceCapabilities === undefined || eventState.sourceCapabilities === null)
        ) {
          eventState.sourceCapabilitiesToken = capabilities;
        }
      }
    }
    return event;
  },
  writable: false,
  configurable: true,
});
// The traversal event a page gets from its own history: trusted, and its
// target is the window.
Object.defineProperty(zipHost, '__zipTrustedPopState', {
  value: function (state: unknown, target: unknown) {
    var event = new (PopStateEvent as unknown as new (
      type: string,
      init?: EventInitDict,
    ) => EventLike)('popstate', { state: state });
    var eventState = stateOf(event);
    eventState.trusted = true;
    eventState.freshTrust = true;
    eventState.target = target;
    eventState.currentTarget = target;
    return event;
  },
  writable: false,
  configurable: true,
});

(globalThis as unknown as { MessageEvent: unknown }).MessageEvent = MessageEvent;
(globalThis as unknown as { MessagePort: unknown }).MessagePort = MessagePort;
(globalThis as unknown as { MessageChannel: unknown }).MessageChannel = MessageChannel;
(globalThis as unknown as { ErrorEvent: unknown }).ErrorEvent = ErrorEvent;
(globalThis as unknown as { EventTarget: unknown }).EventTarget = EventTarget;
