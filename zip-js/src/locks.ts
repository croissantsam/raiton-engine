// The `navigator.locks` Web Locks API.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface LockInfo {
    name: string;
    mode: string;
  }
  interface LockEntry {
    owner: number;
    mode: string;
    ifAvailable: boolean;
    run(lock: LockInfo | null): void;
  }
  interface LockState {
    mode: string | null;
    holders: Map<number, number>;
    queue: LockEntry[];
  }
  interface LocksBus {
    __zipLocksInit?: boolean;
    states?: Map<string, LockState>;
    stateFor?: (name: string) => LockState;
    canGrant?: (state: LockState, mode: string) => boolean;
    pumping?: boolean;
    pump?: (name: string) => void;
    release?: (name: string, owner: number) => void;
    releaseOwner?: (owner: number) => void;
  }
  interface LocksHost {
    __zipLocksBus: () => LocksBus | null | undefined;
    __zipLockOwnerId: () => number;
    __zipLocksSetRelease: (callback: (owner: number) => void) => void;
  }

  var host = zipHost as unknown as LocksHost;
  var bus = host.__zipLocksBus();
  if (bus === null || bus === undefined) return;
  var locksBus = bus;
  if (locksBus.__zipLocksInit !== true) {
    locksBus.__zipLocksInit = true;
    var states = new Map<string, LockState>();
    locksBus.states = states;
    locksBus.stateFor = function (name: string): LockState {
      var state = states.get(name);
      if (state === undefined) {
        state = { mode: null, holders: new Map<number, number>(), queue: [] };
        states.set(name, state);
      }
      return state;
    };
    var stateFor = locksBus.stateFor;
    locksBus.canGrant = function (state: LockState, mode: string): boolean {
      if (state.mode === null) return true;
      return state.mode === 'shared' && mode === 'shared';
    };
    var canGrant = locksBus.canGrant;
    locksBus.pumping = false;
    locksBus.pump = function (name: string) {
      if (
        typeof console !== 'undefined' &&
        (console as unknown as { log?: unknown }).log !== undefined
      )
        console.error('LOCKPUMP ' + name);
      var state = stateFor(name);
      while (state.queue.length > 0) {
        var entry = state.queue[0]!;
        if (!canGrant(state, entry.mode)) {
          if (entry.ifAvailable === true) {
            state.queue.shift();
            entry.run(null);
            continue;
          }
          break;
        }
        state.queue.shift();
        state.mode = entry.mode;
        state.holders.set(entry.owner, (state.holders.get(entry.owner) || 0) + 1);
        if (
          typeof console !== 'undefined' &&
          (console as unknown as { log?: unknown }).log !== undefined
        )
          console.error('LOCKGRANT ' + name + ' ' + entry.mode + ' owner=' + entry.owner);
        entry.run({ name: name, mode: entry.mode });
      }
    };
    var pump = locksBus.pump;
    locksBus.release = function (name: string, owner: number) {
      var state = stateFor(name);
      var count = state.holders.get(owner) || 0;
      if (count > 0) {
        if (count === 1) state.holders.delete(owner);
        else state.holders.set(owner, count - 1);
      }
      if (state.holders.size === 0) state.mode = null;
      pump(name);
    };
    var release = locksBus.release;
    locksBus.releaseOwner = function (owner: number) {
      var names = Array.from(states.keys());
      for (var index = 0; index < names.length; index += 1) {
        var name = names[index]!;
        var state = stateFor(name);
        if (state.holders.has(owner)) {
          state.holders.delete(owner);
          if (state.holders.size === 0) state.mode = null;
        }
        for (var q = state.queue.length - 1; q >= 0; q -= 1) {
          if (state.queue[q]!.owner === owner) state.queue.splice(q, 1);
        }
        pump(name);
      }
    };
  }
  host.__zipLocksSetRelease(locksBus.releaseOwner!);
  function requestLock(name: unknown, options: unknown, callback: unknown): Promise<unknown> {
    var lockName = String(name);
    var mode = 'exclusive';
    var ifAvailable = false;
    if (typeof options === 'function') {
      callback = options;
    } else if (options !== null && typeof options === 'object') {
      var bag = options as { mode?: unknown; ifAvailable?: unknown };
      if (bag.mode !== undefined) {
        mode = String(bag.mode);
        if (mode !== 'exclusive' && mode !== 'shared') {
          return Promise.reject(new TypeError('The provided value is not a valid LockMode.'));
        }
      }
      ifAvailable = bag.ifAvailable === true;
    }
    if (typeof callback !== 'function') {
      return Promise.reject(new TypeError('The callback must be a function.'));
    }
    var owner = Number(host.__zipLockOwnerId());
    if (
      typeof console !== 'undefined' &&
      (console as unknown as { log?: unknown }).log !== undefined
    )
      console.error('LOCKREQ ' + lockName + ' ' + mode + ' ' + ifAvailable + ' owner=' + owner);
    return new Promise(function (resolve, reject) {
      var state = locksBus.stateFor!(lockName);
      if (ifAvailable === true && !locksBus.canGrant!(state, mode)) {
        Promise.resolve()
          .then(function () {
            return (callback as (lock: null) => unknown)(null);
          })
          .then(resolve, reject);
        return;
      }
      var done = false;
      var entry: LockEntry = {
        owner: owner,
        mode: mode,
        ifAvailable: ifAvailable,
        run: function (lock: LockInfo | null) {
          if (lock === null) {
            Promise.resolve()
              .then(function () {
                return (callback as (lock: null) => unknown)(null);
              })
              .then(resolve, reject);
            return;
          }
          var result;
          try {
            result = (callback as (lock: LockInfo) => unknown)(lock);
          } catch (error) {
            locksBus.release!(lockName, owner);
            reject(error);
            return;
          }
          Promise.resolve(result).then(
            function (value) {
              locksBus.release!(lockName, owner);
              resolve(value);
            },
            function (error) {
              locksBus.release!(lockName, owner);
              reject(error);
            },
          );
          done = true;
        },
      };
      state.queue.push(entry);
      locksBus.pump!(lockName);
    });
  }
  var lockManager = {
    request: function request(name: unknown, options: unknown, callback: unknown) {
      return requestLock(name, options, callback);
    },
    query: function query() {
      return Promise.resolve({ held: [], pending: [] });
    },
  };
  var navigatorObject = (globalThis as unknown as { navigator?: Record<string, unknown> | null })
    .navigator;
  if (navigatorObject === undefined || navigatorObject === null) {
    navigatorObject = {};
    (globalThis as unknown as { navigator: Record<string, unknown> }).navigator = navigatorObject;
  }
  try {
    Object.defineProperty(navigatorObject, 'locks', {
      get: function () {
        return lockManager;
      },
      configurable: true,
      enumerable: true,
    });
  } catch (error) {
    navigatorObject['locks'] = lockManager;
  }
})();
