import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { DEFERRED_EXTERNAL, PARSING, SVG, XHTML } from './parse-state';
import { policyPageUrl, referrerPolicyFor } from './referrer';
import { report } from './report';
import {
  blockedByMime,
  classicType,
  decodeScriptBytes,
  determineNosniff,
  fireScriptErrorLater,
  fireScriptEvent,
  moduleType,
  scriptText,
} from './script-support';
import type { ConnDocument, ConnNode, ConnView } from './types';

export function externalSource(node: ConnNode): string | null {
  var src = node.getAttribute('src');
  if (
    (src === null || String(src).trim() === '') &&
    node.namespaceURI === SVG &&
    node.localName === 'script'
  ) {
    src = node.getAttribute('href');
    if (src === null || src === undefined) {
      try {
        src = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      } catch (error) {
        src = null;
      }
    }
    if (src === null || src === undefined) src = node.getAttribute('xlink:href');
  }
  if (src === null || src === undefined || String(src).trim() === '') {
    return null;
  }
  var source = String(src).trim();
  try {
    var document = (node.ownerDocument || globalThis.document) as ConnDocument;
    var base = document === null || document === undefined ? undefined : document.baseURI;
    if (typeof base !== 'string' || base === '') {
      base = globalThis.location && globalThis.location.href;
    }
    if (typeof URL === 'function' && typeof base === 'string' && base !== '') {
      return new URL(source, base).href;
    }
  } catch (error) {}
  return source;
}

// Returns the source text of a parser-inserted script element. An external
// script asks the host loader synchronously; a type that blocks execution,
// a missing source and an empty body give null. Used by the live parser,
// which has to run a classic script before it reads the next token.
//
// Returns an object with { text, isModule } for module scripts, or just the
// text string for classic scripts, or null if the script doesn't run.

type ZipScriptNode = ConnNode;

