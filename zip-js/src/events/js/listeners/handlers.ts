import { host as zipHost } from 'zip:host';
import { ensureSmilLazy } from '../../../shared/smil-lazy';
import { dispatchEvent, setContentHandler } from './dispatch';
import { getter } from './event-helpers';
import { nodePrototype } from './node-target';
import { documentTarget, realmGlobalOf, isActiveGlobal, keyOf, listFor } from './state';
import type { NodeLike, ListenerEntry, HandlerFn } from './types';
import { windowState } from '../../../shared/window-state';

export function contentHandler(target: unknown, type: string): HandlerFn | null {
  var name;
  if (type === 'beginEvent') name = 'onbegin';
  else if (type === 'endEvent') name = 'onend';
  else if (type === 'repeatEvent') name = 'onrepeat';
  else if (type === 'begin' || type === 'end' || type === 'repeat') return null;
  else name = 'on' + type;
  if (HANDLER_NAMES.indexOf(name) === -1) return null;
  if ((NO_HANDLER_LISTENER as Record<string, boolean>)[name] === true) return null;
  // A window forwards the handler attributes of its body and frameset, as
  // the HTML standard says; a script-set window handler is a listener.
  var targetRecord = target as NodeLike;
  if (targetRecord.nodeType !== 1) {
    var view = target as { window?: unknown; document?: { body?: NodeLike | null } };
    var body = view.document?.body;
    if (view.window !== target) return null;
    if (body && (body.localName === 'body' || body.localName === 'frameset')) {
      var bodyHandler = attributeHandler(body, name);
      if (bodyHandler !== null) return bodyHandler;
    }
    return recentAttributeHandler(name);
  }
  var map = HANDLERS.get(target as object);
  if (map !== undefined && map.get(name) !== undefined) return null;
  if (typeof targetRecord.getAttribute !== 'function') return null;
  return attributeHandler(target, name);
}

export var HANDLERS = new WeakMap<object, Map<string, unknown>>();
export var HANDLER_LISTENERS = new WeakMap<object, Map<string, ListenerEntry>>();
export var HANDLER_ATTRS = new Map<string, { element: unknown; value: unknown; fn: HandlerFn }>();
export var FORWARDED_TAGS: Record<string, boolean> = { body: true, frameset: true };
// `load` on an element is driven by the frame module, which calls `onload`
// itself; a second listener would run the handler twice.
export var NO_HANDLER_LISTENER: Record<string, boolean> = { onload: true };

export var HANDLER_NAMES = [
  'onabort',
  'onafterprint',
  'onanimationcancel',
  'onanimationend',
  'onanimationiteration',
  'onanimationstart',
  'onbegin',
  'onbeforeinput',
  'onbeforeprint',
  'onbeforeunload',
  'onblur',
  'onchange',
  'onclick',
  'oncontextmenu',
  'oncopy',
  'oncut',
  'ondblclick',
  'ondrag',
  'ondragend',
  'ondragstart',
  'ondrop',
  'ondragover',
  'onerror',
  'onfocus',
  'onhashchange',
  'oninput',
  'onkeydown',
  'onkeypress',
  'onkeyup',
  'onload',
  'onmessage',
  'onmousedown',
  'onmouseenter',
  'onmouseleave',
  'onmousemove',
  'onmouseout',
  'onmouseover',
  'onmouseup',
  'onoffline',
  'ononline',
  'onpagehide',
  'onpageshow',
  'onpaste',
  'onpointercancel',
  'onpointerdown',
  'onpointermove',
  'onpointerout',
  'onpointerover',
  'onpointerup',
  'onpopstate',
  'onreadystatechange',
  'onreset',
  'onresize',
  'onscroll',
  'onend',
  'onselect',
  'onstorage',
  'onrepeat',
  'onslotchange',
  'onsubmit',
  'ontoggle',
  'ontouchend',
  'ontouchmove',
  'ontouchstart',
  'ontransitioncancel',
  'ontransitionend',
  'ontransitionrun',
  'ontransitionstart',
  'onunload',
  'onvisibilitychange',
  'onwebkitanimationcancel',
  'onwebkitanimationend',
  'onwebkitanimationiteration',
  'onwebkitanimationstart',
  'onwebkittransitioncancel',
  'onwebkittransitionend',
  'onwebkittransitionrun',
  'onwebkittransitionstart',
  'onwheel',
  'oncancel',
  'onclose',
  'onbeforetoggle',
  'oncommand',
  'onsecuritypolicyviolation',
  // The Web Audio handler attributes: a scheduled source, a context that
  // changed state, an offline render that finished and a worklet processor
  // that failed.
  'onended',
  'onstatechange',
  'oncomplete',
  'onprocessorerror',
  'onsinkchange',
  'onplay',
  'onplaying',
  'onpause',
  'onloadeddata',
  'oncanplay',
  'ontimeupdate',
  'onvolumechange',
  'onseeking',
  'onseeked',
  'onwaiting',
  'onstalled',
  'onemptied',
  'onloadstart',
  'ondurationchange',
  'onratechange',
  'onprogress',
  'onabort',
  'onsuspend',
  'oncanplaythrough',
  'onloadedmetadata',
];

