import { host as zipHost } from 'zip:host';
import type { CustomDefinition, CustomNode, CustomRegistryRecord, CustomState } from './types';

export var XHTML = 'http://www.w3.org/1999/xhtml';

// A valid custom element name: a lowercase ASCII letter, one hyphen, and no
// uppercase ASCII letter anywhere.
export var VALID = /^[a-z][^A-Z]*-[^A-Z]*$/;
// The names the standard keeps for its own use.
export var RESERVED: Record<string, boolean> = {
  'annotation-xml': true,
  'color-profile': true,
  'font-face': true,
  'font-face-src': true,
  'font-face-uri': true,
  'font-face-format': true,
  'font-face-name': true,
  'missing-glyph': true,
};

// The HTML tags that a customized built-in can extend.
export var BUILTIN: Record<string, boolean> = {
  a: true,
  abbr: true,
  address: true,
  area: true,
  article: true,
  aside: true,
  audio: true,
  b: true,
  base: true,
  bdi: true,
  bdo: true,
  blockquote: true,
  body: true,
  br: true,
  button: true,
  canvas: true,
  caption: true,
  cite: true,
  code: true,
  col: true,
  colgroup: true,
  data: true,
  datalist: true,
  dd: true,
  del: true,
  details: true,
  dfn: true,
  dialog: true,
  div: true,
  dl: true,
  dt: true,
  em: true,
  embed: true,
  fieldset: true,
  figcaption: true,
  figure: true,
  footer: true,
  form: true,
  h1: true,
  h2: true,
  h3: true,
  h4: true,
  h5: true,
  h6: true,
  head: true,
  header: true,
  hgroup: true,
  hr: true,
  html: true,
  i: true,
  iframe: true,
  img: true,
  input: true,
  ins: true,
  kbd: true,
  label: true,
  legend: true,
  li: true,
  link: true,
  main: true,
  map: true,
  mark: true,
  menu: true,
  meta: true,
  meter: true,
  nav: true,
  noscript: true,
  object: true,
  ol: true,
  optgroup: true,
  option: true,
  output: true,
  p: true,
  picture: true,
  pre: true,
  progress: true,
  q: true,
  rp: true,
  rt: true,
  ruby: true,
  s: true,
  samp: true,
  script: true,
  search: true,
  section: true,
  select: true,
  slot: true,
  small: true,
  source: true,
  span: true,
  strong: true,
  style: true,
  sub: true,
  summary: true,
  sup: true,
  table: true,
  tbody: true,
  td: true,
  template: true,
  textarea: true,
  tfoot: true,
  th: true,
  thead: true,
  time: true,
  title: true,
  tr: true,
  track: true,
  u: true,
  ul: true,
  var: true,
  video: true,
  wbr: true,
};

export function isValidName(name: unknown): boolean {
  return typeof name === 'string' && VALID.test(name) && RESERVED[name] !== true;
}

export function syntaxError(message: unknown): DOMException {
  return new DOMException(String(message), 'SyntaxError');
}

// element -> {state: 'custom' | 'undefined' | 'failed', def, registry}
export var STATES = new WeakMap<CustomNode, CustomState>();
// element -> the registry an element took from a createElement option
export var ELEMENT_REGISTRY = new WeakMap<CustomNode, unknown>();
// shadow root -> the registry its attachShadow option gave it
export var ROOT_REGISTRY = new WeakMap<CustomNode, unknown>();
// registry object -> {definitions, constructors, waiting, roots}
export var REGISTRIES = new WeakMap<object, CustomRegistryRecord>();
// constructor -> definition, for `new MyElement()`
export var CTOR_DEFS = new Map<unknown, CustomDefinition>();

// The global registry object, set once the registry module creates it.
export var GLOBAL: object = {};
export function setGlobalRegistry(registry: object): void {
  GLOBAL = registry;
}

// The construction record of the upgrade in progress. The `HTMLElement`
// constructor returns this element when the class that is being constructed
// calls `super()`.
export var CONSTRUCTING: {
  ctor: unknown;
  element: CustomNode;
  def: CustomDefinition;
  used: boolean;
} | null = null;
export function setConstructing(value: typeof CONSTRUCTING): void {
  CONSTRUCTING = value;
}

export function report(error: unknown): void {
  if (typeof globalThis.reportError === 'function') {
    try {
      globalThis.reportError(error);
    } catch (ignored) {}
  }
}

// Returns the state record of one registry object.
export function recordOf(registry: object): CustomRegistryRecord {
  var record = REGISTRIES.get(registry);
  if (record === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return record;
}

export function activateLocal() {
  (zipHost as unknown as { __zipCustomElementsActive: boolean }).__zipCustomElementsActive = true;
  if (typeof zipHost.__zipMarkCustomElements === 'function') {
    zipHost.__zipMarkCustomElements();
  }
}