export function installParserScripts(): void {
  (
    zipHost as unknown as {
      __zipParserScriptText: (
        node: ZipScriptNode | null,
      ) => { text: string | null; isModule: boolean } | null;
    }
  ).__zipParserScriptText = function (node: ZipScriptNode | null) {
    if (
      node === null ||
      typeof node !== 'object' ||
      node.nodeType !== 1 ||
      node.localName !== 'script'
    ) {
      return null;
    }
    node.__zipParserInserted = true;
    var space = node.namespaceURI;
    if (space !== XHTML && space !== SVG) {
      return null;
    }
    var isModule = moduleType(node);
    if (!classicType(node) && !isModule) {
      return null;
    }
    if (node.isConnected !== true) {
      return null;
    }
    var external = externalSource(node);
    if (external !== null) {
      if (
        typeof zipHost.__zipCSPAllowScript === 'function' &&
        zipHost.__zipCSPAllowScript(node, external, null) === false
      ) {
        if (typeof zipHost.__zipScriptMarkStarted === 'function') {
          zipHost.__zipScriptMarkStarted(node);
        }
        fireScriptErrorLater(node);
        return null;
      }
      // An asynchronous or deferred external script does not block the parser.
      // Start the load now for `async`, and wait for the end of the parse for
      // `defer`.
      var hasAsync = typeof node.hasAttribute === 'function' && node.hasAttribute('async');
      var hasDefer = typeof node.hasAttribute === 'function' && node.hasAttribute('defer');
      if (hasAsync || hasDefer) {
        if (zipHost.__zipScriptHasStarted(node) === true) {
          return null;
        }
        zipHost.__zipScriptMarkStarted(node);
        var task = externalTask(node);
        if (hasAsync) {
          task();
        } else if (PARSING > 0) {
          DEFERRED_EXTERNAL.push(task);
        } else {
          void Promise.resolve().then(task);
        }
        return null;
      }
      var scriptDocument = (node.ownerDocument || globalThis.document) as ConnDocument;
      var loaded = (
        typeof zipHost.__zipLoadScriptSource === 'function'
          ? zipHost.__zipLoadScriptSource(
              external,
              policyPageUrl(scriptDocument),
              referrerPolicyFor(node),
              typeof node.getAttribute === 'function' ? (node.getAttribute('charset') ?? '') : '',
            )
          : undefined
      ) as [unknown, unknown, unknown?, unknown?] | null | undefined;
      if (loaded === null || loaded === undefined) {
        return null;
      }
      var text = loaded[0];
      if (typeof text !== 'string' || blockedByMime(loaded[1], loaded[2] === true)) {
        return null;
      }
      if (
        typeof loaded[3] === 'string' &&
        loaded[3] !== '' &&
        typeof zipHost.__zipCSPAllowScript === 'function' &&
        zipHost.__zipCSPAllowScript(node, loaded[3], null) === false
      ) {
        if (typeof zipHost.__zipScriptMarkStarted === 'function') {
          zipHost.__zipScriptMarkStarted(node);
        }
        fireScriptErrorLater(node);
        return null;
      }
      return { text: text === '' ? null : text, isModule: isModule };
    }
    var inline = scriptText(node);
    if (inline === '') return null;
    if (
      typeof zipHost.__zipCSPAllowScript === 'function' &&
      zipHost.__zipCSPAllowScript(node, null, inline) === false
    ) {
      if (typeof zipHost.__zipScriptMarkStarted === 'function') {
        zipHost.__zipScriptMarkStarted(node);
      }
      fireScriptErrorLater(node);
      return null;
    }
    var scriptDocument = (node.ownerDocument || globalThis.document) as ConnDocument;
    if (scriptDocument !== null && scriptDocument !== undefined) {
      var position = node.__zipCSPInlinePosition;
      if (!position && typeof zipHost.__zipCSPInlinePosition === 'function') {
        position = zipHost.__zipCSPInlinePosition(scriptDocument, inline);
      }
      if (position)
        (
          scriptDocument as unknown as { __zipCurrentScriptPosition?: unknown }
        ).__zipCurrentScriptPosition = position;
    }
    return { text: inline, isModule: isModule };
  };

  // Runs the script elements of the current document once, in tree order,
  // for a host that loaded a parsed document and runs its scripts at the end
  // of navigation. An inline script or a synchronous external one runs now;
  // an already started script is skipped.
  (zipHost as unknown as { __zipRunDocumentScripts?: () => void }).__zipRunDocumentScripts =
    function () {
      var document_ = (globalThis as unknown as { document?: ConnDocument }).document;
      if (
        document_ === null ||
        document_ === undefined ||
        typeof document_.querySelectorAll !== 'function'
      ) {
        return;
      }
      var scripts = document_.querySelectorAll('script');
      for (var index = 0; index < scripts.length; index += 1) {
        var script = scripts[index] as unknown as ConnNode;
        if (script === null || script === undefined || script.isConnected !== true) continue;
        var parser = zipHost as unknown as {
          __zipParserScriptText?: (node: ConnNode | null) => unknown;
        };
        if (typeof parser.__zipParserScriptText !== 'function') continue;
        var parsed = parser.__zipParserScriptText(script);
        if (parsed === null || parsed === undefined) continue;
        var isModule =
          typeof parsed === 'object' && (parsed as { isModule?: unknown }).isModule === true;
        var text = typeof parsed === 'object' ? (parsed as { text?: unknown }).text : parsed;
        if (typeof text !== 'string' || text.replace(/\s/g, '') === '') continue;
        if (typeof zipHost.__zipScriptMarkStarted === 'function') {
          zipHost.__zipScriptMarkStarted(script);
        }
        if (isModule) {
          runModule(script, text, document_);
        } else {
          run(script, text);
        }
      }
    };

  // The fetch options of a subresource whose element reflects `crossorigin`.
  // An element without the attribute makes a no-cors request; the attribute
  // names a cors request, with credentials only for `use-credentials`.
}

export function corsRequestInit(node: ConnNode): {
  mode: string;
  credentials: string;
  referrerPolicy: string;
} {
  var crossorigin =
    typeof node.getAttribute === 'function' ? node.getAttribute('crossorigin') : null;
  var referrerPolicy = referrerPolicyFor(node);
  if (crossorigin === null || crossorigin === undefined) {
    return {
      mode: 'no-cors',
      credentials: 'same-origin',
      referrerPolicy: referrerPolicy,
    };
  }
  return {
    mode: 'cors',
    credentials:
      String(crossorigin).trim().toLowerCase() === 'use-credentials' ? 'include' : 'same-origin',
    referrerPolicy: referrerPolicy,
  };
}