export var WINDOW_HANDLERS = new Map<string, unknown>();
export function handlerMap(target: unknown) {
  if (target === globalThis) return WINDOW_HANDLERS;
  var map = HANDLERS.get(target as object);
  if (map === undefined) {
    map = new Map();
    HANDLERS.set(target as object, map);
  }
  return map;
}

// The body and frameset elements a script created, newest last. A window
// handler reads the content attribute of one of them, as the HTML standard
// forwards the handlers of those two elements to the window.
export var RECENT_FORWARD: unknown[] = [];

export function noteForwarding(element: unknown) {
  if (element === null || typeof element !== 'object') return;
  var elementRecord = element as NodeLike;
  if (typeof elementRecord.localName !== 'string') return;
  if (FORWARDED_TAGS[elementRecord.localName] !== true) return;
  RECENT_FORWARD.push(element);
  if (RECENT_FORWARD.length > 8) RECENT_FORWARD.shift();
}

export function recentAttributeHandler(name: string) {
  for (var index = RECENT_FORWARD.length - 1; index >= 0; index -= 1) {
    var fn = attributeHandler(RECENT_FORWARD[index]!, name);
    if (fn !== null) return fn;
  }
  return null;
}

// A body or a frameset forwards its event handlers to the window.
export function forwards(target: unknown) {
  if (target === null || typeof target !== 'object') return false;
  var targetRecord = target as NodeLike;
  return (
    typeof targetRecord.localName === 'string' && FORWARDED_TAGS[targetRecord.localName] === true
  );
}

// The function a content attribute names. It is rebuilt from its text, so a
// later change of the attribute gives another function.
export function compiledHandler(source: unknown, name: string, element: unknown): HandlerFn {
  var fn: HandlerFn;
  var allowed = true;
  if (
    element !== null &&
    element !== undefined &&
    (element as NodeLike).nodeType === 1 &&
    typeof zipHost.__zipCSPHandlerAllowed === 'function'
  ) {
    try {
      allowed =
        zipHost.__zipCSPHandlerAllowed(
          element,
          name,
          typeof source === 'string' ? source : String(source),
        ) !== false;
    } catch (error) {
      allowed = true;
    }
  }
  if (!allowed) {
    fn = function () {};
  } else {
    try {
      var trusted = windowState(globalThis)['evalTrusted'];
      if (typeof trusted === 'function') {
        fn = trusted('(function(event){' + String(source) + '\n})') as HandlerFn;
      } else {
        fn = new Function('event', String(source)) as HandlerFn;
      }
    } catch (error) {
      fn = function () {};
    }
  }
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  ATTRIBUTE_HANDLERS.add(fn);
  return fn;
}

// The handler a body or frameset element reflects from its content
// attribute, or null. The window shares it, so both read the same function.
export function attributeHandler(element: unknown, name: string): HandlerFn | null {
  var value = (element as { getAttribute: (name: string) => string | null }).getAttribute(name);
  if (value === null) return null;
  var known = HANDLER_ATTRS.get(name);
  if (known === undefined || known.element !== element || known.value !== value) {
    known = { element: element, value: value, fn: compiledHandler(value, name, element) };
    HANDLER_ATTRS.set(name, known);
  }
  return known.fn;
}

