import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { built, documentOf, immediate, windowOf } from './frames';
import { frameIsCrossOrigin } from './lifecycle';
import { schedule } from './refresh';
import {
  BLOCKED_WINDOWS,
  ELEMENT,
  FRAGMENT,
  FRAMES_OF,
  INSERTING,
  NAVIGATED_SOURCES,
  NAVIGATING,
  SRCDOC_BLOCKED,
  WINDOWS,
  plainGet,
} from './state';
import { isFrame, wrapTree } from './tree';
import type { FrameElement, FrameWindow } from './types';

export function hasBrowsingContext(frame: FrameElement): boolean {
  var owner = frame.ownerDocument;
  return (
    owner !== null &&
    owner !== undefined &&
    owner.defaultView !== null &&
    owner.defaultView !== undefined
  );
}

// A removed frame keeps its window and document while its unload handlers
// run, so those handlers can still read `contentWindow` and
// `contentDocument`; it has no browsing context after that dispatch.
export function frameHasContext(frame: FrameElement): boolean {
  if (INSERTING.has(frame) || !hasBrowsingContext(frame)) {
    return false;
  }
  if (frame.isConnected === true) {
    return true;
  }
  try {
    return typeof zipHost.__zipUnloading === 'function' && zipHost.__zipUnloading() === true;
  } catch (ignored) {
    return false;
  }
}

// A write of `src` or `srcdoc` on a frame starts its navigation, whether it
// comes from the property, from `setAttribute` or from the reflection of a
// content attribute. The attribute bridges exist before this module, and the
// reflection module reads them after it, so it sees these wrappers.
export function noteAttribute(element: unknown, name: unknown): void {
  if (element === null || typeof element !== 'object' || (element as Node).nodeType !== 1) {
    return;
  }
  var sourceName = (element as Element).localName === 'object' ? 'data' : 'src';
  if (!isFrame(element) || (name !== sourceName && name !== 'srcdoc')) {
    return;
  }
  // A write of the source attribute replaces the address a navigation gave
  // the frame, so the attribute is the source again.
  NAVIGATED_SOURCES.delete(element);
  if (name === 'srcdoc') {
    if (plainGet(element, 'srcdoc') === null) {
      return;
    }
    var window_ = WINDOWS.get(element) as FrameWindow | undefined;
    if (
      window_ !== undefined &&
      window_ !== null &&
      typeof windowState(window_)['navigationSrcdoc'] === 'function'
    ) {
      if (
        (windowState(window_)['navigationSrcdoc'] as (...args: unknown[]) => unknown)(
          'about:srcdoc',
        ) === false
      ) {
        SRCDOC_BLOCKED.add(element);
        try {
          element.removeAttribute('srcdoc');
        } catch (error) {}
        return;
      }
    }
  }
  try {
    element.__zipForceReload = true;
  } catch (error) {}
  schedule(element);
}

export function wrapAttribute(name: string, read: (args: unknown[]) => unknown): void {
  var hostValues = zipHost as unknown as Record<string, unknown>;
  var target =
    hostValues[name] !== undefined
      ? hostValues
      : (globalThis as unknown as Record<string, unknown>);
  var original = target[name];
  if (
    typeof original !== 'function' ||
    (original as { __zipFrameAttribute?: boolean }).__zipFrameAttribute === true
  ) {
    return;
  }
  var wrapped = function (this: unknown) {
    var result = (original as (...args: unknown[]) => unknown).apply(
      this,
      arguments as unknown as unknown[],
    );
    noteAttribute(arguments[0], read(arguments as unknown as unknown[]));
    return result;
  };
  (wrapped as unknown as { __zipFrameAttribute?: boolean }).__zipFrameAttribute = true;
  target[name] = wrapped;
}

