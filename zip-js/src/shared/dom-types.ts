// Loose structural types for DOM objects read by engine helpers.
//
// The helpers in `src/accessibility/` and `src/input.ts` inspect DOM objects
// through methods and properties that the generated WebIDL declarations type
// strictly. These structural views keep the helpers readable without exposing
// any new interface to page scripts.

export interface ElList {
  length: number;
  [index: number]: El;
}

export interface Doc {
  nodeType?: number;
  defaultView?: unknown;
  getElementById?: (id: string) => El | null;
  querySelectorAll?: (selector: string) => ElList;
}

export interface El {
  [key: string]: unknown;
  nodeType?: number;
  localName?: unknown;
  namespaceURI?: unknown;
  parentElement?: El | null;
  parentNode?: El | null;
  children?: ElList;
  childNodes?: ElList;
  ownerDocument?: Doc | null;
  shadowRoot?: El | null;
  host?: El | null;
  textContent?: unknown;
  data?: unknown;
  value?: unknown;
  type?: unknown;
  selected?: unknown;
  options?: ElList;
  attributes?: ArrayLike<{ name?: unknown }>;
  isConnected?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  tagName?: unknown;
  style?: unknown;
  getAttribute(name: string): string | null;
  setAttribute?(name: string, value: string): void;
  removeAttribute?(name: string): void;
  hasAttribute(name: string): boolean;
  querySelectorAll(selector: string): ElList;
  querySelector(selector: string): El | null;
  matches(selector: string): boolean;
  getRootNode?(): El | Doc;
  contains?(other: El): boolean;
  assignedNodes?(options?: unknown): ElList;
  focus?(): void;
  blur?(): void;
  dispatchEvent(event: unknown): boolean;
  setRangeText?(text: string, start: number, end: number, mode: string): void;
  setSelectionRange?(start: number, end: number): void;
}
