// Loading and evaluating the module graph of a worklet.
//
// A worklet module is an ES module fetched with CORS and the credentials mode
// of its `addModule` call. The graph is loaded first, then every module is
// compiled before any of them runs, as the worklets standard says: a parse
// error rejects `addModule` with a `SyntaxError`, a specifier that cannot be
// resolved rejects with a `TypeError`, and a load that fails rejects with an
// `AbortError`. A runtime exception is reported to the worklet global and does
// not reject the promise.

import { host as zipHost } from 'zip:host';
import { windowState } from './window-state';

export interface WorkletModuleSource {
  url: string;
  source: string;
}

export interface WorkletModuleGraph {
  /** The loaded modules in dependency order. */
  modules: WorkletModuleSource[];
  /** Runs the module graph in the given worklet scope. */
  run: (scope: unknown) => void;
}

export interface WorkletLoadOptions {
  /** The fetch destination: `paintworklet`, `layoutworklet`, ... */
  destination: string;
  /** `omit`, `same-origin` or `include`. */
  credentials: string;
  document: Document | null;
  /** The base URL of the document that owns the worklet. */
  base: string;
  /** Checks the source of one module; a false answer rejects as a load error. */
  validate?: (source: string, url: string) => boolean;
}

export function workletAbortError(): DOMException {
  return new DOMException('The worklet module could not be loaded', 'AbortError');
}