// Loads the text of an external script without blocking. The host loader
// serves a data: URL; a network URL goes through fetch, so a slow reply
// never holds back a script that already arrived.
export function loadExternalScript(
  url: string,
  callback: (
    text: string | null,
    contentType: unknown,
    nosniff: unknown,
    finalUrl?: string,
  ) => void,
  options: { referrerPolicy?: string } | undefined,
  node: ConnNode,
): void {
  var settled = false;
  var done = function (
    text: string | null,
    contentType: unknown,
    nosniff: unknown,
    finalUrl?: string,
  ) {
    if (settled) return;
    settled = true;
    callback(text, contentType, nosniff, finalUrl);
  };
  if (url.indexOf('data:') === 0 || typeof globalThis.fetch !== 'function') {
    var scriptDocument = node && ((node.ownerDocument || globalThis.document) as ConnDocument);
    var loaded = (
      typeof zipHost.__zipLoadScriptSource === 'function'
        ? zipHost.__zipLoadScriptSource(
            url,
            policyPageUrl(scriptDocument),
            options && options.referrerPolicy ? options.referrerPolicy : referrerPolicyFor(node),
            typeof node.getAttribute === 'function' ? (node.getAttribute('charset') ?? '') : '',
          )
        : undefined
    ) as [unknown, unknown, unknown?, unknown?] | null | undefined;
    if (loaded === null || loaded === undefined) {
      void Promise.resolve().then(function () {
        done(null, null, false);
      });
      return;
    }
    var text = typeof loaded[0] === 'string' ? loaded[0] : null;
    var type = loaded[1] !== undefined ? loaded[1] : null;
    var nosniff = loaded[2] === true;
    var finalUrl = typeof loaded[3] === 'string' ? loaded[3] : '';
    void Promise.resolve().then(function () {
      done(text, type, nosniff, finalUrl);
    });
    return;
  }
  try {
    // A node of a frame may submit a load while the code that connected it
    // runs in the page realm. The request belongs to the document of the
    // node, so its fetch and its referrer come from that document's realm.
    var scriptView = node && node.ownerDocument ? node.ownerDocument.defaultView : null;
    var realmWindow = scriptView && scriptView !== globalThis ? scriptView : globalThis;
    var realmState = windowState(realmWindow);
    var fetchScript = realmState['fetchScript'] as
      | ((...args: unknown[]) => Promise<Response>)
      | undefined;
    var fetchReadable = realmState['fetchReadable'] as
      | ((...args: unknown[]) => Promise<Response>)
      | undefined;
    var fetcher: (...args: unknown[]) => Promise<Response> =
      typeof fetchScript === 'function'
        ? fetchScript
        : typeof fetchReadable === 'function'
          ? fetchReadable
          : (
              realmWindow as unknown as {
                fetch: (...args: unknown[]) => Promise<Response>;
              }
            ).fetch;
    var redirectCheck = function (nextUrl: string) {
      if (
        typeof zipHost.__zipCSPAllowScript === 'function' &&
        zipHost.__zipCSPAllowScript(node, nextUrl, null) === false
      ) {
        return false;
      }
      return true;
    };
    var request =
      typeof fetchScript === 'function'
        ? fetcher(url, options, redirectCheck)
        : fetcher(url, options);
    request.then(
      function (response: Response) {
        if (!response || response.ok === false) {
          done(null, null, false);
          return;
        }
        var contentType: string | null = null;
        var nosniff = false;
        try {
          if (response.headers && response.headers.get) {
            contentType = response.headers.get('content-type');
            nosniff = determineNosniff(response.headers.get('x-content-type-options'));
          }
        } catch (ignored) {}
        var finalUrl = typeof response.url === 'string' ? response.url : '';
        response.arrayBuffer().then(
          function (buffer: ArrayBuffer) {
            var elementCharset =
              typeof node.getAttribute === 'function' ? node.getAttribute('charset') : null;
            done(
              decodeScriptBytes(new Uint8Array(buffer), contentType, elementCharset),
              contentType,
              nosniff,
              finalUrl,
            );
          },
          function () {
            done(null, null, false, '');
          },
        );
      },
      function () {
        done(null, null, false);
      },
    );
  } catch (error) {
    void Promise.resolve().then(function () {
      done(null, null, false);
    });
  }
}

function adjustPendingResourceLoads(delta: number): void {
  var state = windowState(globalThis);
  var count = state['pendingResourceLoads'];
  var current = typeof count === 'number' ? count : 0;
  state['pendingResourceLoads'] = Math.max(0, current + delta);
}

