// `RTCIceTransport` and its extension methods: gather, start, stop and
// addRemoteCandidate over the host ICE bridge.

import { host as zipHost } from 'zip:host';
import { RTCIceCandidate, fieldsOf, installCandidate } from './candidate';
import {
  decodeCandidateFields,
  defineHandler,
  domError,
  encodeCandidateFields,
  installGlobal,
  isIceCharString,
  randomIceString,
} from './support';

interface IceBridgeHost {
  __zipIceCreate?: () => unknown;
  __zipIceGather?: (id: number, policy: string) => unknown;
  __zipIceStart?: (
    id: number,
    localUfrag: string,
    localPassword: string,
    remoteUfrag: string,
    remotePassword: string,
    iceLite: boolean,
    role: string,
  ) => unknown;
  __zipIceAddRemoteCandidate?: (id: number, encoded: string) => unknown;
  __zipIceStop?: (id: number) => unknown;
  __zipIceEvent?: unknown;
}

const bridgeHost = zipHost as unknown as IceBridgeHost;
const transports = new Map<number, RTCIceTransport>();

export class RTCIceTransport extends EventTarget {
  __zipId: number;
  __zipRole: string | null;
  __zipState: string;
  __zipGatheringState: string;
  __zipStarted: boolean;
  __zipLocalUfrag: string;
  __zipLocalPassword: string;
  __zipRemote: { usernameFragment: string; password: string } | null;
  __zipLocalCandidates: RTCIceCandidate[];
  __zipRemoteCandidates: RTCIceCandidate[];
  __zipSelectedPair: { local: RTCIceCandidate; remote: RTCIceCandidate } | null;

  constructor() {
    super();
    this.__zipRole = null;
    this.__zipState = 'new';
    this.__zipGatheringState = 'new';
    this.__zipStarted = false;
    this.__zipLocalUfrag = randomIceString(8);
    this.__zipLocalPassword = randomIceString(24);
    this.__zipRemote = null;
    this.__zipLocalCandidates = [];
    this.__zipRemoteCandidates = [];
    this.__zipSelectedPair = null;
    const id =
      typeof bridgeHost.__zipIceCreate === 'function' ? Number(bridgeHost.__zipIceCreate()) : 0;
    this.__zipId = id > 0 ? id : 0;
    if (this.__zipId > 0) transports.set(this.__zipId, this);
  }

  get role(): string | null {
    return this.__zipRole;
  }

  get component(): string {
    return 'rtp';
  }

  get state(): string {
    return this.__zipState;
  }

  get gatheringState(): string {
    return this.__zipGatheringState;
  }

  getLocalCandidates(): RTCIceCandidate[] {
    return this.__zipLocalCandidates.slice();
  }

  getRemoteCandidates(): RTCIceCandidate[] {
    return this.__zipRemoteCandidates.slice();
  }

  getSelectedCandidatePair(): { local: RTCIceCandidate; remote: RTCIceCandidate } | null {
    return this.__zipSelectedPair;
  }

  getLocalParameters(): { usernameFragment: string; password: string } {
    return {
      usernameFragment: this.__zipLocalUfrag,
      password: this.__zipLocalPassword,
    };
  }

  getRemoteParameters(): { usernameFragment: string; password: string } | null {
    if (this.__zipRemote === null) return null;
    return {
      usernameFragment: this.__zipRemote.usernameFragment,
      password: this.__zipRemote.password,
    };
  }

  gather(options?: unknown): void {
    if (this.__zipState === 'closed' || this.__zipGatheringState !== 'new') {
      throw domError('InvalidStateError', 'The ICE transport cannot gather in its current state.');
    }
    const dictionary: Record<string, unknown> =
      options === undefined || options === null ? {} : (options as Record<string, unknown>);
    const rawPolicy = dictionary['gatherPolicy'];
    const policy = rawPolicy === undefined ? 'all' : String(rawPolicy);
    if (policy !== 'all' && policy !== 'relay') {
      throw new TypeError("Failed to execute 'gather': the gatherPolicy is not valid.");
    }
    const servers = dictionary['iceServers'];
    if (servers !== undefined) {
      if (servers === null || typeof servers !== 'object') {
        throw new TypeError("Failed to execute 'gather': iceServers is not iterable.");
      }
      const iterator = (servers as { [Symbol.iterator]?: unknown })[Symbol.iterator];
      if (typeof iterator !== 'function') {
        throw new TypeError("Failed to execute 'gather': iceServers is not iterable.");
      }
      for (const entry of servers as Iterable<unknown>) {
        if (entry === null || typeof entry !== 'object') {
          throw new TypeError("Failed to execute 'gather': an ICE server is not a dictionary.");
        }
        const urls = (entry as Record<string, unknown>)['urls'];
        if (urls === undefined) {
          throw new TypeError("Failed to execute 'gather': the urls member is required.");
        }
        if (typeof urls === 'string') {
          // A single URL string is a valid sequence of one.
        } else if (urls !== null && typeof urls === 'object') {
          const urlIterator = (urls as { [Symbol.iterator]?: unknown })[Symbol.iterator];
          if (typeof urlIterator !== 'function') {
            throw new TypeError("Failed to execute 'gather': urls is not iterable.");
          }
          for (const url of urls as Iterable<unknown>) {
            String(url);
          }
        } else {
          throw new TypeError("Failed to execute 'gather': urls is not valid.");
        }
      }
    }
    this.__zipGatheringState = 'gathering';
    if (typeof bridgeHost.__zipIceGather === 'function') {
      bridgeHost.__zipIceGather(this.__zipId, policy);
    }
  }

