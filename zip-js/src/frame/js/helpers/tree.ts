import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { fireUnload } from './lifecycle';
import { primeFrames, schedule } from './refresh';
import { INSERTING, MOVED, TREE, WINDOWS } from './state';
import type { FrameElement, FrameWindow, LifecycleTarget } from './types';

// True for a frame element: an `iframe`, an obsolete `frame`, and the
// embedded browsing contexts of `object` and `embed`.
export function isFrame(frame: unknown): frame is FrameElement {
  var tag = (frame as Element).localName;
  return (
    tag === 'iframe' ||
    tag === 'frame' ||
    tag === 'object' ||
    tag === 'embed' ||
    tag === 'fencedframe'
  );
}

export var PENDING_UNLOAD: FrameWindow[] = [];

// Collects the frames a tree write brings into the document, in tree order.
export function collectTree(node: Node | null, into: FrameElement[]): void {
  if (node === null || typeof node !== 'object') {
    return;
  }
  if (node.nodeType === 1 && isFrame(node)) {
    into.push(node);
    return;
  }
  if (node.nodeType !== 11 && node.nodeType !== 1) {
    return;
  }
  // A fragment or a subtree can hold a frame; walk the children, because a
  // fragment has no selector method and no `firstElementChild`.
  for (var child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType === 1) {
      collectTree(child, into);
    }
  }
}

// The tree methods are installed after the modules, so the wrapper of this
// module is written first and reaches the current function when it runs: the
// wrapper of the other modules still applies, and none is lost.
export function wrapTree(target: Record<string, unknown>, name: string): void {
  var known = target[name];
  if (typeof known === 'function' && (known as { __zipFrameWrap?: boolean }).__zipFrameWrap) {
    return;
  }
  var original = typeof known === 'function' ? known : null;
  var wrapped = function (this: unknown) {
    // A fragment is empty once its children move, so its frames are read
    // before the call, in tree order. All frames are connected before any
    // insertion steps run, so a frame whose turn has not come yet stays out
    // of the frame tree.
    var brought: FrameElement[] = [];
    var count =
      name === 'append' || name === 'prepend' ? arguments.length : Math.min(1, arguments.length);
    for (var index = 0; index < count; index++) {
      collectTree(arguments[index] as Node, brought);
    }
    for (index = 0; index < brought.length; index++) {
      // A move keeps the document of a frame: only a plain
      // `insertBefore` of a connected frame reloads it.
      if (name !== 'moveBefore' && brought[index]!.isConnected === true) {
        MOVED.add(brought[index]!);
      }
      INSERTING.add(brought[index]!);
    }
    var current = TREE[name];
    var call = typeof current === 'function' ? current : original;
    if (call === null) {
      throw new TypeError(name + ' is not a function');
    }
    var result = call.apply(this, arguments);
    for (index = 0; index < brought.length; index++) {
      schedule(brought[index]!);
    }
    return result;
  };
  (wrapped as unknown as { __zipFrameWrap?: boolean }).__zipFrameWrap = true;
  // A case reads `length` to count the parameters of a method, as
  // `parent.moveBefore.length > 1` does, so the wrapper reports the count of
  // the function it wraps. It is read at call time because a module rewrites
  // the method when it installs.
  Object.defineProperty(wrapped, 'length', {
    get: function () {
      var current = TREE[name];
      var call = typeof current === 'function' ? current : original;
      return call === null ? 0 : call.length;
    },
    configurable: true,
  });
  Object.defineProperty(target, name, {
    value: wrapped,
    writable: true,
    configurable: true,
  });
}