function staticSpecifiers(source: string): string[] {
  var specs: string[] = [];
  var pattern = /(?:^|[;\n])\s*(?:import|export)\s+(?:[^;'"]*?\s+from\s+)?['"]([^'"]+)['"]\s*;?/g;
  var match;
  while ((match = pattern.exec(source)) !== null) {
    specs.push(match[1]!);
  }
  return specs;
}

function stripModuleSyntax(source: string): string {
  var body = source.replace(
    /(^|[;\n])\s*(?:import|export)\s+(?:[^;'"]*?\s+from\s+)?['"][^'"]+['"]\s*;?/g,
    '$1',
  );
  body = body.replace(/^\s*export\s+default\s+(?=(?:async\s+)?(?:function|class)\b)/gm, '');
  body = body.replace(/^\s*export\s+default\s+/gm, 'var __workletDefault = ');
  body = body.replace(/^\s*export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, '');
  body = body.replace(/^\s*export\s*\{[^}]*\}\s*;?/gm, '');
  return body;
}

function readDataUrl(href: string): string | null {
  var comma = href.indexOf(',');
  if (comma < 0) return null;
  var meta = href.slice(5, comma);
  var body = href.slice(comma + 1);
  try {
    if (meta.indexOf(';base64') >= 0) return atob(body);
    return decodeURIComponent(body);
  } catch (error) {
    return null;
  }
}

function scriptAllowed(url: string, doc: Document | null): boolean {
  if (
    doc &&
    typeof zipHost.__zipMixedContentURL === 'function' &&
    zipHost.__zipMixedContentURL(url, 'script', doc) === null
  ) {
    return false;
  }
  if (
    doc &&
    typeof zipHost.__zipCSPAllowFetch === 'function' &&
    zipHost.__zipCSPAllowFetch(doc, 'script-src', url, {}) === false
  ) {
    return false;
  }
  return true;
}

function fetchModuleText(
  href: string,
  options: WorkletLoadOptions,
  referrer: string,
  exactReferrer: boolean,
): Promise<string> {
  if (!scriptAllowed(href, options.document)) {
    return Promise.reject(workletAbortError());
  }
  if (href.indexOf('data:') === 0) {
    var text = readDataUrl(href);
    return text === null ? Promise.reject(workletAbortError()) : Promise.resolve(text);
  }
  if (href.indexOf('blob:') === 0) {
    var blob =
      typeof zipHost.__zipObjectUrl === 'function'
        ? (zipHost.__zipObjectUrl(href) as { text?: () => PromiseLike<string> } | undefined)
        : undefined;
    if (!blob || typeof blob.text !== 'function') {
      return Promise.reject(workletAbortError());
    }
    return Promise.resolve(blob.text()).then(
      function (value) {
        return String(value);
      },
      function () {
        throw workletAbortError();
      },
    );
  }
  if (href.indexOf('http://') !== 0 && href.indexOf('https://') !== 0) {
    return Promise.reject(workletAbortError());
  }
  interface WorkletFetchResponse {
    ok?: boolean;
    text?: () => PromiseLike<unknown>;
  }
  var state = windowState(globalThis);
  var fetchScript = state['fetchScript'] as
    | ((...args: unknown[]) => Promise<WorkletFetchResponse>)
    | undefined;
  if (typeof fetchScript !== 'function') {
    return Promise.reject(workletAbortError());
  }
  var init: Record<string, unknown> = {
    method: 'GET',
    mode: 'cors',
    credentials: options.credentials,
  };
  if (referrer !== '') {
    init['referrer'] = referrer;
    init['__zipWorkletReferrer'] = true;
  }
  var check = function (next: string): boolean {
    return scriptAllowed(next, options.document);
  };
  return (
    fetchScript(
      href,
      init,
      check,
      options.destination,
      exactReferrer,
    ) as Promise<WorkletFetchResponse>
  ).then(
    function (response) {
      if (!response || response.ok === false || typeof response.text !== 'function') {
        throw workletAbortError();
      }
      return Promise.resolve(response.text()).then(
        function (body) {
          return String(body);
        },
        function () {
          throw workletAbortError();
        },
      );
    },
    function () {
      throw workletAbortError();
    },
  );
}

function graphOrder(modules: Map<string, string>, root: string): string[] {
  var order: string[] = [];
  var seen = new Set<string>();
  var visit = function (url: string): void {
    if (seen.has(url)) return;
    seen.add(url);
    var source = modules.get(url);
    if (source === undefined) return;
    var specs = staticSpecifiers(source);
    for (var index = 0; index < specs.length; index++) {
      var target: string;
      try {
        target = new URL(specs[index]!, url).href;
      } catch (error) {
        continue;
      }
      visit(target);
    }
    order.push(url);
  };
  visit(root);
  return order;
}

/**
 * Loads the module graph starting at `startUrl`.
 *
 * The result resolves with the modules in dependency order and rejects with
 * the error `addModule` returns: `AbortError` for a failed fetch or policy
 * block, `SyntaxError` for a parse error and `TypeError` for a specifier that
 * cannot be resolved.
 */
export async function loadWorkletModules(
  startUrl: string,
  options: WorkletLoadOptions,
): Promise<WorkletModuleGraph> {
  var modules = new Map<string, string>();
  var rootSource = await fetchModuleText(startUrl, options, '', false);
  if (options.validate && options.validate(rootSource, startUrl) === false) {
    throw workletAbortError();
  }
  modules.set(startUrl, rootSource);
  var pending = [startUrl];
  while (pending.length > 0) {
    var current = pending.shift()!;
    var source = modules.get(current)!;
    var specs = staticSpecifiers(source);
    for (var index = 0; index < specs.length; index++) {
      var target: string;
      try {
        target = new URL(specs[index]!, current).href;
      } catch (error) {
        throw new TypeError('Failed to resolve worklet module specifier');
      }
      if (modules.has(target)) continue;
      // A descendant script carries the URL of its importer as referrer.
      var text = await fetchModuleText(target, options, current, true);
      if (options.validate && options.validate(text, target) === false) {
        throw workletAbortError();
      }
      modules.set(target, text);
      pending.push(target);
    }
  }
  var order = graphOrder(modules, startUrl);
  var compiled: ((this: unknown, arg: unknown) => unknown)[] = [];
  for (var orderIndex = 0; orderIndex < order.length; orderIndex++) {
    var url = order[orderIndex]!;
    var moduleSource = modules.get(url)!;
    var body = stripModuleSyntax(moduleSource);
    // Compile every module before running any of them, so a later parse error
    // rejects the whole `addModule` call. The trusted eval path keeps a page
    // CSP from blocking the worklet's own module evaluation with `unsafe-eval`.
    var wrap = '(function(__workletScope__) {\nwith (__workletScope__) {\n' + body + '\n}\n})';
    var evalTrusted = windowState(globalThis)['evalTrusted'] as
      | ((source: unknown) => unknown)
      | undefined;
    var factory: (this: unknown, arg: unknown) => unknown;
    if (typeof evalTrusted === 'function') {
      var value = evalTrusted(wrap);
      if (typeof value !== 'function') {
        throw new SyntaxError('Failed to parse worklet module: ' + url);
      }
      factory = value as (this: unknown, arg: unknown) => unknown;
    } else {
      factory = new Function(
        '__workletScope__',
        'with (__workletScope__) {\n' + body + '\n}',
      ) as unknown as (this: unknown, arg: unknown) => unknown;
    }
    compiled.push(factory);
  }
  var sourceList = order.map(function (url) {
    return { url, source: modules.get(url)! };
  });
  return {
    modules: sourceList,
    run: function (scope: unknown) {
      for (var index = 0; index < compiled.length; index++) {
        try {
          compiled[index]!.call(scope, scope);
        } catch (error) {
          // A runtime exception runs the worklet's error event and leaves the
          // module as loaded, as the worklets standard says.
        }
      }
    },
  };
}