  start(remoteParameters?: unknown, role?: unknown): void {
    if (this.__zipState === 'closed') {
      throw domError('InvalidStateError', 'The ICE transport is closed.');
    }
    const newRole = role === undefined ? 'controlled' : String(role);
    if (newRole !== 'controlling' && newRole !== 'controlled') {
      throw new TypeError("Failed to execute 'start': the role is not valid.");
    }
    const dictionary: Record<string, unknown> =
      remoteParameters === undefined || remoteParameters === null
        ? {}
        : (remoteParameters as Record<string, unknown>);
    const rawUfrag = dictionary['usernameFragment'];
    if (typeof rawUfrag !== 'string') {
      throw new TypeError("Failed to execute 'start': usernameFragment is required.");
    }
    const rawPassword = dictionary['password'];
    if (typeof rawPassword !== 'string') {
      throw new TypeError("Failed to execute 'start': password is required.");
    }
    if (!isIceCharString(rawUfrag, 4, 256)) {
      throw domError('SyntaxError', 'The usernameFragment does not follow the ICE syntax.');
    }
    if (!isIceCharString(rawPassword, 22, 256)) {
      throw domError('SyntaxError', 'The password does not follow the ICE syntax.');
    }
    if (this.__zipStarted && this.__zipRole !== newRole) {
      throw domError('InvalidStateError', 'The ICE transport already started with another role.');
    }
    const changed =
      this.__zipRemote !== null &&
      (this.__zipRemote.usernameFragment !== rawUfrag || this.__zipRemote.password !== rawPassword);
    if (changed) {
      this.__zipRemoteCandidates = [];
      this.__zipSelectedPair = null;
      this.__zipState = 'new';
    }
    this.__zipRole = newRole;
    this.__zipStarted = true;
    this.__zipRemote = { usernameFragment: rawUfrag, password: rawPassword };
    const iceLite = dictionary['iceLite'] === true;
    if (typeof bridgeHost.__zipIceStart === 'function') {
      bridgeHost.__zipIceStart(
        this.__zipId,
        this.__zipLocalUfrag,
        this.__zipLocalPassword,
        rawUfrag,
        rawPassword,
        iceLite,
        newRole,
      );
    }
    if (this.__zipState === 'new' && this.__zipRemoteCandidates.length > 0) {
      this.__zipState = 'checking';
    }
  }

  stop(): void {
    if (this.__zipState === 'closed') return;
    this.__zipState = 'closed';
    this.__zipGatheringState = 'closed';
    this.__zipSelectedPair = null;
    if (typeof bridgeHost.__zipIceStop === 'function') {
      bridgeHost.__zipIceStop(this.__zipId);
    }
  }

