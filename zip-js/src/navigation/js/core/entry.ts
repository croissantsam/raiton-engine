import { host as zipHost } from 'zip:host';
import { INTERNAL, RECORDS, S } from './state';
import { copyState } from './url';
import type { NavCurrentEntryChangeInit, NavigationRecord } from './types';

export class NavigationHistoryEntry extends EventTarget {
  declare __zipOnDispose: ((event: Event) => void) | null;
  declare __zipDisposeHandler: ((event: Event) => void) | null;
  constructor(token: symbol) {
    if (token !== INTERNAL) {
      throw new TypeError('Illegal constructor');
    }
    super();
  }
  get url() {
    var record = recordOf(this);
    return entryURL(record);
  }
  get key() {
    var record = recordOf(this);
    return record.detached ? '' : record.key;
  }
  get id() {
    var record = recordOf(this);
    return record.detached ? '' : record.id;
  }
  get index() {
    var record = recordOf(this);
    return record.detached ? -1 : record.index;
  }
  get sameDocument() {
    var record = recordOf(this);
    return record.detached ? false : record.sameDocument !== false;
  }
  getState() {
    return copyState(recordOf(this).state);
  }
  dispose() {
    recordOf(this);
    return Promise.resolve(true);
  }
  get ondispose() {
    return this.__zipOnDispose || null;
  }
  set ondispose(value) {
    if (this.__zipDisposeHandler) {
      this.removeEventListener('dispose', this.__zipDisposeHandler);
    }
    this.__zipOnDispose = typeof value === 'function' ? value : null;
    this.__zipDisposeHandler = this.__zipOnDispose;
    if (this.__zipOnDispose) {
      this.addEventListener('dispose', this.__zipOnDispose);
    }
  }
}

Object.defineProperty(NavigationHistoryEntry.prototype, Symbol.toStringTag, {
  value: 'NavigationHistoryEntry',
  configurable: true,
});

export function recordOf(entry: unknown): NavigationRecord {
  var record = RECORDS.get(entry as object);
  if (record === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return record;
}

export function currentDocumentPolicy() {
  try {
    if (typeof zipHost.__zipReferrerPolicyOf === 'function') {
      return zipHost.__zipReferrerPolicyOf(globalThis.document) as string;
    }
    if (
      globalThis.document &&
      typeof (globalThis.document as unknown as { __zipReferrerPolicy?: unknown })
        .__zipReferrerPolicy === 'string' &&
      (globalThis.document as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy !==
        ''
    ) {
      return (globalThis.document as unknown as { __zipReferrerPolicy?: unknown })
        .__zipReferrerPolicy as string;
    }
  } catch (error) {}
  return '';
}

export function entryURL(record: NavigationRecord): string | null {
  if (record.detached) return '';
  if (
    record.referrerPolicy === 'no-referrer' &&
    record.documentId !== undefined &&
    record.documentId !== S.currentDocumentId
  ) {
    return null;
  }
  return record.url;
}

export function createEntry(
  url: unknown,
  key: unknown,
  id: unknown,
  state: unknown,
  sameDocument: boolean,
) {
  var entry = new NavigationHistoryEntry(INTERNAL);
  RECORDS.set(entry, {
    url: String(url),
    key: String(key),
    id: String(id),
    index: 0,
    state: copyState(state),
    sameDocument: sameDocument !== false,
    detached: false,
    scrollY: undefined,
    documentId: S.currentDocumentId,
    referrerPolicy: currentDocumentPolicy(),
  });
  return entry;
}

export class NavigationCurrentEntryChangeEvent extends Event {
  declare __navigationType: string | null;
  declare __from: unknown;
  constructor(type: string, eventInitDict: NavCurrentEntryChangeInit) {
    if (
      eventInitDict === undefined ||
      eventInitDict === null ||
      typeof eventInitDict !== 'object'
    ) {
      throw new TypeError('NavigationCurrentEntryChangeEventInit is required');
    }
    if (eventInitDict.from === undefined) {
      throw new TypeError('The from member is required');
    }
    var navigationType =
      eventInitDict.navigationType === undefined ? null : eventInitDict.navigationType;
    if (
      navigationType !== null &&
      navigationType !== 'push' &&
      navigationType !== 'replace' &&
      navigationType !== 'traverse' &&
      navigationType !== 'reload'
    ) {
      throw new TypeError('Invalid navigationType');
    }
    super(type, eventInitDict as EventInit);
    this.__navigationType = navigationType;
    this.__from = eventInitDict.from;
  }
  get navigationType() {
    return this.__navigationType;
  }
  get from() {
    return this.__from;
  }
}

Object.defineProperty(NavigationCurrentEntryChangeEvent.prototype, Symbol.toStringTag, {
  value: 'NavigationCurrentEntryChangeEvent',
  configurable: true,
});

export class NavigationActivation {
  declare __entry: NavigationHistoryEntry | null;
  declare __from: NavigationHistoryEntry | null;
  declare __navigationType: string | null;
  constructor(
    entry: NavigationHistoryEntry | null,
    from: NavigationHistoryEntry | null,
    navigationType: string | null,
  ) {
    this.__entry = entry;
    this.__from = from;
    this.__navigationType = navigationType;
  }
  get entry() {
    return this.__entry;
  }
  get from() {
    return this.__from;
  }
  get navigationType() {
    return this.__navigationType;
  }
}

Object.defineProperty(NavigationActivation.prototype, Symbol.toStringTag, {
  value: 'NavigationActivation',
  configurable: true,
});

export class NavigationDestination {
  declare __record: NavigationRecord;
  constructor(record: NavigationRecord) {
    this.__record = record;
  }
  get url() {
    return this.__record.url;
  }
  get key() {
    return this.__record.detached ? '' : this.__record.key;
  }
  get id() {
    return this.__record.detached ? '' : this.__record.id;
  }
  get index() {
    return this.__record.detached ? -1 : this.__record.index;
  }
  get sameDocument() {
    return this.__record.sameDocument !== false;
  }
  getState() {
    return copyState(this.__record.state);
  }
}

Object.defineProperty(NavigationDestination.prototype, Symbol.toStringTag, {
  value: 'NavigationDestination',
  configurable: true,
});
