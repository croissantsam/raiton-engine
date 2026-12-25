import { host as zipHost } from 'zip:host';
import type {
  ParserOptionsArgument,
  PolicyCallbacks,
  TrustedBase,
  TrustedPolicy,
  VettingOptions,
} from './types';
import { TRUSTED_OPTIONS, trustedPolicies } from './state';

export function trustedValue(this: TrustedBase, kind: string, value: unknown) {
  this.__zipTrustedKind = kind;
  this.__zipTrustedValue = String(value);
}
trustedValue.prototype.toString = function (this: TrustedBase) {
  return this.__zipTrustedValue;
};
trustedValue.prototype.valueOf = function (this: TrustedBase) {
  return this.__zipTrustedValue;
};
export function TrustedHTML(this: TrustedBase, value: unknown) {
  if (!(this instanceof TrustedHTML)) throw new TypeError('Illegal constructor');
  trustedValue.call(this, 'TrustedHTML', value);
}
TrustedHTML.prototype = Object.create(trustedValue.prototype);
TrustedHTML.prototype.constructor = TrustedHTML;
export function TrustedScript(this: TrustedBase, value: unknown) {
  if (!(this instanceof TrustedScript)) throw new TypeError('Illegal constructor');
  trustedValue.call(this, 'TrustedScript', value);
}
TrustedScript.prototype = Object.create(trustedValue.prototype);
TrustedScript.prototype.constructor = TrustedScript;
export function TrustedScriptURL(this: TrustedBase, value: unknown) {
  if (!(this instanceof TrustedScriptURL)) throw new TypeError('Illegal constructor');
  trustedValue.call(this, 'TrustedScriptURL', value);
}
TrustedScriptURL.prototype = Object.create(trustedValue.prototype);
TrustedScriptURL.prototype.constructor = TrustedScriptURL;
export function TrustedHTMLParserOptions(this: TrustedBase, options: unknown) {
  if (!(this instanceof TrustedHTMLParserOptions)) throw new TypeError('Illegal constructor');
  TRUSTED_OPTIONS.set(this, options === undefined ? {} : options);
}
Object.defineProperty(TrustedHTMLParserOptions.prototype, Symbol.toStringTag, {
  value: 'TrustedHTMLParserOptions',
  configurable: true,
});
export function wrapTrusted(kind: string, value: unknown): TrustedBase {
  if (kind === 'createHTML')
    return new (TrustedHTML as unknown as new (value: unknown) => TrustedBase)(value);
  if (kind === 'createScript')
    return new (TrustedScript as unknown as new (value: unknown) => TrustedBase)(value);
  if (kind === 'createScriptURL')
    return new (TrustedScriptURL as unknown as new (value: unknown) => TrustedBase)(value);
  return new (TrustedHTMLParserOptions as unknown as new (value: unknown) => TrustedBase)(value);
}
export function makePolicy(name: string, rules: unknown): TrustedPolicy {
  var callbacks: PolicyCallbacks = {};
  if (rules !== undefined && rules !== null && typeof rules === 'object') {
    var names = ['createHTML', 'createScript', 'createScriptURL', 'createParserOptions'];
    for (var index = 0; index < names.length; index++) {
      var key = names[index]!;
      if (typeof (rules as Record<string, unknown>)[key] === 'function') {
        callbacks[key] = (rules as Record<string, unknown>)[key] as (
          this: unknown,
          ...args: unknown[]
        ) => unknown;
      }
    }
  }
  return {
    __zipPolicyName: name,
    __zipPolicyCallbacks: callbacks,
    createHTML: function (input: unknown) {
      if (callbacks.createHTML === undefined) {
        throw new TypeError("Policy '" + name + "' does not define createHTML");
      }
      return new (TrustedHTML as unknown as new (value: unknown) => TrustedBase)(
        callbacks.createHTML.call(undefined, String(input)),
      );
    },
    createScript: function (input: unknown) {
      if (callbacks.createScript === undefined) {
        throw new TypeError("Policy '" + name + "' does not define createScript");
      }
      return new (TrustedScript as unknown as new (value: unknown) => TrustedBase)(
        callbacks.createScript.call(undefined, String(input)),
      );
    },
    createScriptURL: function (input: unknown) {
      if (callbacks.createScriptURL === undefined) {
        throw new TypeError("Policy '" + name + "' does not define createScriptURL");
      }
      return new (TrustedScriptURL as unknown as new (value: unknown) => TrustedBase)(
        callbacks.createScriptURL.call(undefined, String(input)),
      );
    },
    createParserOptions: function (options: unknown, type: string, sink: string) {
      if (callbacks.createParserOptions === undefined) {
        throw new TypeError("Policy '" + name + "' does not define createParserOptions");
      }
      return new (TrustedHTMLParserOptions as unknown as new (value: unknown) => TrustedBase)(
        callbacks.createParserOptions.call(undefined, options, type, sink),
      );
    },
  };
}
export var trustedTypesObject = {
  createPolicy: function (name: unknown, rules: unknown) {
    var key = String(name);
    if (trustedPolicies.has(key)) {
      throw new TypeError("Policy with name '" + key + "' already exists");
    }
    var policy = makePolicy(key, rules);
    trustedPolicies.set(key, policy);
    return policy;
  },
};
(globalThis as unknown as { trustedTypes: unknown }).trustedTypes = trustedTypesObject;
(globalThis as unknown as { TrustedHTML: unknown }).TrustedHTML = TrustedHTML;
(globalThis as unknown as { TrustedScript: unknown }).TrustedScript = TrustedScript;
(globalThis as unknown as { TrustedScriptURL: unknown }).TrustedScriptURL = TrustedScriptURL;
(globalThis as unknown as { TrustedHTMLParserOptions: unknown }).TrustedHTMLParserOptions =
  TrustedHTMLParserOptions;