// Returns the task that loads and runs the external source of `node`.
export function externalTask(node: ConnNode): () => void {
  return function () {
    var external = externalSource(node);
    if (external === null) {
      return;
    }
    // A script of a frame that left the document never runs: a browser
    // destroys the document and its script thread when the frame goes.
    var scriptDocument = node.ownerDocument;
    var scriptView =
      scriptDocument === null || scriptDocument === undefined
        ? null
        : (scriptDocument.defaultView as unknown as ConnView | null);
    if (
      scriptView !== null &&
      scriptView !== undefined &&
      scriptView.frameElement !== null &&
      scriptView.frameElement !== undefined &&
      scriptView.frameElement.isConnected === false
    ) {
      return;
    }
    if (
      scriptView !== null &&
      scriptView !== undefined &&
      windowState(scriptView)['frameActive'] === false
    ) {
      return;
    }
    adjustPendingResourceLoads(1);
    var pendingReleased = false;
    var releasePending = function (): void {
      if (pendingReleased) return;
      pendingReleased = true;
      adjustPendingResourceLoads(-1);
    };
    loadExternalScript(
      external,
      function (text: string | null, contentType: unknown, nosniff: unknown, finalUrl?: string) {
        try {
          if (externalSource(node) === null) {
            return;
          }
          if (text === null || text === undefined) {
            fireScriptEvent(node, 'error');
            return;
          }
          if (typeof text !== 'string' || blockedByMime(contentType, nosniff === true)) {
            fireScriptEvent(node, 'error');
            return;
          }
          if (
            typeof finalUrl === 'string' &&
            finalUrl !== '' &&
            typeof zipHost.__zipCSPAllowScript === 'function' &&
            zipHost.__zipCSPAllowScript(node, finalUrl, null) === false
          ) {
            fireScriptEvent(node, 'error');
            return;
          }
          if (scriptDocument !== null && scriptDocument !== undefined) {
            scriptDocument.__zipCurrentScriptURL = external as string;
            var externalSourceFile = external as string;
            if (externalSourceFile.slice(0, 5) === 'data:') externalSourceFile = 'data';
            else if (externalSourceFile.slice(0, 5) === 'blob:') externalSourceFile = 'blob';
            scriptDocument.__zipCurrentScriptPosition = {
              lineNumber: 1,
              columnNumber: 1,
              sourceFile: externalSourceFile,
              sourceText: text,
            };
          }
          run(node, text);
          if (scriptDocument !== null && scriptDocument !== undefined) {
            scriptDocument.__zipCurrentScriptURL = '';
            delete scriptDocument.__zipCurrentScriptPosition;
          }
          fireScriptEvent(node, 'load');
        } finally {
          releasePending();
        }
      },
      moduleRequestInit(node, corsRequestInit(node)),
      node,
    );
  };
}

// A module script always asks with CORS, as a cross-origin module load needs.
function moduleRequestInit(
  node: ConnNode,
  init: { mode: string; credentials: string; referrerPolicy: string },
): { mode: string; credentials: string; referrerPolicy: string } {
  if (moduleType(node)) init.mode = 'cors';
  return init;
}

// Runs a connected script element that has not started yet: a source from
// the host when it has a `src`, and its own text otherwise.
export function prepare(node: ConnNode): void {
  if (node === null || typeof node !== 'object' || node.nodeType !== 1) {
    return;
  }
  if (node.localName !== 'script') {
    return;
  }
  var space = node.namespaceURI;
  if (space !== XHTML && space !== SVG) {
    return;
  }
  if (zipHost.__zipScriptHasStarted(node) === true) {
    return;
  }
  if (node.isConnected !== true) {
    return;
  }
  if (
    typeof zipHost.__zipStreamPrepareScript === 'function' &&
    zipHost.__zipStreamPrepareScript(node) === true
  ) {
    return;
  }
  var isModule = moduleType(node);
  if (!classicType(node) && !isModule) {
    return;
  }
  var external = externalSource(node);
  if (external !== null) {
    if (
      typeof zipHost.__zipCSPAllowScript === 'function' &&
      zipHost.__zipCSPAllowScript(node, external, null) === false
    ) {
      zipHost.__zipScriptMarkStarted(node);
      fireScriptErrorLater(node);
      return;
    }
    // A script with a source loads and runs asynchronously, not inside the
    // tree write: a synchronous XHR that follows the insertion still reaches
    // its end before the script runs. While the parser runs, the load waits
    // for the end of the parse so the body and the elements after the
    // script exist when it executes.
    zipHost.__zipScriptMarkStarted(node);
    var task = externalTask(node);
    if (PARSING > 0) {
      DEFERRED_EXTERNAL.push(task);
    } else {
      task();
    }
    return;
  }
  var text = scriptText(node);
  if (text === '') {
    return;
  }
  zipHost.__zipScriptMarkStarted(node);
  if (
    typeof zipHost.__zipCSPAllowScript === 'function' &&
    zipHost.__zipCSPAllowScript(node, null, text) === false
  ) {
    fireScriptErrorLater(node);
    return;
  }
  var inlineDocument = (node.ownerDocument || globalThis.document) as ConnDocument;
  if (inlineDocument !== null && inlineDocument !== undefined) {
    inlineDocument.__zipCurrentScriptURL = '';
  }
  if (isModule) {
    runModule(node, text, inlineDocument);
  } else {
    run(node, text);
  }
}