export function ensureHandlerListener(target: unknown, name: string): ListenerEntry | undefined {
  if (name === 'onbegin' || name === 'onend' || name === 'onrepeat') ensureSmilLazy();
  var known = HANDLER_LISTENERS.get(target as object);
  if (known === undefined) {
    known = new Map();
    HANDLER_LISTENERS.set(target as object, known);
  }
  if (known.has(name)) return known.get(name);
  var type =
    name === 'onbegin'
      ? 'beginEvent'
      : name === 'onend'
        ? 'endEvent'
        : name === 'onrepeat'
          ? 'repeatEvent'
          : LEGACY_HANDLER_TYPES[name] !== undefined
            ? LEGACY_HANDLER_TYPES[name]!
            : name.slice(2);
  var entry: ListenerEntry & {
    callback: (event: { message?: unknown; error?: unknown } | null) => void;
  } = {
    capture: false,
    once: false,
    passive: false,
    removed: false,
    callback: function (this: unknown, event) {
      var map = handlerMap(target);
      var fn = map === undefined ? null : map.get(name);
      var targetRecord = target as NodeLike;
      if (
        typeof fn === 'function' &&
        targetRecord.nodeType === 1 &&
        ATTRIBUTE_HANDLERS.has(fn) &&
        (target as { getAttribute: (name: string) => string | null }).getAttribute(name) === null
      ) {
        fn = null;
      }
      if (typeof fn !== 'function') return;
      // The callback belongs to the realm of the current handler function,
      // which may have been replaced since the listener was added.
      var realm = realmGlobalOf(fn);
      entry.realm = realm;
      if (!isActiveGlobal(realm)) return;
      // `onerror` takes the message and the error, not the event object, as
      // the HTML standard has it.
      if (
        name === 'onerror' &&
        event !== null &&
        typeof event === 'object' &&
        event.message !== undefined
      ) {
        var errorEvent = event as {
          message?: unknown;
          filename?: unknown;
          lineno?: unknown;
          colno?: unknown;
          error?: unknown;
        };
        var handlerOutcome = fn.call(
          this,
          String(errorEvent.message),
          errorEvent.filename === undefined ? '' : String(errorEvent.filename),
          Number(errorEvent.lineno) || 0,
          Number(errorEvent.colno) || 0,
          errorEvent.error,
        );
        if (
          handlerOutcome === true &&
          event !== null &&
          typeof event === 'object' &&
          typeof (event as { preventDefault?: unknown }).preventDefault === 'function'
        ) {
          (event as { preventDefault: () => void }).preventDefault();
        }
        return;
      }
      var result = fn.call(this, event);
      // A `beforeunload` handler that returns a value has it coerced to a
      // string while `window.event` still names the event, as the HTML
      // standard's prompt to unload does.
      if (name === 'onbeforeunload' && result !== null && result !== undefined) {
        try {
          String(result);
        } catch (ignored) {}
      }
    },
  };
  known.set(name, entry);
  listFor(keyOf(target), type, true)!.push(entry);
  return entry;
}

export function canonicalHandlerTarget(value: unknown) {
  if (
    value === null ||
    value === undefined ||
    typeof value !== 'object' ||
    (value as NodeLike).nodeType !== undefined
  )
    return value;
  try {
    var canonical = windowState(value)['canonicalWindow'];
    if (canonical !== undefined && canonical !== null) return canonical;
  } catch (error) {}
  return value;
}

export var ATTRIBUTE_HANDLERS = new WeakSet<object>();
var LEGACY_HANDLER_TYPES: Record<string, string> = {
  onwebkitanimationstart: 'webkitAnimationStart',
  onwebkitanimationiteration: 'webkitAnimationIteration',
  onwebkitanimationend: 'webkitAnimationEnd',
  onwebkitanimationcancel: 'webkitAnimationCancel',
  onwebkittransitionrun: 'webkitTransitionRun',
  onwebkittransitionstart: 'webkitTransitionStart',
  onwebkittransitionend: 'webkitTransitionEnd',
  onwebkittransitioncancel: 'webkitTransitionCancel',
};