export function trustedTypesRequired(receiver: Element | null | undefined): boolean {
  if (
    (zipHost as unknown as { __zipTrustedTypesRequired?: boolean }).__zipTrustedTypesRequired ===
    true
  )
    return true;
  var document: Document | null | undefined = null;
  try {
    if (receiver !== null && receiver !== undefined) {
      document = (receiver.nodeType === 9 ? receiver : receiver.ownerDocument) as
        | Document
        | null
        | undefined;
    }
  } catch (ignored) {}
  if (document === null || document === undefined) return false;
  var metas: HTMLCollectionOf<HTMLMetaElement> | null = null;
  try {
    metas = (document.head || document).getElementsByTagName('meta');
  } catch (ignored) {}
  if (metas === null || metas === undefined) return false;
  for (var index = 0, metaCount = metas.length; index < metaCount; index++) {
    var meta = metas[index]!;
    var equiv = meta.getAttribute('http-equiv');
    if (equiv === null || String(equiv).trim().toLowerCase() !== 'content-security-policy') {
      continue;
    }
    var content = meta.getAttribute('content');
    if (content !== null && /require-trusted-types-for\s+'script'/i.test(String(content))) {
      (zipHost as unknown as { __zipTrustedTypesRequired?: boolean }).__zipTrustedTypesRequired =
        true;
      return true;
    }
  }
  return false;
}

export function streamSinkName(receiver: Element, name: string): string {
  var inside =
    name === 'streamHTML' ||
    name === 'streamHTMLUnsafe' ||
    name === 'streamAppendHTML' ||
    name === 'streamAppendHTMLUnsafe' ||
    name === 'streamPrependHTML' ||
    name === 'streamPrependHTMLUnsafe';
  if (!inside) return 'Node ' + name;
  var shadow = false;
  try {
    shadow = (receiver as unknown as { __zipShadowRoot?: boolean }).__zipShadowRoot === true;
  } catch (ignored) {}
  return (shadow ? 'ShadowRoot ' : 'Element ') + name;
}

