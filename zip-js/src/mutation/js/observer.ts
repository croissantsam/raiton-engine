import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
(function () {
  'use strict';

  interface MutationObservation {
    target: Node;
    childList: boolean;
    attributes: boolean;
    characterData: boolean;
    subtree: boolean;
    attributeOldValue: boolean;
    characterDataOldValue: boolean;
    attributeFilter: string[] | null;
    transient?: boolean | undefined;
    source?: MutationObservation | undefined;
  }
  interface MutationRecordState {
    type: string;
    target: Node;
    addedNodes: Node[];
    removedNodes: Node[];
    previousSibling: Node | null;
    nextSibling: Node | null;
    attributeName: string | null;
    attributeNamespace: string | null;
    oldValue: string | null;
  }
  interface MutationRecordHost {
    __state: MutationRecordState;
  }
  interface MutationObserverLike {
    __callback: (...args: unknown[]) => unknown;
    __records: MutationRecordState[];
    __observations: MutationObservation[];
  }
  interface MutationObserverOptions {
    childList?: unknown;
    attributes?: unknown;
    attributeOldValue?: unknown;
    attributeFilter?: unknown;
    characterData?: unknown;
    characterDataOldValue?: unknown;
    subtree?: unknown;
  }

  var observers: MutationObserverLike[] = [];
  var records = new WeakMap();

  function MutationRecord(this: MutationRecordHost, state: MutationRecordState) {
    this.__state = state;
  }
  function report(name: keyof MutationRecordState) {
    return {
      get: function (this: MutationRecordHost) {
        return this.__state[name];
      },
      configurable: true,
    };
  }
  MutationRecord.prototype = Object.create(Object.prototype);
  Object.defineProperty(MutationRecord.prototype, 'constructor', {
    value: MutationRecord,
    writable: true,
    configurable: true,
  });
  [
    'type',
    'target',
    'addedNodes',
    'removedNodes',
    'previousSibling',
    'nextSibling',
    'attributeName',
    'attributeNamespace',
    'oldValue',
  ].forEach(function (name) {
    Object.defineProperty(
      MutationRecord.prototype,
      name,
      report(name as keyof MutationRecordState),
    );
  });

  function invalid(message: string) {
    return new TypeError(message);
  }

  function isNode(value: unknown) {
    return value instanceof Node;
  }

  function updateFlag() {
    var active = false;
    for (var index = 0; index < observers.length; index++) {
      if (observers[index]!.__observations.length > 0) {
        active = true;
      }
    }
    (zipHost as unknown as { __zipHasObservers: unknown }).__zipHasObservers = active;
  }

  function observe(
    this: MutationObserverLike,
    target: Node,
    options?: MutationObserverOptions | null,
  ) {
    if (!(this instanceof MutationObserver)) {
      throw invalid("Failed to execute 'observe': Illegal invocation.");
    }
    if (!isNode(target)) {
      throw invalid("Failed to execute 'observe': The target must be a node.");
    }
    var settings = options === null || options === undefined ? {} : options;
    var childList = Boolean(settings.childList);
    var attributes =
      settings.attributes === undefined
        ? settings.attributeOldValue !== undefined || settings.attributeFilter !== undefined
        : Boolean(settings.attributes);
    var characterData =
      settings.characterData === undefined
        ? settings.characterDataOldValue !== undefined
        : Boolean(settings.characterData);
    if (!childList && !attributes && !characterData) {
      throw invalid(
        "Failed to execute 'observe': At least one of childList, attributes, " +
          'or characterData is required.',
      );
    }
    var attributeOldValue = Boolean(settings.attributeOldValue);
    var characterDataOldValue = Boolean(settings.characterDataOldValue);
    if (attributeOldValue && !attributes) {
      throw invalid("Failed to execute 'observe': attributeOldValue requires attributes.");
    }
    if (characterDataOldValue && !characterData) {
      throw invalid("Failed to execute 'observe': characterDataOldValue requires characterData.");
    }
    var attributeFilter: string[] | null = null;
    if (settings.attributeFilter !== undefined) {
      if (!attributes) {
        throw invalid("Failed to execute 'observe': attributeFilter requires attributes.");
      }
      attributeFilter = Array.prototype.map.call(settings.attributeFilter, String) as string[];
    }
    var observation: MutationObservation = {
      target: target,
      childList: childList,
      attributes: attributes,
      characterData: characterData,
      subtree: Boolean(settings.subtree),
      attributeOldValue: attributeOldValue,
      characterDataOldValue: characterDataOldValue,
      attributeFilter: attributeFilter,
    };
    for (var index = 0; index < this.__observations.length; index++) {
      if (this.__observations[index]!.transient === true) continue;
      if (this.__observations[index]!.target === target) {
        var replaced = this.__observations[index]!;
        this.__observations[index] = observation;
        // A transient registration of a removed subtree lives only as long as
        // the registration that made it. Observing the same target again ends
        // the registrations of that node, so a write inside it queues no more.
        this.__observations = dropTransients(this.__observations, replaced);
        return;
      }
    }
    this.__observations.push(observation);
    updateFlag();
  }

  function disconnect(this: MutationObserverLike) {
    if (!(this instanceof MutationObserver)) {
      throw invalid("Failed to execute 'disconnect': Illegal invocation.");
    }
    this.__observations = [];
    this.__records = [];
    updateFlag();
  }

  function takeRecords(this: MutationObserverLike) {
    if (!(this instanceof MutationObserver)) {
      throw invalid("Failed to execute 'takeRecords': Illegal invocation.");
    }
    var queued = this.__records;
    this.__records = [];
    return queued;
  }

  function MutationObserver(this: MutationObserverLike, callback: (...args: unknown[]) => unknown) {
    if (!new.target) {
      throw invalid("Failed to construct 'MutationObserver': Please use the 'new' operator.");
    }
    if (typeof callback !== 'function') {
      throw invalid(
        "Failed to construct 'MutationObserver': The callback provided as " +
          'parameter 1 is not a function.',
      );
    }
    this.__callback = callback;
    this.__records = [];
    this.__observations = [];
    observers.push(this);
  }
  MutationObserver.prototype.observe = observe;
  MutationObserver.prototype.disconnect = disconnect;
  MutationObserver.prototype.takeRecords = takeRecords;

  function nodeList(nodes: Node[]) {
    return nodes;
  }

  // A transient registration of a removed subtree ends with the registration
  // that made it, and so does a transient that such a registration made in
  // turn, at any depth.
  function dropTransients(observations: MutationObservation[], source: MutationObservation) {
    var gone: MutationObservation[] = [source];
    var changed = true;
    while (changed) {
      changed = false;
      var kept: MutationObservation[] = [];
      for (var index = 0; index < observations.length; index++) {
        var entry = observations[index]!;
        if (entry.transient === true && gone.indexOf(entry.source!) !== -1) {
          gone.push(entry);
          changed = true;
          continue;
        }
        kept.push(entry);
      }
      observations = kept;
    }
    return observations;
  }

  function isDescendant(root: Node, node: Node) {
    var current = node.parentNode;
    while (current !== null && current !== undefined) {
      if (current === root) return true;
      current = current.parentNode;
    }
    return false;
  }

  function observed(
    observation: MutationObservation,
    type: string,
    target: Node,
    attributeName: string | null,
  ) {
    if (type === 'childList' && !observation.childList) return false;
    if (type === 'attributes' && !observation.attributes) return false;
    if (type === 'characterData' && !observation.characterData) return false;
    if (
      type === 'attributes' &&
      observation.attributeFilter !== null &&
      observation.attributeFilter.indexOf(attributeName!) === -1
    ) {
      return false;
    }
    if (observation.target === target) return true;
    return observation.subtree && isDescendant(observation.target, target);
  }

  // One microtask serves every observer of the realm, and it notifies them in
  // the order they were created, whatever the order of their records.
  var notificationQueued = false;
  var batching = false;
  var pendingNotifications = false;
  function notifyObservers() {
    // Take the slot changes before the observers run: a change an observer
    // makes belongs to the next microtask.
    var takeSlots = zipHost.__zipTakeSlotChanges;
    var pendingSlots = typeof takeSlots === 'function' ? takeSlots() : null;
    // Only the observers with records at the start of this microtask run. A
    // record queued by a callback waits for the next microtask.
    var snapshot: Array<{
      observer: MutationObserverLike;
      records: MutationRecordState[];
      notify: boolean;
    }> = [];
    for (var listed = 0; listed < observers.length; listed++) {
      var waiting = observers[listed]!;
      var temporary = waiting.__observations.some(function (observation) {
        return observation.transient === true;
      });
      if (waiting.__records.length === 0 && !temporary) continue;
      snapshot.push({
        observer: waiting,
        records: waiting.__records,
        notify: waiting.__records.length > 0,
      });
      waiting.__records = [];
    }
    for (var index = 0; index < snapshot.length; index++) {
      var observer = snapshot[index]!.observer;
      // A removed subtree stays observed only until this notification, so the
      // temporary registrations go before the callback runs.
      observer.__observations = observer.__observations.filter(function (observation) {
        return observation.transient !== true;
      });
      // A removal that queued no record still drops its temporary
      // registrations, without calling the callback.
      if (!snapshot[index]!.notify) continue;
      var pending = snapshot[index]!.records;
      try {
        observer.__callback(pending, observer);
      } catch (error) {
        // A throwing observer has no effect on the other observers, and the
        // exception is reported in the global of its callback.
        var callback = observer.__callback;
        var realm = (
          typeof zipHost.__zipRealmGlobalOf === 'function'
            ? zipHost.__zipRealmGlobalOf(callback)
            : null
        ) as unknown;
        var realmReport =
          realm === null || realm === undefined ? undefined : windowState(realm)['reportException'];
        if (typeof realmReport === 'function') {
          (realmReport as (this: unknown, ...args: unknown[]) => unknown).call(realm, error);
        } else if (typeof windowState(globalThis)['reportException'] === 'function') {
          (windowState(globalThis)['reportException'] as (...args: unknown[]) => unknown)(error);
        }
      }
    }
    var fireSlots = zipHost.__zipFireSlotChanges;
    if (typeof fireSlots === 'function') {
      fireSlots(pendingSlots);
    }
  }

  function queueNotification() {
    if (batching) {
      pendingNotifications = true;
      return;
    }
    if (notificationQueued) return;
    notificationQueued = true;
    void Promise.resolve().then(function () {
      notificationQueued = false;
      notifyObservers();
    });
  }

  (zipHost as unknown as { __zipFlushMutationObservers?: () => void }).__zipFlushMutationObservers =
    function () {
      notificationQueued = false;
      notifyObservers();
    };

  // A slot signal queues the same compound microtask as a mutation record.
  (zipHost as unknown as { __zipQueueMutationMicrotask: unknown }).__zipQueueMutationMicrotask =
    function () {
      queueNotification();
    };

  function enqueue(observer: MutationObserverLike, record: MutationRecordState) {
    observer.__records.push(record);
    queueNotification();
  }

  function record(
    type: string,
    target: Node,
    added: Node[],
    removed: Node[],
    previous: Node | null,
    next: Node | null,
    name: string | undefined,
    namespace: string | undefined,
    oldValue: string | null | undefined,
  ) {
    if ((zipHost.__zipHasObservers as unknown) !== true) return;
    // A node removed from a subtree watched with `subtree` stays watched until
    // the observers are notified, so a write inside it still queues a record.
    // The registration is temporary: the notification drops it.
    if (type === 'childList' && removed.length > 0) {
      var addedTransient = false;
      for (var registered = 0; registered < observers.length; registered++) {
        var watched = observers[registered]!.__observations;
        for (var entry = 0; entry < watched.length; entry++) {
          var source = watched[entry]!;
          // A temporary registration covers its own subtree too, so a node
          // removed from a subtree that is only observed because it was removed
          // is still observed until the notification.
          if (!source.subtree) continue;
          // The registration covers the whole subtree, whichever record type
          // the observer watches, so the covered test ignores the type.
          if (source.target !== target && !isDescendant(source.target, target)) continue;
          for (var gone = 0; gone < removed.length; gone++) {
            watched.push({
              target: removed[gone]!,
              childList: source.childList,
              attributes: source.attributes,
              characterData: source.characterData,
              subtree: true,
              attributeOldValue: source.attributeOldValue,
              characterDataOldValue: source.characterDataOldValue,
              attributeFilter: source.attributeFilter,
              transient: true,
              source: source,
            });
            addedTransient = true;
          }
        }
      }
      // The notification runs even when the removal queues no record for the
      // observer, because the temporary registrations end with it.
      if (addedTransient) queueNotification();
    }
    var state = {
      type: type,
      target: target,
      addedNodes: nodeList(added),
      removedNodes: nodeList(removed),
      previousSibling: previous,
      nextSibling: next,
      attributeName: name === undefined ? null : name,
      attributeNamespace: namespace === undefined ? null : namespace,
      oldValue: oldValue === undefined ? null : oldValue,
    };
    for (var index = 0; index < observers.length; index++) {
      var observer = observers[index]!;
      var match: MutationObservation | null = null;
      var oldWanted = false;
      for (var item = 0; item < observer.__observations.length; item++) {
        var observation = observer.__observations[item]!;
        if (!observed(observation, type, target, state.attributeName)) continue;
        if (match === null) match = observation;
        if (type === 'attributes' && observation.attributeOldValue) oldWanted = true;
        if (type === 'characterData' && observation.characterDataOldValue) oldWanted = true;
      }
      if (match !== null) {
        var oldValue: string | null | undefined = oldWanted ? state.oldValue : null;
        var copy = {
          type: state.type,
          target: state.target,
          addedNodes: state.addedNodes,
          removedNodes: state.removedNodes,
          previousSibling: state.previousSibling,

          nextSibling: state.nextSibling,
          attributeName: state.attributeName,
          attributeNamespace: state.attributeNamespace,
          oldValue: oldValue,
        };
        enqueue(
          observer,
          Object.create(MutationRecord.prototype, {
            __state: { value: copy, writable: true, configurable: true },
          }),
        );
      }
    }
  }

  (zipHost as unknown as { __zipMutationRecord: unknown }).__zipMutationRecord = function (
    type: string,
    target: Node,
    added: Node[],
    removed: Node[],
    previous: Node | null,
    next: Node | null,
    name: string | undefined,
    namespace: string | undefined,
    oldValue: string | null | undefined,
  ) {
    record(type, target, added, removed, previous, next, name, namespace, oldValue);
  };
  // A batch queues one notification after every record is in place, so the
  // observer receives the records of one parser step together. V8 runs a
  // microtask checkpoint when each call from Rust returns, so a batch keeps
  // the notification promise from being queued until the last record.
  (zipHost as unknown as { __zipBeginMutationBatch: unknown }).__zipBeginMutationBatch =
    function () {
      batching = true;
    };
  (zipHost as unknown as { __zipEndMutationBatch: unknown }).__zipEndMutationBatch = function () {
    batching = false;
    if (pendingNotifications) {
      pendingNotifications = false;
      queueNotification();
    }
  };

  (globalThis as unknown as { MutationObserver: unknown }).MutationObserver = MutationObserver;
  (globalThis as unknown as { MutationRecord: unknown }).MutationRecord = MutationRecord;
  (zipHost as unknown as { __zipHasObservers: unknown }).__zipHasObservers = false;
})();