export function installHandler(proto: unknown, name: string) {
  var globalWindow = proto === globalThis;
  // The event handler attributes are `[LegacyLenientThis]`: a call on a
  // primitive receiver reads null and ignores a write.
  function invalidReceiver(value: unknown): boolean {
    return (
      value === null ||
      value === undefined ||
      (typeof value !== 'object' && typeof value !== 'function')
    );
  }
  Object.defineProperty(proto, name, {
    configurable: true,
    enumerable: true,
    get: function () {
      if (invalidReceiver(this)) return null;
      // A null slot does not hide a content attribute: the attribute is the
      // handler until a script sets one on the window.
      var forwarding = forwards(this);
      var target = canonicalHandlerTarget(forwarding ? globalThis : this);
      var known = (globalWindow ? WINDOW_HANDLERS : handlerMap(target)).get(name);
      if (known !== undefined && known !== null) {
        var knownTarget = target as NodeLike;
        if (
          knownTarget.nodeType === 1 &&
          ATTRIBUTE_HANDLERS.has(known as object) &&
          (target as { getAttribute: (name: string) => string | null }).getAttribute(name) === null
        ) {
          return null;
        }
        return known;
      }
      if (forwarding) return reflectedOrRecent(this, name);
      if (target === globalThis) {
        var recent = recentAttributeHandler(name);
        if (recent !== null) return recent;
        var activeDocument = globalThis.document;
        var body = activeDocument && activeDocument.body;
        if (body && (body.localName === 'body' || body.localName === 'frameset')) {
          return attributeHandler(body, name);
        }
        return null;
      }
      if ((target as NodeLike).nodeType === 1) return attributeHandler(target, name);
      return null;
    },
    set: function (this: unknown, value: unknown) {
      if (invalidReceiver(this)) return;
      var target = canonicalHandlerTarget(forwards(this) ? globalThis : this);
      var fn = typeof value === 'function' ? value : null;
      (globalWindow ? WINDOW_HANDLERS : handlerMap(target)).set(name, fn);
      // An element's `load` listener is driven by the frame module, except
      // on a non-element event target such as `XMLHttpRequest`.
      var drivenByFrame =
        NO_HANDLER_LISTENER[name] === true &&
        (globalWindow || target === globalThis || (target as NodeLike).nodeType === 1);
      if (fn !== null && !drivenByFrame) {
        var entry = ensureHandlerListener(target, name);
        if (entry !== undefined) {
          entry.realm = realmGlobalOf(fn);
        }
      }
      if (name === 'onbegin' || name === 'onend' || name === 'onrepeat') {
        ensureSmilLazy();
      }
      if (typeof zipHost.__zipSmilScheduleFor === 'function') {
        try {
          zipHost.__zipSmilScheduleFor(target);
        } catch (ignored) {}
      }
    },
  });
}

// The element getter reads its own content attribute, and it remembers the
// element so the window reads the same function.
export function reflectedOrRecent(element: unknown, name: string): HandlerFn | null {
  return attributeHandler(element, name);
}

// Every created body or frameset is noted, so a window handler can find the
// content attribute a test just set on a detached element.
if (documentTarget !== undefined && documentTarget !== null) {
  var createElementKnown = documentTarget.createElement;
  if (typeof createElementKnown === 'function') {
    Object.defineProperty(documentTarget, 'createElement', {
      value: function (this: object) {
        var element = (createElementKnown as (...args: unknown[]) => unknown).apply(
          this,
          arguments as unknown as unknown[],
        );
        noteForwarding(element);
        return element;
      },
      writable: true,
      configurable: true,
    });
  }
}

Object.defineProperty(windowState(globalThis), 'canonicalWindow', {
  get: function () {
    return globalThis;
  },
  configurable: true,
});

// A parsed element keeps the element prototype, and only an element a
// creator made gets its interface prototype, so the handlers go on both.
export var elementPrototype =
  (zipHost.__zipPrototypes as unknown as { element?: unknown } | undefined) &&
  (zipHost.__zipPrototypes as unknown as { element?: unknown }).element;

