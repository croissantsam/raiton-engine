import { host as zipHost } from 'zip:host';
import { windowState } from '../../../../shared/window-state';
import { Document } from './document-class';

// The document side of the Private State Token API: `hasPrivateToken` and
// `hasRedemptionRecord`. The engine stores no token or redemption record, so
// an active document resolves `false`. A document with no active browsing
// context rejects with `InvalidStateError` from its own realm.

interface TokenWindow {
  DOMException?: new (message?: string, name?: string) => unknown;
  frameElement?: { isConnected?: boolean } | null;
  parent?: unknown;
}

function viewOf(document_: object): TokenWindow | null {
  try {
    var view = (document_ as { defaultView?: unknown }).defaultView;
    if (view !== null && view !== undefined && typeof view === 'object') {
      return view as TokenWindow;
    }
  } catch (error) {}
  return null;
}

// A document is fully active while its window and every ancestor window are
// active and every frame element is connected.
function isFullyActive(document_: object): boolean {
  var view = viewOf(document_);
  if (view === null) return false;
  var current: unknown = view;
  for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
    var record = current as TokenWindow;
    try {
      if (windowState(current)['frameActive'] === false) return false;
    } catch (error) {}
    var frame = record.frameElement;
    if (
      frame !== null &&
      frame !== undefined &&
      typeof frame.isConnected === 'boolean' &&
      frame.isConnected === false
    ) {
      return false;
    }
    var parent = record.parent;
    if (parent === null || parent === undefined || parent === current) break;
    current = parent;
  }
  return true;
}

function realmOf(document_: object): Record<string, unknown> {
  var view = viewOf(document_);
  if (view !== null) return view as unknown as Record<string, unknown>;
  var host = zipHost as unknown as { __zipRealmGlobalOf?: (value: unknown) => unknown };
  if (typeof host.__zipRealmGlobalOf === 'function') {
    try {
      var realm = host.__zipRealmGlobalOf(document_);
      if (realm !== null && realm !== undefined && typeof realm === 'object') {
        return realm as Record<string, unknown>;
      }
    } catch (error) {}
  }
  return globalThis as unknown as Record<string, unknown>;
}

function invalidState(document_: object): unknown {
  var realm = realmOf(document_);
  var Builder = realm['DOMException'];
  if (typeof Builder === 'function') {
    return new (Builder as new (message: string, name: string) => unknown)(
      'The document is not fully active.',
      'InvalidStateError',
    );
  }
  return new DOMException('The document is not fully active.', 'InvalidStateError');
}

function tokenQuery(this: unknown, issuer: unknown): Promise<boolean> {
  if (
    this === null ||
    typeof this !== 'object' ||
    (this as { nodeType?: unknown }).nodeType !== 9
  ) {
    return Promise.reject(new TypeError('Illegal invocation'));
  }
  try {
    void String(issuer);
  } catch (error) {
    return Promise.reject(error);
  }
  if (!isFullyActive(this)) {
    return Promise.reject(invalidState(this));
  }
  return Promise.resolve(false);
}

export function installPrivateToken(): void {
  Object.defineProperty(Document.prototype, 'hasPrivateToken', {
    value: function hasPrivateToken(this: unknown, issuer: unknown): Promise<boolean> {
      return tokenQuery.call(this, issuer);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'hasRedemptionRecord', {
    value: function hasRedemptionRecord(this: unknown, issuer: unknown): Promise<boolean> {
      return tokenQuery.call(this, issuer);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
