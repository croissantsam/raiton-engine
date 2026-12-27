import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { buildFrame } from './build';
import { firePendingUnload, lazyDeferred, sourceOf } from './lifecycle';
import { scheduleMetaRefresh } from './refresh';
import {
  DOCUMENTS,
  FIRED,
  FRAMES_OF,
  ROOTS,
  SCRIPTED_SCRIPTS,
  SOURCES,
  WINDOWS,
  addFiring,
  plainGet,
} from './state';
import type {
  FrameDocument,
  FrameElement,
  FrameWindow,
  NavigationTransfer,
  ScriptElement,
} from './types';
import { referrerPageUrl } from './url-policy';

export function reset(frame: FrameElement, source: string): void {
  firePendingUnload(frame, true);
  var oldWindow = WINDOWS.get(frame) as FrameWindow | null | undefined;
  if (oldWindow !== null && oldWindow !== undefined) {
    // Keep the storage access context of the document this navigation
    // replaces: a same-site-initiated same-origin navigation keeps its grant.
    try {
      var oldState = windowState(oldWindow);
      if (typeof oldState['storageAccessContext'] === 'function') {
        frame.__zipStorageAccessPrevious = (
          oldState['storageAccessContext'] as () => {
            topLevelOrigin?: unknown;
            origin?: unknown;
            hasAccess?: unknown;
          }
        )();
      }
    } catch (error) {}
    if (
      typeof windowState(oldWindow)['navigationExport'] === 'function' &&
      (frame.__zipNavigationTransfer === undefined || frame.__zipNavigationTransfer === null)
    ) {
      try {
        var transfer = (windowState(oldWindow)['navigationExport'] as () => NavigationTransfer)();
        transfer.mode =
          source.slice(0, 4) === 'src:' && /^javascript:/i.test(source.slice(4))
            ? 'javascript'
            : 'push';
        frame.__zipNavigationTransfer = transfer;
      } catch (error) {}
    }
    windowState(oldWindow)['frameActive'] = false;
    if (typeof windowState(oldWindow)['navigationMarkCrossDocument'] === 'function') {
      (windowState(oldWindow)['navigationMarkCrossDocument'] as (...args: unknown[]) => unknown)();
    }
    if (typeof windowState(oldWindow)['navigationDetach'] === 'function') {
      (windowState(oldWindow)['navigationDetach'] as (...args: unknown[]) => unknown)(true);
    }
  }
  var oldDocument = DOCUMENTS.get(frame) as FrameDocument | null | undefined;
  if (oldDocument !== null && oldDocument !== undefined) {
    try {
      Object.defineProperty(oldDocument, '__zipNotFullyActive', {
        value: true,
        configurable: true,
      });
    } catch (error) {}
  }
  SOURCES.set(frame, source);
  DOCUMENTS.delete(frame);
  WINDOWS.delete(frame);
  ROOTS.delete(frame);
  FIRED.delete(frame);
}

// A frame that reads no resource has its document at once: a frame with no
// `src`, an empty one, `about:blank` or a `srcdoc`. Any other frame waits for
// its load.
export function immediate(frame: FrameElement): boolean {
  if (lazyDeferred(frame)) {
    return false;
  }
  if (plainGet(frame, 'srcdoc') !== null) {
    return true;
  }
  // A host that gave a loader has the resource at once, so the frame builds
  // its document when the page reads it. A host without one navigates the
  // frame, and the document arrives with the load.
  if (typeof zipHost.__zipHasFrameLoader === 'function' && zipHost.__zipHasFrameLoader()) {
    return true;
  }
  var src = plainGet(frame, 'src');
  return src === null || src === '' || src === 'about:blank';
}

// The document a frame already has. It never builds one, so a frame that is
// still loading reports null. Drops the old content when the frame reached
// another source, as a navigation would.
export function built(frame: FrameElement): FrameDocument | null {
  var source = sourceOf(frame);
  if (SOURCES.get(frame) !== source) {
    reset(frame, source);
  }
  var document_ = DOCUMENTS.get(frame) as FrameDocument | undefined;
  return document_ === undefined ? null : document_;
}