export function trustedOptionsFor(
  receiver: Element,
  name: string,
  options: unknown,
): { options: unknown; changed: boolean } {
  if (!name.endsWith('Unsafe') || !trustedTypesRequired(receiver)) {
    return { options: options, changed: false };
  }
  if (options instanceof TrustedHTMLParserOptions) {
    return { options: TRUSTED_OPTIONS.get(options), changed: false };
  }
  var policy = trustedPolicies.get('default');
  if (policy === undefined || policy.__zipPolicyCallbacks.createParserOptions === undefined) {
    throw new TypeError('Trusted Types policy is required');
  }
  var wrapped = policy.createParserOptions(
    options,
    'TrustedHTMLParserOptions',
    streamSinkName(receiver, name),
  );
  return { options: TRUSTED_OPTIONS.get(wrapped), changed: false };
}
export function partialSinkName(receiver: Element, name: string): string {
  var inside =
    name.indexOf('appendHTML') === 0 ||
    name.indexOf('prependHTML') === 0 ||
    name.indexOf('setHTML') === 0;
  if (!inside) return 'Node ' + name;
  var shadow = false;
  try {
    shadow = (receiver as unknown as { __zipShadowRoot?: boolean }).__zipShadowRoot === true;
  } catch (ignored) {}
  return (shadow ? 'ShadowRoot ' : 'Element ') + name;
}
export function needsVetting(options: VettingOptions | null | undefined): boolean {
  if (options === null || options === undefined) return false;
  if (typeof options !== 'object' && typeof options !== 'function') return false;
  try {
    if (Boolean(options.runScripts)) return true;
  } catch (ignored) {}
  var hasSanitizer = false;
  var sanitizer: unknown = undefined;
  try {
    hasSanitizer = 'sanitizer' in options;
    sanitizer = options.sanitizer;
  } catch (ignored) {}
  if (!hasSanitizer || sanitizer === undefined || sanitizer === null) return false;
  if ((sanitizer as { __zipSanitizerConfig?: unknown }).__zipSanitizerConfig !== undefined)
    return true;
  if (typeof sanitizer === 'string') return true;
  if (typeof sanitizer === 'object' || typeof sanitizer === 'function') {
    for (var key in sanitizer) {
      if (Object.prototype.hasOwnProperty.call(sanitizer, key)) return true;
    }
    return false;
  }
  return true;
}
export function parserOptionsArgument(options: unknown): ParserOptionsArgument {
  var argument: ParserOptionsArgument = { runScripts: false };
  if (
    options !== null &&
    options !== undefined &&
    (typeof options === 'object' || typeof options === 'function')
  ) {
    try {
      if ('runScripts' in options)
        argument.runScripts = Boolean((options as { runScripts?: unknown }).runScripts);
      if (
        'sanitizer' in options &&
        (options as { sanitizer?: unknown }).sanitizer !== undefined &&
        (options as { sanitizer?: unknown }).sanitizer !== null
      ) {
        argument.sanitizer = (options as { sanitizer?: unknown }).sanitizer;
      }
    } catch (ignored) {}
  }
  return argument;
}
export function resolveCompliantParserOptions(
  receiver: Element,
  name: string,
  options: unknown,
): { trusted: boolean; options: unknown } {
  if (!trustedTypesRequired(receiver)) {
    return { trusted: false, options: options };
  }
  if (options instanceof TrustedHTMLParserOptions) {
    return { trusted: true, options: TRUSTED_OPTIONS.get(options) };
  }
  var policy = trustedPolicies.get('default');
  var callback = policy && policy.__zipPolicyCallbacks.createParserOptions;
  if (callback === undefined) {
    if (needsVetting(options as VettingOptions | null | undefined)) {
      throw new TypeError('Trusted Types policy is required');
    }
    return { trusted: false, options: options };
  }
  var value = callback(
    parserOptionsArgument(options),
    'TrustedHTMLParserOptions',
    partialSinkName(receiver, name),
  );
  if (
    value === null ||
    value === undefined ||
    (typeof value !== 'object' && typeof value !== 'function')
  ) {
    throw new TypeError('createParserOptions must return an object');
  }
  return { trusted: true, options: value };
}
export function compliantHTMLInput(input: unknown, sink: string): string {
  if (
    input !== null &&
    input !== undefined &&
    typeof input === 'object' &&
    (input as { __zipTrustedKind?: unknown }).__zipTrustedKind === 'TrustedHTML'
  ) {
    return (input as { __zipTrustedValue: string }).__zipTrustedValue;
  }
  var policy = trustedPolicies.get('default');
  var callback = policy && policy.__zipPolicyCallbacks.createHTML;
  if (callback === undefined) {
    throw new TypeError('Trusted Types policy is required');
  }
  var value = callback(String(input), 'TrustedHTML', sink);
  if (value === null || value === undefined) {
    throw new TypeError('createHTML must return a string');
  }
  return String(value);
}
(
  zipHost as unknown as {
    __zipResolvePartialInput: (
      receiver: Element,
      name: unknown,
      html: unknown,
      options: unknown,
    ) => { html: unknown; options: unknown };
  }
).__zipResolvePartialInput = function (
  receiver: Element,
  name: unknown,
  html: unknown,
  options: unknown,
) {
  if (typeof name !== 'string' || name.slice(-6) !== 'Unsafe') {
    return { html: html, options: options };
  }
  if (!trustedTypesRequired(receiver)) {
    return { html: html, options: options };
  }
  var resolved = resolveCompliantParserOptions(receiver, name, options);
  if (resolved.trusted) {
    return { html: String(html), options: resolved.options };
  }
  return {
    html: compliantHTMLInput(html, partialSinkName(receiver, name)),
    options: resolved.options,
  };
};
(
  zipHost as unknown as {
    __zipResolveParserOptions: (receiver: Element, name: string, options: unknown) => unknown;
  }
).__zipResolveParserOptions = function (receiver: Element, name: string, options: unknown) {
  if (!trustedTypesRequired(receiver)) return options;
  if (options instanceof TrustedHTMLParserOptions) return TRUSTED_OPTIONS.get(options);
  var policy = trustedPolicies.get('default');
  if (policy === undefined || policy.__zipPolicyCallbacks.createParserOptions === undefined) {
    return options;
  }
  var wrapped = policy.createParserOptions(
    options,
    'TrustedHTMLParserOptions',
    partialSinkName(receiver, name),
  );
  return TRUSTED_OPTIONS.get(wrapped);
};