export function installElement(): void {
  // `src` and `srcdoc` of a frame are attributes; other elements keep their
  // current surface, where neither property exists.
  Object.defineProperty(ELEMENT, 'src', {
    get: function (this: Element) {
      return isFrame(this) ? plainGet(this, 'src') || '' : undefined;
    },
    set: function (this: Element, value: unknown) {
      if (!isFrame(this)) {
        return;
      }
      this.setAttribute('src', String(value));
      try {
        (this as FrameElement).__zipForceReload = true;
      } catch (error) {}
      schedule(this as FrameElement);
    },
    configurable: true,
  });

  Object.defineProperty(ELEMENT, 'srcdoc', {
    get: function (this: Element) {
      return this.localName === 'iframe' ? plainGet(this, 'srcdoc') || '' : undefined;
    },
    set: function (this: Element, value: unknown) {
      if (this.localName !== 'iframe') {
        return;
      }
      this.setAttribute('srcdoc', String(value));
      try {
        (this as FrameElement).__zipForceReload = true;
      } catch (error) {}
      schedule(this as FrameElement);
    },
    configurable: true,
  });

  Object.defineProperty(ELEMENT, 'contentDocument', {
    get: function (this: Element) {
      if (!isFrame(this)) {
        return null;
      }
      // A fenced frame is not reachable from its embedder.
      if (this.localName === 'fencedframe') {
        return null;
      }
      // A frame outside a document has no browsing context.
      if (!frameHasContext(this)) {
        return null;
      }
      // A cross-origin document is not exposed to the page that holds it.
      if (frameIsCrossOrigin(this as FrameElement)) {
        return null;
      }
      // A frame that reads no resource has its document; a frame with a `src`
      // reports the one its load built, or null while it loads.
      return immediate(this as FrameElement)
        ? documentOf(this as FrameElement)
        : built(this as FrameElement);
    },
    configurable: true,
  });

  Object.defineProperty(ELEMENT, 'contentWindow', {
    get: function (this: Element) {
      if (!isFrame(this)) {
        return null;
      }
      // A fenced frame is not reachable from its embedder.
      if (this.localName === 'fencedframe') {
        return null;
      }
      // A frame outside a document has no browsing context. A frame that is
      // connected but waits for its insertion steps has none yet either.
      if (!frameHasContext(this as FrameElement)) {
        return null;
      }
      if ((this as FrameElement).__zipCspOpaqueBlocked === true) {
        var blocked = BLOCKED_WINDOWS.get(this) as Record<string, unknown> | undefined;
        if (blocked === undefined) {
          blocked = {};
          var securityThrow = function () {
            throw new globalThis.DOMException(
              'Blocked by content security policy',
              'SecurityError',
            );
          };
          Object.defineProperty(blocked, 'location', {
            get: securityThrow,
            configurable: true,
          });
          Object.defineProperty(blocked, 'document', {
            get: securityThrow,
            configurable: true,
          });
          Object.defineProperty(blocked, 'postMessage', {
            value: function () {},
            configurable: true,
          });
          BLOCKED_WINDOWS.set(this, blocked);
        }
        return blocked;
      }
      if (NAVIGATING.has(this) && WINDOWS.has(this)) {
        return WINDOWS.get(this);
      }
      if (immediate(this as FrameElement)) {
        documentOf(this as FrameElement);
      }
      return windowOf(this as FrameElement);
    },
    configurable: true,
  });

  (zipHost as unknown as Record<string, unknown>)['__zipFrameWindowByName'] = function (
    name: unknown,
  ): unknown {
    var document_ = globalThis.document;
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_.querySelectorAll !== 'function'
    ) {
      return null;
    }
    var wanted = String(name);
    var frames = document_.querySelectorAll('iframe,frame,object,embed');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index] as unknown as FrameElement;
      var frameName = plainGet(frame, 'name');
      if (frameName === null || String(frameName) !== wanted) continue;
      var view = frame.contentWindow;
      if (view !== null && view !== undefined) return view;
    }
    return null;
  };

  // The harness reaches the window of any frame, including a fenced frame,
  // through this hook: an embedder script gets null from the element.
  windowState(globalThis)['frameWindowFor'] = function (element: unknown): FrameWindow | null {
    if (element === null || element === undefined || typeof element !== 'object') {
      return null;
    }
    if (!isFrame(element)) {
      return null;
    }
    return windowOf(element as FrameElement);
  };
  windowState(globalThis)['scheduleFrame'] = function (element: unknown): void {
    if (
      element !== null &&
      element !== undefined &&
      typeof element === 'object' &&
      isFrame(element)
    ) {
      schedule(element as FrameElement);
    }
  };

  // Navigates the frame whose `name` is `name` to `url`, as a form submission
  // with a frame target does. The frame resets its document and fires `load`,
  // so the address of the frame window follows the new source. Returns whether
  // a frame of the page took the navigation.
  windowState(globalThis)['navigateFrame'] = function (name: unknown, url: unknown): boolean {
    var document_ = globalThis.document;
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_.querySelectorAll !== 'function'
    ) {
      return false;
    }
    var wanted = String(name);
    var frames = document_.querySelectorAll('iframe');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index]!;
      if (String(plainGet(frame, 'name') || '') !== wanted) {
        continue;
      }
      // `srcdoc` wins over `src`, so a frame that carries one drops it.
      if (plainGet(frame, 'srcdoc') !== null) {
        frame.removeAttribute('srcdoc');
      }
      frame.src = String(url);
      return true;
    }
    return false;
  };

  // `document.defaultView` of a frame document is the window of its frame. The
  // getter in `bindings` asks here, because only this module knows the frame.
  (zipHost as unknown as Record<string, unknown>)['__zipDefaultViewOf'] = function (
    viewDocument: unknown,
  ): FrameWindow | null {
    var frame = FRAMES_OF.get(viewDocument as object) as FrameElement | undefined;
    if (frame === undefined) {
      return null;
    }
    return windowOf(frame);
  };

  // A direct attribute write of `src` or `srcdoc` starts a frame navigation,
  // as the wrapped attribute bridges do for reflected properties.
  (globalThis as unknown as Record<string, unknown>)['__zipFrameAttributeChanged'] = function (
    element: unknown,
    name: unknown,
  ): void {
    noteAttribute(element, name);
  };

  // The wrappers sit on `Element.prototype`, not on `Node.prototype`: the node
  // methods are installed after the modules, so a wrapper there would be
  // replaced. Each call reads the current `Node` function, so the wrappers of
  // `range` and of `iterator` still run.
  wrapTree(ELEMENT, 'appendChild');

  wrapTree(ELEMENT, 'insertBefore');

  wrapTree(ELEMENT, 'replaceChild');

  wrapTree(ELEMENT, 'moveBefore');

  wrapTree(ELEMENT, 'append');

  wrapTree(ELEMENT, 'prepend');

  wrapTree(FRAGMENT, 'appendChild');

  wrapTree(FRAGMENT, 'insertBefore');

  wrapTree(FRAGMENT, 'replaceChild');

  wrapTree(FRAGMENT, 'append');

  wrapTree(FRAGMENT, 'prepend');

  wrapAttribute('__zipAttributeSet', function (args: unknown[]) {
    return args[1];
  });

  wrapAttribute('__zipAttributeSetNS', function (args: unknown[]) {
    return args[3];
  });

  wrapAttribute('__zipAttributeSetNode', function (args: unknown[]) {
    return args[1];
  });

  wrapAttribute('__zipAttributeRemove', function (args: unknown[]) {
    return args[1];
  });
}