// Drops the old content when the frame reaches another source, as a
// navigation would.
export function documentOf(frame: FrameElement): FrameDocument | null {
  var source = sourceOf(frame);
  if (SOURCES.get(frame) !== source) {
    reset(frame, source);
  }
  if (DOCUMENTS.get(frame) === undefined && !buildFrame(frame, source)) {
    return null;
  }
  var document_ = DOCUMENTS.get(frame) as FrameDocument | undefined;
  return document_ === undefined ? null : document_;
}

// Runs the scripts of a frame document once, in tree order, in the realm of
// its frame, as the parser of a browser does. A script that throws leaves no
// trace here: a browser reports the error and loads the document.
export function runScripts(frame: FrameElement, deferExternal = false): void {
  var document_ = DOCUMENTS.get(frame) as FrameDocument | undefined;
  var root = ROOTS.get(frame);
  if (document_ === undefined || root === undefined) {
    return;
  }
  if (typeof document_.querySelectorAll !== 'function') {
    return;
  }
  // The scripts of a frame document run after the parse, so `document.write`
  // of one of them must insert into the body, not replace the document and
  // detach the scripts that follow. The document carries a counter because a
  // written script can run the scripts of the document again.
  var parsingDocument = document_ as FrameDocument & { __zipParsingScripts?: number };
  var deferredScripts: Array<{
    root: typeof root;
    script: ScriptElement;
    text: string;
    document: FrameDocument;
  }> = [];
  parsingDocument.__zipParsingScripts = Number(parsingDocument.__zipParsingScripts || 0) + 1;
  try {
    var scripts = document_.querySelectorAll('script');
    var modules: ScriptElement[] = [];
    for (var index = 0; index < scripts.length; index++) {
      var script = scripts[index] as ScriptElement;
      if (script.isConnected !== true) continue;
      if (SCRIPTED_SCRIPTS.has(script)) continue;
      if (
        deferExternal &&
        typeof zipHost.__zipScriptHasStarted === 'function' &&
        zipHost.__zipScriptHasStarted(script) === true
      ) {
        continue;
      }
      var type = plainGet(script, 'type');
      var isModule = type !== null && String(type).trim().toLowerCase() === 'module';
      if (type !== null && type !== '' && !isModule && !/java|ecma/i.test(type)) {
        continue;
      }
      if (isModule) {
        modules.push(script);
        continue;
      }
      var source = plainGet(script, 'src');
      var text;
      var scriptWindow = WINDOWS.get(frame) as FrameWindow | undefined;
      script.__zipParserInserted = true;
      if (source === null) {
        text = script.textContent;
        if (
          scriptWindow &&
          typeof scriptWindow.__zipCSPAllowScript === 'function' &&
          scriptWindow.__zipCSPAllowScript(script, null, text) === false
        ) {
          SCRIPTED_SCRIPTS.add(script);
          continue;
        }
      } else {
        var resolvedSource = source;
        try {
          var base = document_.baseURI;
          if (typeof base === 'string' && base !== '') {
            resolvedSource = new globalThis.URL(source, base).href;
          }
        } catch (error) {}
        if (
          scriptWindow &&
          typeof scriptWindow.__zipCSPAllowScript === 'function' &&
          scriptWindow.__zipCSPAllowScript(script, resolvedSource, null) === false
        ) {
          SCRIPTED_SCRIPTS.add(script);
          continue;
        }
        var framePage = referrerPageUrl();
        var framePolicy =
          typeof zipHost.__zipReferrerPolicyOf === 'function'
            ? zipHost.__zipReferrerPolicyOf(document_)
            : 'strict-origin-when-cross-origin';
        text = zipHost.__zipLoadFrameScriptSource(resolvedSource, framePage, framePolicy);
      }
      if (typeof text !== 'string' || text.replace(/\s/g, '') === '') {
        continue;
      }
      if (
        source === null &&
        scriptWindow &&
        typeof scriptWindow.__zipCSPInlinePosition === 'function'
      ) {
        var framePosition = scriptWindow.__zipCSPInlinePosition(document_, text);
        if (framePosition && framePosition.lineNumber) {
          document_.__zipCurrentScriptPosition = framePosition;
        }
      }
      if (typeof zipHost.__zipFrameScriptParsed === 'function') {
        zipHost.__zipFrameScriptParsed(
          script,
          (document_ as unknown as { __zipFrameLoaded?: boolean }).__zipFrameLoaded === true,
        );
        if (script.isConnected !== true) continue;
      }
      SCRIPTED_SCRIPTS.add(script);
      if (deferExternal && source !== null) {
        // An external script from `document.write` runs after the script
        // that wrote it, not during the write.
        deferredScripts.push({ root: root, script: script, text: text, document: document_ });
        continue;
      }
      zipHost.__zipEvalInFrame(root, script, text);
    }
    for (var moduleIndex = 0; moduleIndex < modules.length; moduleIndex++) {
      var moduleScript = modules[moduleIndex]!;
      if (moduleScript.isConnected !== true) continue;
      if (SCRIPTED_SCRIPTS.has(moduleScript)) continue;
      if (
        deferExternal &&
        typeof zipHost.__zipScriptHasStarted === 'function' &&
        zipHost.__zipScriptHasStarted(moduleScript) === true
      ) {
        continue;
      }
      var moduleSource = plainGet(moduleScript, 'src');
      var moduleText;
      var moduleWindow = WINDOWS.get(frame) as FrameWindow | undefined;
      var moduleBase = document_.baseURI;
      if (typeof moduleBase !== 'string' || moduleBase === '') {
        moduleBase =
          moduleWindow && typeof windowState(moduleWindow)['realmDocumentUrl'] === 'string'
            ? (windowState(moduleWindow)['realmDocumentUrl'] as string)
            : '';
      }
      var frameUrl = (document_ as { URL?: unknown }).URL;
      var modulePage =
        typeof frameUrl === 'string' && frameUrl !== '' ? frameUrl : referrerPageUrl();
      var modulePolicy =
        typeof zipHost.__zipReferrerPolicyOf === 'function'
          ? zipHost.__zipReferrerPolicyOf(document_)
          : 'strict-origin-when-cross-origin';
      if (moduleSource === null) {
        moduleText = moduleScript.textContent;
        if (
          moduleWindow &&
          typeof moduleWindow.__zipCSPAllowScript === 'function' &&
          moduleWindow.__zipCSPAllowScript(moduleScript, null, moduleText) === false
        ) {
          SCRIPTED_SCRIPTS.add(moduleScript);
          continue;
        }
      } else {
        var resolvedModule = moduleSource;
        try {
          if (typeof moduleBase === 'string' && moduleBase !== '') {
            resolvedModule = new globalThis.URL(moduleSource, moduleBase).href;
          }
        } catch (error) {}
        if (
          moduleWindow &&
          typeof moduleWindow.__zipCSPAllowScript === 'function' &&
          moduleWindow.__zipCSPAllowScript(moduleScript, resolvedModule, null) === false
        ) {
          SCRIPTED_SCRIPTS.add(moduleScript);
          continue;
        }
        moduleBase = resolvedModule;
        moduleText = zipHost.__zipLoadFrameScriptSource(resolvedModule, modulePage, modulePolicy);
      }
      if (typeof moduleText !== 'string' || moduleText.replace(/\s/g, '') === '') {
        continue;
      }
      if (typeof zipHost.__zipFrameScriptParsed === 'function') {
        zipHost.__zipFrameScriptParsed(moduleScript);
        if (moduleScript.isConnected !== true) continue;
      }
      SCRIPTED_SCRIPTS.add(moduleScript);
      if (/\bimport\s*\(/.test(moduleText)) {
        // A dynamic import resolves after the frame load event.
        (function (root_, script_, text_, base_, page_, policy_) {
          var runModule = function () {
            zipHost.__zipEvalModuleInFrame(root_, script_, text_, base_, page_, policy_);
          };
          var moduleMicrotask = (
            globalThis as unknown as { queueMicrotask?: (callback: () => void) => void }
          ).queueMicrotask;
          if (typeof moduleMicrotask === 'function') moduleMicrotask(runModule);
          else setTimeout(runModule, 0);
        })(root, moduleScript, moduleText, moduleBase, modulePage, modulePolicy);
        continue;
      }
      zipHost.__zipEvalModuleInFrame(
        root,
        moduleScript,
        moduleText,
        moduleBase,
        modulePage,
        modulePolicy,
      );
    }
    if (deferredScripts.length > 0) {
      var runDeferred = function () {
        for (var index = 0; index < deferredScripts.length; index++) {
          var entry = deferredScripts[index]!;
          var entryDocument = entry.document as FrameDocument & { __zipParsingScripts?: number };
          entryDocument.__zipParsingScripts = Number(entryDocument.__zipParsingScripts || 0) + 1;
          try {
            zipHost.__zipEvalInFrame(entry.root, entry.script, entry.text);
          } catch (error) {
          } finally {
            var depth = Number(entryDocument.__zipParsingScripts || 0) - 1;
            if (depth > 0) entryDocument.__zipParsingScripts = depth;
            else delete entryDocument.__zipParsingScripts;
          }
        }
      };
      var microtask = (globalThis as unknown as { queueMicrotask?: (callback: () => void) => void })
        .queueMicrotask;
      if (typeof microtask === 'function') microtask(runDeferred);
      else setTimeout(runDeferred, 0);
    }
  } finally {
    var depth = Number(parsingDocument.__zipParsingScripts || 0) - 1;
    if (depth > 0) parsingDocument.__zipParsingScripts = depth;
    else delete parsingDocument.__zipParsingScripts;
  }
}

// The window of a frame is the global object of its own realm, so its
// `document`, its prototypes and its event target belong to the frame.
export function windowOf(frame: FrameElement): FrameWindow | null {
  if (built(frame) === null) {
    return null;
  }
  var window_ = WINDOWS.get(frame) as FrameWindow | undefined;
  return window_ === undefined ? null : window_;
}

export function fire(frame: FrameElement, source: string): void {
  if (sourceOf(frame) !== source) return;
  // The load of a frame builds its document, so a handler that runs now
  // already reads it. A source the host does not have builds none, and the
  // frame stays empty.
  documentOf(frame);
  if (sourceOf(frame) !== source) return;
  var deferredDocument = DOCUMENTS.get(frame) as
    | (FrameDocument & { __zipScriptsDeferred?: boolean })
    | undefined;
  if (
    deferredDocument !== undefined &&
    deferredDocument !== null &&
    deferredDocument.__zipScriptsDeferred === true
  ) {
    delete deferredDocument.__zipScriptsDeferred;
    runScripts(frame);
  }
  if (sourceOf(frame) !== source) return;
  if (frame.__zipJavascriptBlocked === true) {
    delete frame.__zipJavascriptBlocked;
    return;
  }
  if (frame.isConnected === false) return;
  if (frame.__zipCspBlocked === true) {
    delete frame.__zipCspBlocked;
    // A frame blocked by CSP loads an empty document and still fires
    // `load`, so a page cannot tell it apart from a normal empty frame.
    // Remember the blocked source so a load handler that assigns the same
    // `src` does not reload the blocked frame forever.
    try {
      frame.__zipCspBlockedSource = source;
    } catch (error) {}
  } else {
    try {
      delete frame.__zipCspBlockedSource;
    } catch (error) {}
  }
  // The window of a frame is built with its own realm and its classes. A
  // frame that nobody reads, such as a clone of a page in a test, must not
  // pay for that: only an existing window hears its `load`.
  var window_ = WINDOWS.get(frame) as FrameWindow | undefined;
  if (window_ !== undefined && window_ !== null) {
    windowState(window_)['documentLoaded'] = true;
  }
  var event = new Event('load');
  // A handler that runs here can set the source of another frame. `load` is a
  // task in a browser, so that second frame waits for this one to finish.
  addFiring(1);
  try {
    var frameDocument = DOCUMENTS.get(frame) as FrameDocument | undefined;
    if (
      frameDocument !== undefined &&
      frameDocument !== null &&
      window_ !== undefined &&
      window_ !== null
    ) {
      (frameDocument as unknown as { __zipFrameLoaded?: boolean }).__zipFrameLoaded = true;
      frameDocument.__zipReadyState = 'interactive';
      frameDocument.dispatchEvent(new window_.Event('readystatechange'));
      frameDocument.dispatchEvent(new window_.Event('DOMContentLoaded', { bubbles: true }));
      frameDocument.__zipReadyState = 'complete';
      frameDocument.dispatchEvent(new window_.Event('readystatechange'));
    }
    frame.dispatchEvent(event);
    var handler = frame.onload;
    if (typeof handler === 'function') {
      var invokeHandler = windowState(globalThis)['invokeEventHandler'];
      if (typeof invokeHandler === 'function') {
        invokeHandler(handler, frame, event);
      } else {
        handler.call(frame, event);
      }
    }
    var finishWindowLoad = function () {
      if (window_ !== undefined) {
        try {
          if (typeof zipHost.__zipAutofocusRecordTarget === 'function') {
            zipHost.__zipAutofocusRecordTarget(window_.document);
          }
        } catch (error) {}
        // The event belongs to the realm of the frame, so its event target
        // knows it.
        window_.dispatchEvent(new window_.Event('load'));
      }
      if (window_ !== undefined && typeof window_.onload === 'function') {
        var frameLoad = new window_.Event('load');
        var invokeWindowHandler = windowState(globalThis)['invokeEventHandler'];
        if (typeof invokeWindowHandler === 'function') {
          invokeWindowHandler(window_.onload, window_, frameLoad);
        } else {
          window_.onload(frameLoad);
        }
      }
      if (window_ !== undefined && window_ !== null) {
        window_.dispatchEvent(new window_.Event('pageshow'));
      }
      scheduleMetaRefresh(frame, window_);
    };
    var pendingImages = function () {
      if (
        frameDocument === undefined ||
        frameDocument === null ||
        typeof frameDocument.querySelectorAll !== 'function'
      ) {
        return false;
      }
      var check: ((this: unknown, img: unknown) => unknown) | null =
        window_ !== undefined &&
        window_ !== null &&
        typeof windowState(window_)['imageComplete'] === 'function'
          ? (windowState(window_)['imageComplete'] as (this: unknown, img: unknown) => unknown)
          : typeof windowState(globalThis)['imageComplete'] === 'function'
            ? (windowState(globalThis)['imageComplete'] as (this: unknown, img: unknown) => unknown)
            : null;
      if (check === null) return false;
      var images = frameDocument.querySelectorAll('img');
      for (var index = 0; index < images.length; index++) {
        try {
          if (check.call(window_ || globalThis, images[index]) === false) {
            return true;
          }
        } catch (error) {}
      }
      return false;
    };
    if (pendingImages() && typeof setTimeout === 'function') {
      var attempts: number = 0;
      var waitForImages = function () {
        attempts += 1;
        if (attempts < 20 && pendingImages()) {
          setTimeout(waitForImages, 0);
          return;
        }
        finishWindowLoad();
      };
      setTimeout(waitForImages, 0);
    } else {
      finishWindowLoad();
    }
  } finally {
    addFiring(-1);
  }
}

export function installFrames(): void {
  // Runs the scripts that a `document.write` added to a frame document. The
  // frame module of the page owns the frame table, so a frame realm forwards
  // the request to its parent.
  (globalThis as unknown as Record<string, unknown>)['__zipRunDocumentScripts'] = function (
    document_: unknown,
    deferExternal?: unknown,
  ): unknown {
    var frame = FRAMES_OF.get(document_ as object) as FrameElement | undefined;
    if (
      frame === undefined &&
      globalThis.parent &&
      (globalThis.parent as unknown) !== globalThis &&
      typeof (globalThis.parent as unknown as { __zipRunDocumentScripts?: unknown })
        .__zipRunDocumentScripts === 'function'
    ) {
      return (
        globalThis.parent as unknown as {
          __zipRunDocumentScripts: (document_: unknown, deferExternal?: unknown) => unknown;
        }
      ).__zipRunDocumentScripts(document_, deferExternal);
    }
    if (frame !== undefined) runScripts(frame, deferExternal === true);
    return undefined;
  };
}
