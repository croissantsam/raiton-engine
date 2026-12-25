import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
import type { DeferredItem, EventLikeObject, ScriptElementLike, StreamInfo } from './types';
import { STREAM_CONTROLS, STREAM_PENDING_SCRIPTS } from './state';
import { errorFor } from './streaming';

export function streamScriptInfo(node: Element): StreamInfo | null {
  if (
    node === null ||
    typeof node !== 'object' ||
    node.nodeType !== 1 ||
    node.localName !== 'script'
  ) {
    return null;
  }
  var type = node.getAttribute('type');
  var typeText = type === null ? '' : String(type).trim().toLowerCase();
  var classic =
    typeText === '' ||
    typeText === 'text/javascript' ||
    typeText === 'application/javascript' ||
    typeText === 'application/ecmascript' ||
    typeText === 'application/x-ecmascript' ||
    typeText === 'application/x-javascript' ||
    typeText === 'text/ecmascript' ||
    typeText === 'text/javascript1.0' ||
    typeText === 'text/javascript1.1' ||
    typeText === 'text/javascript1.2' ||
    typeText === 'text/javascript1.3' ||
    typeText === 'text/javascript1.4' ||
    typeText === 'text/javascript1.5' ||
    typeText === 'text/jscript' ||
    typeText === 'text/livescript' ||
    typeText === 'text/x-ecmascript' ||
    typeText === 'text/x-javascript';
  var module = typeText === 'module';
  var src = node.getAttribute('src');
  if (
    (src === null || String(src).trim() === '') &&
    node.namespaceURI === 'http://www.w3.org/2000/svg' &&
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
  var external = false;
  var url = '';
  if (src !== null && String(src).trim() !== '') {
    external = true;
    var source = String(src).trim();
    try {
      var document = node.ownerDocument || globalThis.document;
      var base = document === null || document === undefined ? undefined : document.baseURI;
      if (typeof base === 'string' && base !== '' && typeof URL === 'function') {
        url = new URL(source, base).href;
      } else if (typeof URL === 'function') {
        url = new URL(source).href;
      } else {
        url = source;
      }
    } catch (ignored) {
      url = source;
    }
  }
  return {
    external: external,
    url: url,
    classic: classic,
    module: module,
    defer: node.hasAttribute('defer'),
    async: node.hasAttribute('async'),
  };
}
(
  zipHost as unknown as { __zipStreamScriptInfo: (node: Element) => StreamInfo | null }
).__zipStreamScriptInfo = streamScriptInfo;

(
  zipHost as unknown as {
    __zipStreamNoteInserted: (nodes: ArrayLike<Element> | null | undefined) => void;
  }
).__zipStreamNoteInserted = function (nodes: ArrayLike<Element> | null | undefined) {
  if (nodes === null || nodes === undefined) return;
  for (var index = 0; index < nodes.length; index++) {
    var node = nodes[index]!;
    if (node && node.nodeType === 1 && node.localName === 'script' && node.isConnected !== true) {
      STREAM_PENDING_SCRIPTS.add(node);
    }
  }
};
(
  zipHost as unknown as {
    __zipStreamEvalScript: (
      node: ScriptElementLike,
      text: string,
      ignoreWrites: boolean,
    ) => string | null;
  }
).__zipStreamEvalScript = function (
  node: ScriptElementLike,
  text: string,
  ignoreWrites: boolean,
): string | null {
  var doc = node && node.ownerDocument ? node.ownerDocument : globalThis.document;
  var view = doc && doc.defaultView ? doc.defaultView : globalThis;
  var scriptDoc = null;
  if (doc && typeof zipHost.__zipEnterCurrentScript === 'function') {
    scriptDoc = zipHost.__zipEnterCurrentScript(node);
  }
  var previousIgnore = (
    zipHost as unknown as { __zipIgnoreDestructiveWrites?: boolean | undefined }
  ).__zipIgnoreDestructiveWrites;
  if (ignoreWrites)
    (
      zipHost as unknown as { __zipIgnoreDestructiveWrites?: boolean | undefined }
    ).__zipIgnoreDestructiveWrites = true;
  try {
    var runner = windowState(globalThis)['evalTrusted'];
    if (typeof runner === 'function') (runner as (source: string) => unknown)(text);
    else if (view && typeof view.eval === 'function') view.eval(text);
    else (0, eval)(text);
    return null;
  } catch (error) {
    return String(
      error && (error as { message?: unknown }).message !== undefined
        ? (error as { message?: unknown }).message
        : error,
    );
  } finally {
    if (ignoreWrites)
      (
        zipHost as unknown as { __zipIgnoreDestructiveWrites?: boolean | undefined }
      ).__zipIgnoreDestructiveWrites = previousIgnore;
    if (scriptDoc !== null && typeof zipHost.__zipLeaveCurrentScript === 'function') {
      zipHost.__zipLeaveCurrentScript(scriptDoc);
    }
  }
};
(
  zipHost as unknown as { __zipStreamReportError: (message: unknown) => void }
).__zipStreamReportError = function (message: unknown) {
  var event: EventLikeObject;
  try {
    event = new Event('error', { cancelable: true }) as unknown as EventLikeObject;
    event.message = String(message);
  } catch (ignored) {
    event = { type: 'error', message: String(message) };
  }
  if (typeof globalThis.dispatchEvent === 'function') {
    try {
      globalThis.dispatchEvent(event as unknown as Event);
    } catch (ignored) {}
  }
};
(
  zipHost as unknown as { __zipStreamPrepareScript: (node: ScriptElementLike) => boolean }
).__zipStreamPrepareScript = function (node: ScriptElementLike) {
  if (!STREAM_PENDING_SCRIPTS.has(node)) return false;
  STREAM_PENDING_SCRIPTS.delete(node);
  if (zipHost.__zipScriptHasStarted(node) === true) return true;
  if (node.isConnected !== true) return true;
  var info = streamScriptInfo(node);
  if (info === null || (!info.classic && !info.module)) return true;
  if (!info.external) {
    var text = node.text;
    if (typeof text === 'string' && text !== '') {
      zipHost.__zipScriptMarkStarted(node);
      var message = zipHost.__zipStreamEvalScript(node, text, false);
      if (message !== null) zipHost.__zipStreamReportError(message);
    }
    return true;
  }
  zipHost.__zipScriptMarkStarted(node);
  loadStreamScript(
    info.url,
    function (text: string | null, contentType: string | null, nosniff: boolean) {
      if (text === null || text === undefined || text === '') return;
      if (node.isConnected !== true) return;
      var message = zipHost.__zipStreamEvalScript(node, text, true);
      if (message !== null) zipHost.__zipStreamReportError(message);
    },
  );
  return true;
};

function loadStreamScript(
  url: string,
  callback: (text: string | null, contentType: string | null, nosniff: boolean) => void,
): void {
  var settled = false;
  var timer: number | null = null;
  var done = function (text: string | null, contentType: string | null, nosniff: boolean) {
    if (settled) return;
    settled = true;
    if (timer !== null) clearTimeout(timer);
    callback(text, contentType, nosniff);
  };
  timer = setTimeout(function () {
    done(null, null, false);
  }, 1000);
  if (url.indexOf('data:') === 0) {
    var loaded =
      typeof zipHost.__zipLoadScriptSource === 'function'
        ? (zipHost.__zipLoadScriptSource(url) as unknown[] | null | undefined)
        : undefined;
    var text = loaded && typeof loaded[0] === 'string' ? (loaded[0] as string) : null;
    var contentType = loaded && loaded[1] !== undefined ? (loaded[1] as string) : null;
    var nosniff = loaded ? loaded[2] === true : false;
    void Promise.resolve().then(function () {
      done(text, contentType, nosniff);
    });
    return;
  }
  if (typeof globalThis.fetch !== 'function') {
    void Promise.resolve().then(function () {
      done(null, null, false);
    });
    return;
  }
  try {
    globalThis.fetch(url).then(
      function (response) {
        if (!response || response.ok === false) {
          done(null, null, false);
          return;
        }
        var contentType: string | null = null;
        try {
          contentType =
            response.headers && response.headers.get ? response.headers.get('content-type') : null;
        } catch (ignored) {}
        response.text().then(
          function (text: string) {
            done(text, contentType, false);
          },
          function () {
            done(null, null, false);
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

(
  zipHost as unknown as {
    __zipStreamFetchScript: (handle: unknown, token: string, url: string) => void;
  }
).__zipStreamFetchScript = function (handle: unknown, token: string, url: string) {
  loadStreamScript(
    url,
    function (text: string | null, contentType: string | null, nosniff: boolean) {
      if (typeof zipHost.__zipStreamScriptReady === 'function') {
        zipHost.__zipStreamScriptReady(handle, token, text, contentType, nosniff);
      }
    },
  );
};

(
  zipHost as unknown as { __zipStreamInlineReady: (handle: unknown, token: string) => void }
).__zipStreamInlineReady = function (handle: unknown, token: string) {
  queueMicrotask(function () {
    if (typeof zipHost.__zipStreamInlineReadyNative === 'function') {
      zipHost.__zipStreamInlineReadyNative(handle, token);
    }
  });
};

function streamImportMap(node: Element): Record<string, string> {
  var imports: Record<string, string> = {};
  try {
    var doc = node.ownerDocument;
    var maps = doc!.querySelectorAll('script[type="importmap"]');
    for (var index = 0; index < maps.length; index++) {
      var parsed = JSON.parse((maps[index] as unknown as { text: string }).text) as {
        imports?: Record<string, string>;
      } | null;
      var entries = parsed && parsed.imports ? parsed.imports : {};
      for (var key in entries) {
        if (Object.prototype.hasOwnProperty.call(entries, key)) imports[key] = entries[key]!;
      }
    }
  } catch (ignored) {}
  return imports;
}
function streamRewriteImports(source: string, imports: Record<string, string>): string {
  return source
    .replace(
      /(from\s*["'])([^"']+)(["'])/g,
      function (match: string, before: string, specifier: string, after: string): string {
        return imports[specifier] ? before + imports[specifier]! + after : match;
      },
    )
    .replace(
      /(import\s*["'])([^"']+)(["'])/g,
      function (match: string, before: string, specifier: string, after: string): string {
        return imports[specifier] ? before + imports[specifier]! + after : match;
      },
    );
}
function runStreamModule(item: DeferredItem, done: () => void): void {
  var execute = function (source: string | null | undefined) {
    if (typeof source !== 'string' || source === '') {
      done();
      return;
    }
    var imports = streamImportMap(item.node);
    var rewritten = streamRewriteImports(source, imports);
    var match = /import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/.exec(rewritten);
    if (!match) {
      var message = zipHost.__zipStreamEvalScript(item.node, rewritten, true);
      if (message !== null) zipHost.__zipStreamReportError(message);
      done();
      return;
    }
    var names = match[1]!
      .split(',')
      .map(function (name: string) {
        return name
          .trim()
          .split(/\s+as\s+/)
          .pop()!;
      })
      .filter(function (name: string) {
        return name !== '';
      });
    var specifier = match[2]!;
    var dependency = imports[specifier] || specifier;
    loadStreamScript(
      dependency,
      function (dependencySource: string | null, contentType: string | null, nosniff: boolean) {
        if (typeof dependencySource !== 'string') {
          done();
          return;
        }
        var exported = dependencySource.replace(
          /export\s+(const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g,
          '$1 $2',
        );
        var values: unknown;
        try {
          values = new Function(
            exported +
              '\nreturn {' +
              names
                .map(function (name: string) {
                  return name + ':' + name;
                })
                .join(',') +
              '};',
          )();
        } catch (error) {
          zipHost.__zipStreamReportError(
            error && (error as { message?: unknown }).message
              ? (error as { message?: unknown }).message
              : String(error),
          );
          done();
          return;
        }
        var state = windowState(globalThis);
        state['moduleValues'] = values;
        var prefix = names
          .map(function (name: string) {
            return (
              'var ' +
              name +
              ' = globalThis[Symbol.for("zip.window.state")].moduleValues[' +
              JSON.stringify(name) +
              '];'
            );
          })
          .join('');
        var rest = rewritten.replace(match![0], '');
        var result = zipHost.__zipStreamEvalScript(item.node, prefix + rest, true);
        delete state['moduleValues'];
        if (result !== null) zipHost.__zipStreamReportError(result);
        done();
      },
    );
  };
  if (item.url) {
    loadStreamScript(
      item.url,
      function (text: string | null, contentType: string | null, nosniff: boolean) {
        execute(text);
      },
    );
  } else {
    execute(item.node.text);
  }
}
(
  zipHost as unknown as { __zipStreamRunDeferred: (items: DeferredItem[]) => void }
).__zipStreamRunDeferred = function (items: DeferredItem[]) {
  function next(index: number): void {
    if (index >= items.length) {
      return;
    }
    var item = items[index]!;
    setTimeout(function () {
      if (item.node && item.node.type === 'module') {
        runStreamModule(item, function () {
          next(index + 1);
        });
        return;
      }
      loadStreamScript(
        item.url!,
        function (text: string | null, contentType: string | null, nosniff: boolean) {
          if (typeof zipHost.__zipStreamDeferredReady === 'function') {
            zipHost.__zipStreamDeferredReady(item.node, text, contentType, nosniff);
          }
          next(index + 1);
        },
      );
    }, 0);
  }
  next(0);
};

(
  zipHost as unknown as {
    __zipStreamFireScriptEvent: (node: Element | null | undefined, type: string) => void;
  }
).__zipStreamFireScriptEvent = function (node: Element | null | undefined, type: string) {
  if (node === null || typeof node !== 'object') {
    return;
  }
  var event = new Event(type);
  if (typeof node.dispatchEvent === 'function') {
    node.dispatchEvent(event);
  }
};

(
  zipHost as unknown as { __zipStreamFinishClose: (handle: unknown, result: unknown) => void }
).__zipStreamFinishClose = function (handle: unknown, result: unknown) {
  var pending = STREAM_CONTROLS.get(handle);
  if (pending === undefined) {
    return;
  }
  STREAM_CONTROLS.delete(handle);
  if (
    result !== null &&
    typeof result === 'object' &&
    (result as { __zipStreamError?: boolean }).__zipStreamError === true
  ) {
    try {
      errorFor(pending.receiver, result);
    } catch (error) {
      pending.reject(error);
      return;
    }
  }
  pending.resolve(undefined);
};