  addRemoteCandidate(remoteCandidate?: unknown): void {
    if (this.__zipState === 'closed') {
      throw domError('InvalidStateError', 'The ICE transport is closed.');
    }
    const init: Record<string, unknown> =
      remoteCandidate === undefined || remoteCandidate === null
        ? {}
        : (remoteCandidate as Record<string, unknown>);
    let candidate: RTCIceCandidate;
    if (remoteCandidate instanceof RTCIceCandidate) {
      candidate = remoteCandidate;
    } else {
      const fallback = {
        ...init,
        sdpMid:
          init['sdpMid'] === undefined || init['sdpMid'] === null ? undefined : init['sdpMid'],
        sdpMLineIndex:
          init['sdpMLineIndex'] === undefined || init['sdpMLineIndex'] === null
            ? undefined
            : init['sdpMLineIndex'],
      };
      if (fallback.sdpMid === undefined && fallback.sdpMLineIndex === undefined) {
        fallback.sdpMid = '';
      }
      candidate = new RTCIceCandidate(fallback as { candidate?: string });
    }
    if (candidate.candidate === '') return;
    const fields = fieldsOf(candidate);
    if (fields === null) {
      throw domError('OperationError', 'The ICE candidate string is not valid.');
    }
    this.__zipRemoteCandidates.push(candidate);
    if (typeof bridgeHost.__zipIceAddRemoteCandidate === 'function') {
      const accepted = bridgeHost.__zipIceAddRemoteCandidate(
        this.__zipId,
        encodeCandidateFields(fields),
      );
      if (accepted === false) {
        this.__zipRemoteCandidates.pop();
        throw domError('OperationError', 'The ICE candidate was not accepted.');
      }
    }
    if (this.__zipStarted && this.__zipState === 'new') {
      this.__zipState = 'checking';
    }
  }
}

defineHandler(RTCIceTransport.prototype, 'onicecandidate', 'icecandidate');
defineHandler(RTCIceTransport.prototype, 'ongatheringstatechange', 'gatheringstatechange');
defineHandler(RTCIceTransport.prototype, 'onstatechange', 'statechange');
defineHandler(
  RTCIceTransport.prototype,
  'onselectedcandidatepairchange',
  'selectedcandidatepairchange',
);
defineHandler(RTCIceTransport.prototype, 'onerror', 'error');

function candidateEvent(type: string, candidate: RTCIceCandidate | null): Event {
  const event = new Event(type);
  Object.defineProperty(event, 'candidate', {
    value: candidate,
    enumerable: true,
    configurable: true,
  });
  return event;
}

function localCandidateFor(transport: RTCIceTransport, encoded: string): RTCIceCandidate {
  const fields = decodeCandidateFields(encoded);
  const existing = transport.__zipLocalCandidates.find(
    (candidate) => candidate.candidate === fields.candidate,
  );
  if (existing !== undefined) return existing;
  const created = new RTCIceCandidate({ candidate: fields.candidate, sdpMid: '' });
  transport.__zipLocalCandidates.push(created);
  return created;
}

function remoteCandidateFor(transport: RTCIceTransport, encoded: string): RTCIceCandidate {
  const fields = decodeCandidateFields(encoded);
  const existing = transport.__zipRemoteCandidates.find(
    (candidate) => candidate.candidate === fields.candidate,
  );
  return existing ?? new RTCIceCandidate({ candidate: fields.candidate, sdpMid: '' });
}

interface QueuedIceEvent {
  id: number;
  kind: number;
  data: string;
}

const queuedEvents: QueuedIceEvent[] = [];
let draining = false;

function enqueueIceEvent(id: number, kind: number, data: string): void {
  queuedEvents.push({ id, kind, data });
  if (!draining) {
    draining = true;
    void Promise.resolve().then(drainOne);
  }
}

function drainOne(): void {
  const next = queuedEvents.shift();
  if (next === undefined) {
    draining = false;
    return;
  }
  dispatchIceEvent(next.id, next.kind, next.data);
  if (queuedEvents.length > 0) {
    void Promise.resolve().then(drainOne);
  } else {
    draining = false;
  }
}

function dispatchIceEvent(id: number, kind: number, data: string): void {
  const transport = transports.get(id);
  if (transport === undefined || transport.__zipState === 'closed') return;
  switch (kind) {
    case 0: {
      const candidate = localCandidateFor(transport, data);
      transport.dispatchEvent(candidateEvent('icecandidate', candidate));
      break;
    }
    case 1:
      transport.dispatchEvent(candidateEvent('icecandidate', null));
      break;
    case 2:
      transport.__zipGatheringState = data;
      transport.dispatchEvent(new Event('gatheringstatechange'));
      break;
    case 3:
      transport.__zipState = data;
      transport.dispatchEvent(new Event('statechange'));
      break;
    case 4: {
      const [localData = '', remoteData = ''] = data.split('\u001e');
      const local = localCandidateFor(transport, localData);
      const remote = remoteCandidateFor(transport, remoteData);
      transport.__zipSelectedPair = { local, remote };
      transport.dispatchEvent(new Event('selectedcandidatepairchange'));
      break;
    }
    default:
      transport.dispatchEvent(new Event('error'));
      break;
  }
}

export function installIce(): void {
  installCandidate();
  installGlobal('RTCIceTransport', RTCIceTransport);
  bridgeHost.__zipIceEvent = enqueueIceEvent;
}
