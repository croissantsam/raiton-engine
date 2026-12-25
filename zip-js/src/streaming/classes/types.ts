export interface StreamInfo {
  external: boolean;
  url: string;
  classic: boolean;
  module: boolean;
  defer: boolean;
  async: boolean;
}
export interface ScriptElementLike extends Element {
  text?: string;
  type?: string;
}
export interface EventLikeObject {
  type: string;
  message?: string;
  cancelable?: boolean;
}
export interface DeferredItem {
  node: ScriptElementLike;
  url?: string | null;
}
export interface StreamControl {
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
  receiver: Element;
}
export interface TrustedBase {
  __zipTrustedKind: string;
  __zipTrustedValue: string;
}
export interface PolicyCallbacks {
  createHTML?: (this: unknown, ...args: unknown[]) => unknown;
  createScript?: (this: unknown, ...args: unknown[]) => unknown;
  createScriptURL?: (this: unknown, ...args: unknown[]) => unknown;
  createParserOptions?: (this: unknown, ...args: unknown[]) => unknown;
  [key: string]: ((this: unknown, ...args: unknown[]) => unknown) | undefined;
}
export interface TrustedPolicy {
  __zipPolicyName: string;
  __zipPolicyCallbacks: PolicyCallbacks;
  createHTML?: (input: unknown) => unknown;
  createScript?: (input: unknown) => unknown;
  createScriptURL?: (input: unknown) => unknown;
  createParserOptions?: (options: unknown, type: string, sink: string) => unknown;
}
export interface SanitizerLike {
  __zipSanitizerConfig?: Record<string, unknown>;
}

export interface VettingOptions {
  runScripts?: unknown;
  sanitizer?: unknown;
}

export interface ParserOptionsArgument {
  runScripts: boolean;
  sanitizer?: unknown;
}

export interface ViewGlobals {
  TypeError?: new (message: string) => Error;
  DOMException?: new (message: string, name: string) => Error;
  WritableStream?: typeof WritableStream;
}

export interface StreamCreateResult {
  clear?: boolean;
  clearTarget?: Element | null | undefined;
  removeReceiver?: boolean;
  handle: unknown;
}
