// The `Worklet` interface and the CSS paint, layout and animation worklets.
//
// `CSS.paintWorklet`, `CSS.layoutWorklet` and `CSS.animationWorklet` are one
// instance of their interface each, with `addModule` on `Worklet.prototype`.
// A module is fetched with the worklet destination, the credentials mode of
// the call and the document referrer policy, then evaluated in a private
// worklet global scope.

import { host as zipHost } from 'zip:host';
import {
  loadWorkletModules,
  workletAbortError,
  type WorkletLoadOptions,
} from '../../../../shared/worklet-modules';

export interface WorkletInstance {
  _kind: string;
  _destination: string;
  _modules: Record<string, boolean>;
  _scope: Record<string, unknown>;
}

export function Worklet(this: unknown): never {
  throw new TypeError('Illegal constructor');
}

function addModule(this: WorkletInstance, url: unknown, options?: unknown): Promise<void> {
  if (arguments.length < 1) {
    return Promise.reject(
      new TypeError("Failed to execute 'addModule': 1 argument required, but only 0 present."),
    );
  }
  var state = this;
  if (
    state === null ||
    typeof state !== 'object' ||
    typeof state._kind !== 'string' ||
    state._modules === undefined
  ) {
    return Promise.reject(new TypeError('Illegal invocation'));
  }
  var credentials = 'same-origin';
  if (options !== undefined && options !== null && typeof options === 'object') {
    var given = (options as { credentials?: unknown }).credentials;
    if (given !== undefined) {
      var text = String(given);
      if (text !== 'omit' && text !== 'same-origin' && text !== 'include') {
        return Promise.reject(
          new TypeError("Failed to execute 'addModule': invalid credentials mode."),
        );
      }
      credentials = text;
    }
  } else if (options !== undefined && options !== null) {
    return Promise.reject(new TypeError("Failed to execute 'addModule': invalid options."));
  }
  var doc: Document | null = typeof document === 'undefined' ? null : document;
  var base =
    (doc && (doc.URL || doc.baseURI)) ||
    (typeof location === 'object' && location && location.href) ||
    '';
  var href: string;
  try {
    href = new URL(String(url), base).href;
  } catch (error) {
    return Promise.reject(new DOMException("Failed to parse 'moduleURL'.", 'SyntaxError'));
  }
  if (state._modules[href] === true) {
    return Promise.resolve();
  }
  var loadOptions: WorkletLoadOptions = {
    destination: state._destination,
    credentials: credentials,
    document: doc,
    base: base,
  };
  return loadWorkletModules(href, loadOptions).then(
    function (graph) {
      graph.run(state._scope);
      for (var index = 0; index < graph.modules.length; index++) {
        state._modules[graph.modules[index]!.url] = true;
      }
    },
    function (error: unknown) {
      if (error instanceof Error || error instanceof DOMException) {
        throw error;
      }
      throw workletAbortError();
    },
  );
}

Object.defineProperty(Worklet.prototype, 'addModule', {
  value: addModule,
  writable: true,
  enumerable: true,
  configurable: true,
});
Object.defineProperty(Worklet.prototype, Symbol.toStringTag, {
  value: 'Worklet',
  configurable: true,
});

function workletConstructor(name: string): {
  prototype: object;
  toString: () => string;
  new (): never;
} {
  var ctor = function (this: unknown): never {
    throw new TypeError('Illegal constructor');
  };
  ctor.prototype = Object.create(Worklet.prototype);
  Object.defineProperty(ctor.prototype, 'constructor', {
    value: ctor,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(ctor.prototype, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
  Object.defineProperty(ctor, 'name', { value: name, configurable: true });
  return ctor as unknown as {
    prototype: object;
    toString: () => string;
    new (): never;
  };
}

export var PaintWorklet = workletConstructor('PaintWorklet');
export var LayoutWorklet = workletConstructor('LayoutWorklet');
export var AnimationWorklet = workletConstructor('AnimationWorklet');

function workletScope(kind: string): Record<string, unknown> {
  var scope: Record<string, unknown> = Object.create(null);
  scope['globalThis'] = scope;
  scope['self'] = scope;
  scope['kind'] = kind;
  if (typeof console === 'object' && console !== null) scope['console'] = console;
  scope['registerAnimator'] = function () {};
  scope['registerPaint'] = function () {};
  scope['registerLayout'] = function () {};
  scope['postMessage'] = function () {};
  return scope;
}

export function makeWorklet(kind: string): WorkletInstance {
  var ctor = kind === 'paint' ? PaintWorklet : kind === 'layout' ? LayoutWorklet : AnimationWorklet;
  var destination =
    kind === 'paint' ? 'paintworklet' : kind === 'layout' ? 'layoutworklet' : 'animationworklet';
  var worklet = Object.create(ctor.prototype) as WorkletInstance;
  Object.defineProperties(worklet, {
    _kind: { value: kind, configurable: true },
    _destination: { value: destination, configurable: true },
    _modules: { value: Object.create(null), configurable: true },
    _scope: { value: workletScope(kind), configurable: true },
  });
  return worklet;
}

export function installWorklets(): void {
  var g = globalThis as unknown as Record<string, unknown>;
  var define = function (name: string, value: unknown): void {
    if (typeof g[name] === 'function') return;
    Object.defineProperty(globalThis, name, {
      value: value,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  };
  define('Worklet', Worklet);
  define('PaintWorklet', PaintWorklet);
  define('LayoutWorklet', LayoutWorklet);
  define('AnimationWorklet', AnimationWorklet);
  void zipHost;
}