// Runs the text as a module script of the realm of the document of `node`.
// A module script that throws leaves the rest of the insertion alone.
export function runModule(
  node: ConnNode,
  text: string,
  document: ConnDocument | null | undefined,
): void {
  var view =
    document === null || document === undefined
      ? null
      : (document.defaultView as unknown as ConnView | null);
  var savedImportPolicy = zipHost.__zipScriptImportPolicy as unknown as string | undefined;
  var ownImportPolicy = '';
  try {
    ownImportPolicy = referrerPolicyFor(node);
  } catch (error) {}
  (zipHost as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy =
    ownImportPolicy;
  var scriptDocument: ConnDocument | null = null;
  if (
    document !== null &&
    document !== undefined &&
    typeof zipHost.__zipEnterCurrentScript === 'function'
  ) {
    scriptDocument = zipHost.__zipEnterCurrentScript(node) as ConnDocument | null;
  }
  try {
    // Get the base URL for resolving imports
    var base = document && document.baseURI ? document.baseURI : '';
    if (!base && typeof globalThis.location === 'object' && globalThis.location.href) {
      base = globalThis.location.href;
    }
    // Get the page URL
    var page = document && document.URL ? document.URL : '';
    if (!page && typeof globalThis.location === 'object' && globalThis.location.href) {
      page = globalThis.location.href;
    }
    var runner = zipHost.__zipEvalModuleScript;
    if (typeof runner === 'function') {
      var result = runner(node, text, base, page, ownImportPolicy);
      if (result !== undefined && result !== null) {
        throw new Error(String(result));
      }
    } else {
      throw new Error('Module evaluation not supported');
    }
  } catch (error) {
    report(error, view);
  } finally {
    if (scriptDocument !== null && typeof zipHost.__zipLeaveCurrentScript === 'function') {
      zipHost.__zipLeaveCurrentScript(scriptDocument);
    }
    if (savedImportPolicy === undefined) {
      delete (zipHost as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy;
    } else {
      (zipHost as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy =
        savedImportPolicy;
    }
  }
}

// Runs the text as a classic script of the realm of the document of `node`.
// A script that throws leaves the rest of the insertion alone.

export function run(node: ConnNode, text: string): void {
  var document = (node.ownerDocument || globalThis.document) as ConnDocument;
  var view =
    document === null || document === undefined
      ? null
      : (document.defaultView as unknown as ConnView | null);
  var savedImportPolicy = zipHost.__zipScriptImportPolicy as unknown as string | undefined;
  var ownImportPolicy = '';
  try {
    ownImportPolicy = referrerPolicyFor(node);
  } catch (error) {}
  (zipHost as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy =
    ownImportPolicy;
  var scriptDocument: ConnDocument | null = null;
  if (
    document !== null &&
    document !== undefined &&
    typeof zipHost.__zipEnterCurrentScript === 'function'
  ) {
    scriptDocument = zipHost.__zipEnterCurrentScript(node) as ConnDocument | null;
  }
  try {
    var runner = windowState(globalThis)['evalTrusted'];
    if (typeof runner === 'function') {
      (runner as (source: string) => unknown)(text);
    } else if (view !== null && view !== undefined && typeof view.eval === 'function') {
      view.eval(text);
    } else {
      (0, eval)(text);
    }
  } catch (error) {
    report(error, view);
  } finally {
    if (scriptDocument !== null && typeof zipHost.__zipLeaveCurrentScript === 'function') {
      zipHost.__zipLeaveCurrentScript(scriptDocument);
    }
    if (savedImportPolicy === undefined) {
      delete (zipHost as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy;
    } else {
      (zipHost as unknown as { __zipScriptImportPolicy?: string }).__zipScriptImportPolicy =
        savedImportPolicy;
    }
  }
}
