// State, caches and public operations of the SVG list bindings.

import { host as zipHost } from 'zip:host';
import type { ListItem, ListState } from './list-types';
import { throwIndex, throwReadOnly, toIndex } from './list-grammar';
import { KINDS } from './list-kinds';

export var LIST_STATE = new WeakMap<object, ListState>();
export var ATTACHED = new WeakMap<object, ListState>();
export var REGISTRY = new WeakMap<object, Record<string, ListItem[]>>();
export var CACHE = new WeakMap<object, Record<string, unknown>>();

export function listState(list: unknown): ListState {
  var state = LIST_STATE.get(list as object);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state;
}

export function register(state: ListState): void {
  if (!state.element || state.registered) return;
  var map = REGISTRY.get(state.element);
  if (map === undefined) {
    map = Object.create(null) as Record<string, ListItem[]>;
    REGISTRY.set(state.element, map);
  }
  var key = (state.attr as string).toLowerCase();
  if (map[key] === undefined) map[key] = [];
  map[key]!.push(state.object as unknown as ListItem);
  state.registered = true;
}

export function bindItem(state: ListState, item: ListItem): void {
  var kind = KINDS[state.kind]!;
  var guard = state.readonly ? throwReadOnly : null;
  var changed = state.readonly
    ? null
    : function () {
        itemChanged(state, item);
      };
  kind.bind!(item, guard, changed);
  if (
    state.kind === 'length' &&
    state.element &&
    typeof zipHost.__zipSvgLengthSetContext === 'function'
  ) {
    zipHost.__zipSvgLengthSetContext(item, state.element, state.attr);
  }
  ATTACHED.set(item as unknown as object, state);
}

export function detachItem(state: ListState, item: ListItem): void {
  if (state.kind === 'string') return;
  KINDS[state.kind]!.bind!(item, null, null);
  ATTACHED.delete(item as unknown as object);
}

export function serialize(state: ListState): string {
  if (state.kind === 'string') return state.items.join(' ');
  var kind = KINDS[state.kind]!;
  return state.items.map(kind.format!).join(' ');
}

export function writeList(state: ListState): void {
  if (!state.element) return;
  var text = serialize(state);
  state.lastRaw = text;
  state.element.setAttribute(state.attr as string, text);
}

export function itemChanged(state: ListState, item: ListItem): void {
  writeList(state);
}

export function syncIndices(state: ListState): void {
  var list = state.object;
  var count = state.items.length;
  for (var old = state.indexCount - 1; old >= count; old--) {
    Reflect.deleteProperty(list, String(old));
  }
  for (var index = 0; index < count; index++) {
    if (Object.prototype.hasOwnProperty.call(list, String(index))) continue;
    (function (slot: number) {
      Object.defineProperty(list, String(slot), {
        configurable: true,
        enumerable: true,
        get: function () {
          return publicGetItem(state.object, slot);
        },
        set: function (value: unknown) {
          publicReplaceItem(state.object, value, slot);
        },
      });
    })(index);
  }
  state.indexCount = count;
}

export function synchronize(state: ListState): void {
  if (!state.element) return;
  var raw: string | null = null;
  if (state.readonly && typeof zipHost.__zipSvgAnimatedValue === 'function') {
    try {
      var animated = zipHost.__zipSvgAnimatedValue(state.element, state.attr);
      if (animated !== null && animated !== undefined) raw = String(animated);
    } catch (error) {}
  }
  if (raw === null) raw = state.element.getAttribute(state.attr as string);
  if (raw === state.lastRaw) return;
  state.lastRaw = raw;
  var parsed = KINDS[state.kind]!.parse(raw, state.attr as string);
  if (state.kind === 'string') {
    state.items = parsed as ListItem[];
    syncIndices(state);
    return;
  }
  var items = state.items;
  var oldCount = items.length;
  var newCount = parsed.length;
  var shared = Math.min(oldCount, newCount);
  for (var index = 0; index < shared; index++) {
    KINDS[state.kind]!.write!(items[index]!, parsed[index]);
  }
  if (newCount < oldCount) {
    for (var removed = newCount; removed < oldCount; removed++) {
      detachItem(state, items[removed]!);
    }
    items.length = newCount;
  } else if (newCount > oldCount) {
    for (var added = oldCount; added < newCount; added++) {
      var item = KINDS[state.kind]!.make!(parsed[added]);
      bindItem(state, item);
      items.push(item);
    }
  }
  syncIndices(state);
}

export function makeList(
  kind: string,
  prototype: object,
  element: unknown,
  attr: unknown,
  readonly: unknown,
): object {
  var list = Object.create(prototype) as Record<string, unknown>;
  var state: ListState = {
    kind: kind,
    object: list,
    element: (element as Element | null | undefined) || null,
    attr: (attr as string | null | undefined) || null,
    readonly: !!readonly,
    lastRaw: undefined,
    items: [],
    indexCount: 0,
    registered: false,
  };
  LIST_STATE.set(list, state);
  register(state);
  synchronize(state);
  return list;
}

export function syncList(list: unknown): void {
  var state = LIST_STATE.get(list as object);
  if (state !== undefined) synchronize(state);
}

// ----- Argument conversion and list operations -------------------------

export function convertItem(state: ListState, value: unknown): ListItem {
  var kind = KINDS[state.kind]!;
  if (state.kind === 'string') return String(value) as unknown as ListItem;
  var constructor = kind.constructor!();
  if (!(value instanceof constructor)) {
    throw new TypeError('The value is not an item of this list.');
  }
  return value as ListItem;
}

