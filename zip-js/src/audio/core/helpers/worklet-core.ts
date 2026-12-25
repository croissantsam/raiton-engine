import { host as zipHost } from 'zip:host';
import { loadWorkletModules } from '../../../shared/worklet-modules';
import { MOST_POSITIVE_FLOAT, __audioInternal, audioDomError, audioTypeError, f32 } from './base';
import { BaseAudioContext } from './base-context';
import type {
  AudioParamDescriptorRecord,
  AudioWorkletInstance,
  WorkletParamDescriptor,
  WorkletScope,
  WorkletState,
} from './types';
import { workletPortPair } from './worklet-port';
import { AudioWorkletProcessor } from './worklet-processor';

export function workletValidateDescriptors(constructor: unknown): WorkletParamDescriptor[] {
  var value: unknown;
  try {
    value = (constructor as { parameterDescriptors?: unknown }).parameterDescriptors;
  } catch (error) {
    throw error;
  }
  if (value === undefined) {
    return [];
  }
  if (
    value === null ||
    (typeof value !== 'object' && typeof value !== 'function') ||
    typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] !== 'function'
  ) {
    throw audioTypeError('parameterDescriptors must be an iterable');
  }
  var list: WorkletParamDescriptor[] = [];
  var names: Record<string, boolean> = Object.create(null);
  for (var item of value as Iterable<unknown>) {
    if (item === null || typeof item !== 'object') {
      throw audioTypeError('A parameter descriptor must be an object');
    }
    var name = (item as AudioParamDescriptorRecord).name;
    if (typeof name !== 'string' || name.length === 0) {
      throw audioTypeError('A parameter descriptor needs a non-empty name');
    }
    if (names[name] === true) {
      throw audioDomError('NotSupportedError', 'The parameter name is duplicated');
    }
    names[name] = true;
    var defaultValue =
      (item as AudioParamDescriptorRecord).defaultValue === undefined
        ? 0
        : Number((item as AudioParamDescriptorRecord).defaultValue);
    var minValue =
      (item as AudioParamDescriptorRecord).minValue === undefined
        ? -MOST_POSITIVE_FLOAT
        : Number((item as AudioParamDescriptorRecord).minValue);
    var maxValue =
      (item as AudioParamDescriptorRecord).maxValue === undefined
        ? MOST_POSITIVE_FLOAT
        : Number((item as AudioParamDescriptorRecord).maxValue);
    if (!isFinite(defaultValue) || !isFinite(minValue) || !isFinite(maxValue)) {
      throw audioDomError('InvalidStateError', 'The parameter range is not finite');
    }
    if (defaultValue < minValue || defaultValue > maxValue) {
      throw audioDomError('InvalidStateError', 'The default value is outside the parameter range');
    }
    var rate =
      (item as AudioParamDescriptorRecord).automationRate === undefined
        ? 'a-rate'
        : (item as AudioParamDescriptorRecord).automationRate;
    if (rate !== 'a-rate' && rate !== 'k-rate') {
      throw audioTypeError('The automation rate is not valid');
    }
    list.push({
      name: name,
      defaultValue: f32(defaultValue),
      minValue: f32(minValue),
      maxValue: f32(maxValue),
      automationRate: rate as string,
    });
  }
  return list;
}

export function workletRegisterProcessor(
  state: WorkletState,
  name: unknown,
  constructor: unknown,
): void {
  if (arguments.length < 2) {
    throw audioTypeError("Failed to execute 'registerProcessor': 2 arguments required");
  }
  if (typeof name !== 'string') {
    throw audioTypeError('The processor name must be a string');
  }
  if (name.length === 0) {
    throw audioDomError('NotSupportedError', 'The processor name must not be empty');
  }
  if (typeof constructor !== 'function') {
    throw audioTypeError('The processor constructor must be a function');
  }
  try {
    Reflect.construct(function () {}, [], constructor);
  } catch (error) {
    throw audioTypeError('The processor constructor is not a constructor');
  }
  if (Object.prototype.hasOwnProperty.call(state.processors, name)) {
    throw audioDomError('NotSupportedError', 'The processor name is already registered');
  }
  var descriptors = workletValidateDescriptors(constructor);
  state.processors[name] = {
    constructor: constructor as new (...args: unknown[]) => unknown,
    descriptors: descriptors,
    filename: state.moduleUrl,
  };
}
export function workletReadModuleSource(url: string, base?: string): unknown {
  if (url.indexOf('blob:') === 0) {
    if (
      typeof zipHost.__zipObjectUrl !== 'function' ||
      typeof Blob !== 'function' ||
      typeof (Blob as unknown as { __bytes?: unknown }).__bytes !== 'function'
    ) {
      return undefined;
    }
    var blob = zipHost.__zipObjectUrl(url);
    if (blob === undefined || blob === null) {
      return undefined;
    }
    try {
      var bytes = new Uint8Array(
        (Blob as unknown as { __bytes: (b: unknown) => ArrayBufferLike }).__bytes(blob),
      );
      return new TextDecoder('utf-8').decode(bytes);
    } catch (error) {
      return undefined;
    }
  }
  if (typeof zipHost.__zipAudioWorkletLoad !== 'function') {
    return undefined;
  }
  return zipHost.__zipAudioWorkletLoad(url, base === undefined ? '' : base);
}

export function Worklet(this: unknown): never {
  throw audioTypeError('Illegal constructor');
}
Worklet.prototype = Object.create(Object.prototype);
Worklet.prototype.constructor = Worklet;

