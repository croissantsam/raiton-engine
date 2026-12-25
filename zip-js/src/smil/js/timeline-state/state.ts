import { host as zipHost } from 'zip:host';
import type {
  AnimationHelpers,
  AnimationRuntime,
  RootState,
  SmilElement,
  TimelineMap,
} from './types';

export var SVG_NS = 'http://www.w3.org/2000/svg';
export var XLINK_NS = 'http://www.w3.org/1999/xlink';
export var H = zipHost.__zipAnimationHelpers as unknown as AnimationHelpers;

// A node wrapper may be collected between two script tasks, so the state
// of an animation lives by the stable node number, not by the wrapper.
export function stateKey(value: unknown): string {
  if (value !== null && typeof value === 'object') {
    var id = (value as { __node?: unknown }).__node;
    if (typeof id === 'number') return 'n' + id;
  }
  return value as string;
}
export var ROOT_STATE = new Map<string, RootState>();
export var RUNTIME = new Map<string, AnimationRuntime>();
export var NEXT_TICK = new Map<string, number>();
export var WATCHED = new Set<string>();
export var TIMELINE_CACHE = new Map<string, { time: number; version: number; map: TimelineMap }>();
export var TIMELINE_VERSION = 0;
export function bumpTimeline() {
  TIMELINE_VERSION++;
}
export var PREVIOUS = zipHost.__zipSvgAnimatedValue as unknown as (...args: unknown[]) => unknown;

export function now() {
  return Date.now();
}

export function isElement(value: unknown): value is SmilElement {
  return (
    value !== null &&
    value !== undefined &&
    typeof value === 'object' &&
    (value as { nodeType?: number }).nodeType === 1
  );
}

var FIRST_SVG = new WeakMap<object, { revision: number; root: Element | null }>();

// A node outside any SVG asks for the first SVG of its document, so SMIL
// times reach its computed style. The answer is cached by DOM revision.
function firstSvg(document_: Document): Element | null {
  var revisionHook = (zipHost as unknown as { __zipDocumentRevision?: () => number })
    .__zipDocumentRevision;
  var revision = typeof revisionHook === 'function' ? revisionHook() : -1;
  var cached = revision !== -1 ? FIRST_SVG.get(document_ as object) : undefined;
  if (cached !== undefined && cached.revision === revision) return cached.root;
  var root = document_.querySelector('svg') as Element | null;
  if (revision !== -1) FIRST_SVG.set(document_ as object, { revision: revision, root: root });
  return root;
}

export function svgRootFor(node: Node | null): Element | null {
  var current: Node | null = node;
  var found: SmilElement | null = null;
  while (current && current.nodeType === 1) {
    if (
      (current as SmilElement).namespaceURI === SVG_NS &&
      (current as SmilElement).localName === 'svg'
    ) {
      found = current as SmilElement;
    }
    current = current.parentNode;
  }
  if (found !== null) return found;
  var document_ = (node && node.ownerDocument) || globalThis.document;
  if (document_ && typeof document_.querySelector === 'function') {
    return firstSvg(document_);
  }
  return null;
}

export function stateOf(root: Element): RootState {
  var key = stateKey(root);
  var state = ROOT_STATE.get(key);
  if (state === undefined) {
    state = { paused: false, time: 0, baseTime: 0, baseReal: now(), lastCheck: -0.000001 };
    ROOT_STATE.set(key, state);
  }
  return state;
}

export function currentTime(root: Element): number {
  var state = stateOf(root);
  if (state.paused) return state.time;
  return state.baseTime + (now() - state.baseReal) / 1000;
}

export function runtimeOf(animation: SmilElement): AnimationRuntime {
  var key = stateKey(animation);
  var runtime = RUNTIME.get(key);
  if (runtime === undefined) {
    runtime = {
      begins: [],
      ends: [],
      states: Object.create(null) as Record<string, boolean | undefined>,
    };
    RUNTIME.set(key, runtime);
  }
  return runtime;
}

export function unescapeId(id: unknown): string {
  return String(id).replace(/\\(.)/g, '$1');
}