export function prepareItem(state: ListState, value: unknown): ListItem {
  var item = convertItem(state, value);
  if (state.kind === 'string') return item;
  if (ATTACHED.has(item as unknown as object)) return KINDS[state.kind]!.clone!(item);
  return item;
}

export function publicGetItem(list: unknown, rawIndex: unknown): ListItem | undefined {
  var state = listState(list);
  synchronize(state);
  var index = toIndex(rawIndex);
  if (index < 0 || index >= state.items.length) throwIndex();
  return state.items[index];
}
export function publicClear(list: unknown): void {
  var state = listState(list);
  synchronize(state);
  if (state.readonly) throwReadOnly();
  for (var index = 0; index < state.items.length; index++) {
    detachItem(state, state.items[index]!);
  }
  state.items = [];
  syncIndices(state);
  writeList(state);
}
export function publicInitialize(list: unknown, value: unknown): ListItem {
  var state = listState(list);
  synchronize(state);
  if (state.readonly) throwReadOnly();
  if (arguments.length < 2) throw new TypeError('initialize needs 1 argument.');
  var item = prepareItem(state, value);
  for (var index = 0; index < state.items.length; index++) {
    detachItem(state, state.items[index]!);
  }
  state.items = [item];
  if (state.kind !== 'string') bindItem(state, item);
  syncIndices(state);
  writeList(state);
  return item;
}
export function publicInsertItemBefore(list: unknown, value: unknown, rawIndex: unknown): ListItem {
  var state = listState(list);
  synchronize(state);
  if (state.readonly) throwReadOnly();
  if (arguments.length < 2) throw new TypeError('insertItemBefore needs 1 argument.');
  var item = prepareItem(state, value);
  var index = toIndex(arguments.length >= 3 ? rawIndex : 0);
  if (index < 0) index = 0;
  if (index > state.items.length) index = state.items.length;
  if (state.kind !== 'string') bindItem(state, item);
  state.items.splice(index, 0, item);
  syncIndices(state);
  writeList(state);
  return item;
}
export function publicReplaceItem(list: unknown, value: unknown, rawIndex: unknown): ListItem {
  var state = listState(list);
  synchronize(state);
  if (state.readonly) throwReadOnly();
  if (arguments.length < 2) throw new TypeError('replaceItem needs 1 argument.');
  var item = prepareItem(state, value);
  var index = toIndex(arguments.length >= 3 ? rawIndex : 0);
  if (index < 0 || index >= state.items.length) throwIndex();
  var old = state.items[index]!;
  if (old !== item) detachItem(state, old);
  if (state.kind !== 'string') bindItem(state, item);
  state.items[index] = item;
  syncIndices(state);
  writeList(state);
  return item;
}
export function publicRemoveItem(list: unknown, rawIndex: unknown): ListItem | undefined {
  var state = listState(list);
  synchronize(state);
  if (state.readonly) throwReadOnly();
  var index = toIndex(arguments.length >= 2 ? rawIndex : 0);
  if (index < 0 || index >= state.items.length) throwIndex();
  var removed = state.items.splice(index, 1)[0];
  detachItem(state, removed!);
  syncIndices(state);
  writeList(state);
  return removed;
}
export function publicAppendItem(list: unknown, value: unknown): ListItem {
  var state = listState(list);
  synchronize(state);
  if (state.readonly) throwReadOnly();
  if (arguments.length < 2) throw new TypeError('appendItem needs 1 argument.');
  var item = prepareItem(state, value);
  if (state.kind !== 'string') bindItem(state, item);
  state.items.push(item);
  syncIndices(state);
  writeList(state);
  return item;
}
export function publicConsolidate(list: unknown): ListItem | null {
  var state = listState(list);
  synchronize(state);
  if (state.readonly) throwReadOnly();
  if (state.kind !== 'transform') return null;
  if (state.items.length === 0) return null;
  var matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  for (var index = 0; index < state.items.length; index++) {
    var raw = zipHost.__zipSvgTransformRead(state.items[index]!) as {
      a: number;
      b: number;
      c: number;
      d: number;
      e: number;
      f: number;
    };
    matrix = {
      a: matrix.a * raw.a + matrix.c * raw.b,
      b: matrix.b * raw.a + matrix.d * raw.b,
      c: matrix.a * raw.c + matrix.c * raw.d,
      d: matrix.b * raw.c + matrix.d * raw.d,
      e: matrix.a * raw.e + matrix.c * raw.f + matrix.e,
      f: matrix.b * raw.e + matrix.d * raw.f + matrix.f,
    };
  }
  for (var old = 0; old < state.items.length; old++) {
    detachItem(state, state.items[old]!);
  }
  var item = KINDS['transform']!.make!({
    type: 1,
    angle: 0,
    a: matrix.a,
    b: matrix.b,
    c: matrix.c,
    d: matrix.d,
    e: matrix.e,
    f: matrix.f,
  });
  bindItem(state, item);
  state.items = [item];
  syncIndices(state);
  writeList(state);
  return item;
}
export function cacheFor(object: unknown, key: string, make: () => unknown): unknown {
  var map = CACHE.get(object as object);
  if (map === undefined) {
    map = Object.create(null) as Record<string, unknown>;
    CACHE.set(object as object, map);
  }
  if (map[key] === undefined) map[key] = make();
  return map[key];
}
