import { host as zipHost } from 'zip:host';
export function plainGet(element: Element, name: string): string | null {
  if (zipHost.__zipGetAttributeNS !== undefined) {
    return zipHost.__zipGetAttributeNS(element, '', name) as string | null;
  }
  return element.getAttribute(name);
}

export function plainHas(element: Element, name: string): boolean {
  return plainGet(element, name) !== null;
}

export var ELEMENT = (zipHost.__zipPrototypes as unknown as { element: Record<string, unknown> })
  .element;

export var NODE = (zipHost.__zipPrototypes as unknown as { node: Record<string, unknown> }).node;

export var FRAGMENT = (zipHost.__zipPrototypes as unknown as { fragment: Record<string, unknown> })
  .fragment;

export var TREE = NODE;

export var DOCUMENTS = new WeakMap();

export var WINDOWS = new WeakMap();

// The root of the document of a frame, so a script runs in its own realm.
export var ROOTS = new WeakMap();

// The frame that built a document, so `document.defaultView` reaches the
// window of the frame before anything else reads `contentWindow`.
export var FRAMES_OF = new WeakMap();

export var SOURCES = new WeakMap();

// The source a frame navigated to without a change of its attributes. An
// `object` navigates its browsing context to a new document, but its `data`
// attribute keeps the address it started with.
export var NAVIGATED_SOURCES = new WeakMap();

export var FIRED = new WeakMap();

export var PENDING = new WeakMap();

export var SCRIPTED_SCRIPTS = new WeakSet();

// Frames whose DOM insertion is done but whose insertion steps have not
// run yet. A batch insertion of several iframes marks all of them first.
export var INSERTING = new WeakSet();

// Frames that were connected before a tree write moved them, so the write
// reloads them as a browser does.
export var MOVED = new WeakSet();

// Frames that a `location` write is navigating, whose load is a task.
export var NAVIGATING = new WeakSet();

export var SRCDOC_BLOCKED = new WeakSet();

export var SUBMISSIONS = new WeakMap();

export var FRAME_HISTORY = new WeakMap();

export var BLOCKED_WINDOWS = new WeakMap();

// The page helpers a frame document may call. A frame realm is separate, so
// the timers of the page are copied into it, and they run on its queue.
export var TIMERS: string[] = [
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'queueMicrotask',
];

// One `load` per source. A handler that already exists runs at once; without
// one the event waits for a microtask, so a handler that the test sets right
// after the insertion still sees it. A frame that leaves the document before
// the microtask fires nothing, and fires when it comes back.
// The number of `load` handlers that are running now.
export var FIRING = 0;

export function addFiring(delta: number): void {
  FIRING += delta;
}