export function installTree(): void {
  // Schedules the frames that the parsed document already holds. The harness
  // calls this once the page scripts have run, as a browser starts a parsed
  // frame during parsing and delivers its load later.
  (globalThis as unknown as Record<string, unknown>)['__zipPrimeFrames'] = function (
    root: unknown,
  ) {
    primeFrames(root);
  };

  // Tells every frame realm to recheck whether its embedder still renders it.
  // A style write in the page can hide an iframe or one of its ancestors, and
  // AudioContexts that the media-playback-while-not-visible policy covers
  // interrupt or resume when that happens.
  (zipHost as unknown as Record<string, unknown>)['__zipNotifyFrameVisibilityChange'] =
    function () {
      function visit(window_: unknown) {
        if (window_ === null || window_ === undefined || typeof window_ !== 'object') {
          return;
        }
        try {
          var syncAudio = windowState(window_)['syncAudioVisibility'];
          if (typeof syncAudio === 'function') {
            (syncAudio as () => void)();
          }
        } catch (error) {}
        var document_: Document | null = null;
        try {
          document_ = (window_ as FrameWindow).document;
        } catch (error) {}
        if (
          document_ === null ||
          document_ === undefined ||
          typeof document_.querySelectorAll !== 'function'
        ) {
          return;
        }
        var frames = document_.querySelectorAll('iframe,frame,object,embed');
        for (var index = 0; index < frames.length; index++) {
          var child: FrameWindow | null = null;
          try {
            child = (frames[index] as HTMLIFrameElement).contentWindow as FrameWindow | null;
          } catch (error) {}
          if (child !== null && child !== undefined && child !== window_) {
            visit(child);
          }
        }
      }
      visit(globalThis);
    };

  // Runs the insertion steps of one frame, in the order of the tree write.
  (zipHost as unknown as Record<string, unknown>)['__zipFrameInsert'] = function (
    frame: unknown,
  ): void {
    if (
      frame === null ||
      frame === undefined ||
      typeof frame !== 'object' ||
      (frame as Node).nodeType !== 1 ||
      !isFrame(frame)
    ) {
      return;
    }
    schedule(frame);
  };

  // Runs the unload events of the frames a tree write removes from the
  // document. The write has not run yet, so the frame is still connected and
  // its window can run the handlers a page gave it.
  (globalThis as unknown as Record<string, unknown>)['__zipFrameDisconnect'] = function (
    node: unknown,
  ): void {
    if ((zipHost.__zipSuppressFrameDisconnect as unknown) === true) {
      return;
    }
    if (node === null || node === undefined || typeof node !== 'object') {
      return;
    }
    var frames: FrameElement[] = [];
    collectTree(node as Node, frames);
    var leaving: FrameWindow[] = [];
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index]!;
      if (frame.isConnected !== true || frame.parentNode === null) {
        continue;
      }
      var window_ = WINDOWS.get(frame) as FrameWindow | undefined;
      if (
        window_ === undefined ||
        window_ === null ||
        windowState(window_)['frameActive'] === false
      ) {
        continue;
      }
      leaving.push(window_);
    }
    if (leaving.length === 0) {
      return;
    }
    // A navigation the frame intercepted fails as soon as the frame leaves the
    // document, before the tree write runs.
    for (var abortAt = 0; abortAt < leaving.length; abortAt++) {
      var leavingState = windowState(leaving[abortAt]);
      if (typeof leavingState['navigationAbort'] === 'function') {
        (leavingState['navigationAbort'] as () => void)();
      }
      if (typeof leavingState['navigationDetach'] === 'function') {
        (leavingState['navigationDetach'] as () => void)();
      }
    }
    // A move keeps the document of the frame, so it aborts the navigation
    // without running the unload events.
    if ((zipHost.__zipSuppressFrameUnload as unknown) === true) {
      return;
    }
    for (var pendingAt = 0; pendingAt < leaving.length; pendingAt++) {
      var detachedWindow = leaving[pendingAt]!;
      try {
        var registry = zipHost.__zipDetachedWindows as unknown as unknown[] | undefined;
        if (!Array.isArray(registry)) {
          registry = [];
          Object.defineProperty(zipHost, '__zipDetachedWindows', {
            value: registry,
            configurable: true,
          });
        }
        if (registry.indexOf(detachedWindow) < 0) {
          registry.push(detachedWindow);
        }
      } catch (error) {}
      PENDING_UNLOAD.push(detachedWindow);
    }
  };

  // Fires the pending unload events after the tree write removed the frame.
  (globalThis as unknown as Record<string, unknown>)['__zipFrameDisconnectAfter'] =
    function (): void {
      if (PENDING_UNLOAD.length === 0) return;
      var leaving = PENDING_UNLOAD;
      PENDING_UNLOAD = [];
      zipHost.__zipSetUnloading(true);
      try {
        for (var at = 0; at < leaving.length; at++) {
          var window_ = leaving[at]!;
          if (windowState(window_)['frameActive'] === false) {
            continue;
          }
          fireUnload(
            window_ as unknown as LifecycleTarget,
            window_.document as unknown as LifecycleTarget | null | undefined,
          );
          windowState(window_)['frameActive'] = false;
        }
      } finally {
        zipHost.__zipSetUnloading(false);
      }
    };
}