// A content attribute such as `onclick` is a handler as soon as it is
// written, not only when a script reads the property: the attribute methods
// note the name, and the listener exists before the event is dispatched.
export function noteContentHandler(target: unknown, name: unknown, value: unknown) {
  if (target === null || target === undefined || (target as NodeLike).nodeType !== 1) return;
  var lowered = String(name).toLowerCase();
  if (HANDLER_NAMES.indexOf(lowered) === -1) return;
  if (NO_HANDLER_LISTENER[lowered] === true) return;
  if (value === undefined || value === null) {
    var map = HANDLERS.get(target as object);
    if (map !== undefined) {
      map.delete(lowered);
    }
    return;
  }
  handlerMap(target).set(lowered, compiledHandler(String(value), lowered, target));
  ensureHandlerListener(target, lowered);
}

// The attribute methods are own properties of every node object, not members
// of a prototype, so the write calls this hook from its one home in Rust: the
// handler of a content attribute exists before the event is dispatched.
zipHost.__zipNoteContentHandler = function (name, value) {
  noteContentHandler(this, name, value);
};
export var SVG_ELEMENT_HANDLERS: Record<string, boolean> = {
  oncopy: true,
  oncut: true,
  onpaste: true,
  oncontextmenu: true,
};
HANDLER_NAMES.forEach(function (name) {
  if (name === 'onfocusreset') return;
  if (SVG_ELEMENT_HANDLERS[name] === true) {
    var svg = globalThis.SVGElement;
    if (svg !== undefined && svg.prototype !== undefined) {
      installHandler(svg.prototype, name);
    }
    var htmlOnly = globalThis.HTMLElement;
    if (htmlOnly !== undefined && htmlOnly.prototype !== undefined) {
      installHandler(htmlOnly.prototype, name);
    }
    var mathOnly = globalThis.MathMLElement;
    if (mathOnly !== undefined && mathOnly.prototype !== undefined) {
      installHandler(mathOnly.prototype, name);
    }
    installHandler(globalThis, name);
    return;
  }
  if (nodePrototype !== undefined && nodePrototype !== null) {
    installHandler(nodePrototype, name);
  }
  if (elementPrototype !== undefined && elementPrototype !== null) {
    installHandler(elementPrototype, name);
    var html = globalThis.HTMLElement;
    if (html !== undefined && html.prototype !== undefined && html.prototype !== elementPrototype) {
      installHandler(html.prototype, name);
    }
  }
  installHandler(globalThis, name);
});
// `onfocusreset` is a Document-only handler IDL attribute: it stays off
// Node, Element and window.
var documentPrototype = (globalThis as { Document?: { prototype?: unknown } }).Document?.prototype;
if (documentPrototype === undefined || documentPrototype === null) {
  if (documentTarget !== undefined && documentTarget !== null) {
    documentPrototype = Object.getPrototypeOf(documentTarget) as unknown;
  }
}
if (documentPrototype !== undefined && documentPrototype !== null) {
  installHandler(documentPrototype, 'onfocusreset');
}
var xmlDocumentPrototype = (globalThis as { XMLDocument?: { prototype?: unknown } }).XMLDocument
  ?.prototype;
if (xmlDocumentPrototype !== undefined && xmlDocumentPrototype !== null) {
  installHandler(xmlDocumentPrototype, 'onfocusreset');
}

// `XMLHttpRequest` has its own event handler attributes. They are event
// listeners of the request, so a handler set with `xhr.onload` runs through
// `dispatchEvent` in registration order.
export var xhrProto = globalThis.XMLHttpRequest && globalThis.XMLHttpRequest.prototype;
if (xhrProto !== undefined && xhrProto !== null) {
  [
    'onloadstart',
    'onprogress',
    'onabort',
    'onerror',
    'onload',
    'ontimeout',
    'onloadend',
    'onreadystatechange',
  ].forEach(function (name) {
    installHandler(xhrProto, name);
  });
}
if (typeof zipHost.__zipSmilTrackListeners === 'function') {
  zipHost.__zipSmilTrackListeners();
}
if (typeof zipHost.__zipDefineSvgDeferredInterfaces === 'function') {
  zipHost.__zipDefineSvgDeferredInterfaces();
}

setContentHandler(contentHandler);