export function AudioWorklet(
  this: AudioWorkletInstance,
  context: BaseAudioContext,
  token: unknown,
) {
  if (token !== __audioInternal) {
    throw audioTypeError('Illegal constructor');
  }
  this._context = context;
  this._processors = Object.create(null);
  this._modules = [];
  var shared = workletPortPair();
  shared[0]._audioContext = context;
  shared[1]._audioContext = context;
  this._port = shared[0];
  var state: WorkletState = {
    context: context,
    processors: this._processors,
    moduleUrl: '',
    sharedPort: shared[1],
  };
  this._state = state;
  var scope: WorkletScope = Object.create(null);
  Object.defineProperty(scope, 'currentFrame', {
    get: function () {
      return context._frame;
    },
    configurable: true,
  });
  Object.defineProperty(scope, 'currentTime', {
    get: function () {
      return context._frame / context._sampleRate;
    },
    configurable: true,
  });
  Object.defineProperty(scope, 'sampleRate', {
    get: function () {
      return context._sampleRate;
    },
    configurable: true,
  });
  Object.defineProperty(scope, 'renderQuantumSize', {
    get: function () {
      return context._quantum;
    },
    configurable: true,
  });
  scope.AudioWorkletProcessor = AudioWorkletProcessor;
  // The worklet scope exposes the two exception interfaces of its realm.
  var realm = globalThis as unknown as {
    DOMException?: unknown;
    QuotaExceededError?: unknown;
  };
  (scope as unknown as Record<string, unknown>)['DOMException'] = realm.DOMException;
  (scope as unknown as Record<string, unknown>)['QuotaExceededError'] = realm.QuotaExceededError;
  scope.registerProcessor = function (name: unknown, constructor: unknown) {
    workletRegisterProcessor(state, name, constructor);
  };
  scope.port = state.sharedPort;
  scope.postMessage = function () {};
  scope.globalThis = scope;
  scope.self = scope;
  this._scope = scope;
}
AudioWorklet.prototype = Object.create(Worklet.prototype);
AudioWorklet.prototype.constructor = AudioWorklet;
Object.defineProperty(AudioWorklet.prototype, 'port', {
  get: function (this: AudioWorkletInstance) {
    return this._port;
  },
  configurable: true,
});
export function workletCheckModuleImports(
  source: unknown,
  base: string,
  doc: Document | null,
): boolean {
  if (typeof source !== 'string' || typeof zipHost.__zipCSPAllowFetch !== 'function') {
    return true;
  }
  var pattern = /import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]\s*(?:with\s*\{([^}]*)\})?/g;
  var match;
  while ((match = pattern.exec(source)) !== null) {
    var attributes = match[2] || '';
    var typeMatch = /type\s*:\s*['"]([^'"]+)['"]/.exec(attributes);
    var kind = typeMatch ? typeMatch[1]!.toLowerCase() : 'javascript';
    var target;
    try {
      target = new URL(match[1]!, base).href;
    } catch (error) {
      continue;
    }
    if (
      typeof zipHost.__zipMixedContentURL === 'function' &&
      zipHost.__zipMixedContentURL(target, 'script', doc) === null
    ) {
      return false;
    }
    if (kind !== 'json' && kind !== 'text' && kind !== 'css') continue;
    var directive = kind === 'css' ? 'style-src-elem' : 'connect-src';
    if (
      doc &&
      typeof zipHost.__zipCSPAllowFetch === 'function' &&
      zipHost.__zipCSPAllowFetch(doc, directive, target, {}) === false
    ) {
      return false;
    }
  }
  return true;
}

Worklet.prototype.addModule = function (
  this: AudioWorkletInstance,
  url: unknown,
  options?: unknown,
): unknown {
  var audioWorklet: AudioWorkletInstance = this;
  var state = this._state;
  if (arguments.length < 1) {
    return Promise.reject(
      audioTypeError("Failed to execute 'addModule': 1 argument required, but only 0 present."),
    );
  }
  var credentials = 'same-origin';
  if (options !== undefined && options !== null && typeof options === 'object') {
    var given = (options as { credentials?: unknown }).credentials;
    if (given !== undefined) {
      var text = String(given);
      if (text !== 'omit' && text !== 'same-origin' && text !== 'include') {
        return Promise.reject(audioTypeError('Invalid credentials mode'));
      }
      credentials = text;
    }
  } else if (options !== undefined && options !== null) {
    return Promise.reject(audioTypeError('Invalid options'));
  }
  var doc: Document | null = typeof document === 'undefined' ? null : document;
  var base: string =
    (doc && (doc.URL || doc.baseURI)) ||
    (typeof location === 'object' && location && location.href) ||
    '';
  var href: string;
  try {
    href = new URL(String(url), base).href;
  } catch (error) {
    return Promise.reject(audioDomError('SyntaxError', "Failed to parse 'moduleURL'."));
  }
  if (audioWorklet._modules.indexOf(href) !== -1) {
    return Promise.resolve();
  }
  var loadOptions = {
    destination: 'audioworklet',
    credentials: credentials,
    document: doc,
    base: base,
    validate: function (source: string, moduleUrl: string): boolean {
      return workletCheckModuleImports(source, moduleUrl, doc);
    },
  };
  return loadWorkletModules(href, loadOptions).then(
    function (graph) {
      var previous = state.moduleUrl;
      state.moduleUrl = href;
      try {
        graph.run(audioWorklet._scope);
      } finally {
        state.moduleUrl = previous;
      }
      for (var index = 0; index < graph.modules.length; index++) {
        var loaded = graph.modules[index]!.url;
        if (audioWorklet._modules.indexOf(loaded) === -1) audioWorklet._modules.push(loaded);
      }
    },
    function (error: unknown) {
      if (error instanceof Error || error instanceof DOMException) {
        throw error;
      }
      throw audioDomError('AbortError', 'The worklet module could not be loaded');
    },
  );
};
Object.defineProperty(AudioWorklet.prototype, Symbol.toStringTag, {
  value: 'AudioWorklet',
  configurable: true,
});
