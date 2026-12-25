// core-types module of the DOM interface helpers.
import { host as zipHost } from 'zip:host';
export interface TreeNodeLike {
  nodeType?: number;
  parentNode?: TreeNodeLike | null;
}

export interface Doc extends Document {
  __zipContentLanguage?: string;
}

export interface Win extends Window {
  [key: string]: unknown;
}

// HTML attributes of the reflection list are the null-namespace ones;
// a namespaced attribute of the same name is not the HTML attribute.
export function plainGet(element: Element, name: string): string | null {
  if (zipHost.__zipGetAttributeNS !== undefined) {
    return zipHost.__zipGetAttributeNS(element, '', name) as string | null;
  }
  return element.getAttribute(name);
}

export function plainHas(element: Element, name: string) {
  return plainGet(element, name) !== null;
}

export function rawProperty(
  object: Record<string, unknown> | null | undefined,
  name: string,
): unknown {
  if (object === null || object === undefined) return undefined;
  var value = object['__zip$' + name];
  return value === undefined ? object[name] : value;
}

export var PARSER_FORMS = new Map();

export var HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

export function illegal(name: string) {
  var constructor = function () {
    var target = new.target;
    if (
      target !== undefined &&
      target !== constructor &&
      typeof zipHost.__zipCustomConstruct === 'function' &&
      typeof NAMES === 'object' &&
      NAMES !== null
    ) {
      var tag = null;
      for (var local in NAMES) {
        if ((NAMES as Record<string, string>)[local] === name) {
          tag = local;
          break;
        }
      }
      if (tag !== null) {
        var built = zipHost.__zipCustomConstruct(target, tag);
        if (built !== undefined) return built;
      }
    }
    throw new TypeError('Illegal constructor');
  };
  Object.defineProperty(constructor, 'name', { value: name, configurable: true });
  Object.defineProperty(constructor, 'length', { value: 0, configurable: true });
  return constructor;
}

export function namedAccessor<T extends object>(fn: T, name: string): T {
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  return fn;
}

// The network state of a media element follows the resource selection
// algorithm: a `src` attribute or a `source` child gives NETWORK_NO_SOURCE,
// and the element falls back to NETWORK_EMPTY at the next stable state.
export var MEDIA_STATE = new WeakMap();

export var MEDIA_SETTLE = new WeakSet();

// The local name of an HTML element and the interface of its prototype.
export var NAMES = {
  a: 'HTMLAnchorElement',
  abbr: 'HTMLElement',
  acronym: 'HTMLElement',
  address: 'HTMLElement',
  area: 'HTMLAreaElement',
  article: 'HTMLElement',
  aside: 'HTMLElement',
  audio: 'HTMLAudioElement',
  b: 'HTMLElement',
  base: 'HTMLBaseElement',
  basefont: 'HTMLElement',
  bdi: 'HTMLElement',
  bdo: 'HTMLElement',
  bgsound: 'HTMLUnknownElement',
  big: 'HTMLElement',
  blockquote: 'HTMLQuoteElement',
  body: 'HTMLBodyElement',
  br: 'HTMLBRElement',
  button: 'HTMLButtonElement',
  canvas: 'HTMLCanvasElement',
  caption: 'HTMLTableCaptionElement',
  center: 'HTMLElement',
  cite: 'HTMLElement',
  code: 'HTMLElement',
  col: 'HTMLTableColElement',
  colgroup: 'HTMLTableColElement',
  data: 'HTMLDataElement',
  datalist: 'HTMLDataListElement',
  dd: 'HTMLElement',
  del: 'HTMLModElement',
  details: 'HTMLDetailsElement',
  dfn: 'HTMLElement',
  dialog: 'HTMLDialogElement',
  dir: 'HTMLDirectoryElement',
  div: 'HTMLDivElement',
  dl: 'HTMLDListElement',
  dt: 'HTMLElement',
  em: 'HTMLElement',
  embed: 'HTMLEmbedElement',
  fencedframe: 'HTMLFencedFrameElement',
  fieldset: 'HTMLFieldSetElement',
  figcaption: 'HTMLElement',
  figure: 'HTMLElement',
  font: 'HTMLFontElement',
  footer: 'HTMLElement',
  form: 'HTMLFormElement',
  frame: 'HTMLFrameElement',
  frameset: 'HTMLFrameSetElement',
  h1: 'HTMLHeadingElement',
  h2: 'HTMLHeadingElement',
  h3: 'HTMLHeadingElement',
  h4: 'HTMLHeadingElement',
  h5: 'HTMLHeadingElement',
  h6: 'HTMLHeadingElement',
  head: 'HTMLHeadElement',
  header: 'HTMLElement',
  hgroup: 'HTMLElement',
  hr: 'HTMLHRElement',
  html: 'HTMLHtmlElement',
  i: 'HTMLElement',
  iframe: 'HTMLIFrameElement',
  img: 'HTMLImageElement',
  input: 'HTMLInputElement',
  ins: 'HTMLModElement',
  isindex: 'HTMLUnknownElement',
  kbd: 'HTMLElement',
  label: 'HTMLLabelElement',
  legend: 'HTMLLegendElement',
  li: 'HTMLLIElement',
  link: 'HTMLLinkElement',
  listing: 'HTMLPreElement',
  main: 'HTMLElement',
  map: 'HTMLMapElement',
  mark: 'HTMLElement',
  marquee: 'HTMLMarqueeElement',
  menu: 'HTMLMenuElement',
  menubar: 'HTMLMenuBarElement',
  menuitem: 'HTMLMenuItemElement',
  menuitemcheckbox: 'HTMLMenuItemCheckboxElement',
  menuitemradio: 'HTMLMenuItemRadioElement',
  menulist: 'HTMLMenuListElement',
  submenu: 'HTMLSubMenuElement',
  meta: 'HTMLMetaElement',
  meter: 'HTMLMeterElement',
  nav: 'HTMLElement',
  nobr: 'HTMLElement',
  noembed: 'HTMLElement',
  noframes: 'HTMLElement',
  noscript: 'HTMLElement',
  object: 'HTMLObjectElement',
  ol: 'HTMLOListElement',
  optgroup: 'HTMLOptGroupElement',
  option: 'HTMLOptionElement',
  output: 'HTMLOutputElement',
  p: 'HTMLParagraphElement',
  param: 'HTMLParamElement',
  picture: 'HTMLPictureElement',
  plaintext: 'HTMLElement',
  pre: 'HTMLPreElement',
  progress: 'HTMLProgressElement',
  q: 'HTMLQuoteElement',
  rb: 'HTMLElement',
  rp: 'HTMLElement',
  rt: 'HTMLElement',
  rtc: 'HTMLElement',
  ruby: 'HTMLElement',
  s: 'HTMLElement',
  samp: 'HTMLElement',
  script: 'HTMLScriptElement',
  search: 'HTMLElement',
  section: 'HTMLElement',
  select: 'HTMLSelectElement',
  slot: 'HTMLSlotElement',
  small: 'HTMLElement',
  source: 'HTMLSourceElement',
  spacer: 'HTMLUnknownElement',
  span: 'HTMLSpanElement',
  strike: 'HTMLElement',
  strong: 'HTMLElement',
  style: 'HTMLStyleElement',
  sub: 'HTMLElement',
  summary: 'HTMLElement',
  sup: 'HTMLElement',
  table: 'HTMLTableElement',
  tbody: 'HTMLTableSectionElement',
  td: 'HTMLTableCellElement',
  template: 'HTMLTemplateElement',
  textarea: 'HTMLTextAreaElement',
  tfoot: 'HTMLTableSectionElement',
  th: 'HTMLTableCellElement',
  thead: 'HTMLTableSectionElement',
  time: 'HTMLTimeElement',
  title: 'HTMLTitleElement',
  tr: 'HTMLTableRowElement',
  track: 'HTMLTrackElement',
  tt: 'HTMLElement',
  u: 'HTMLElement',
  ul: 'HTMLUListElement',
  var: 'HTMLElement',
  video: 'HTMLVideoElement',
  wbr: 'HTMLElement',
  xmp: 'HTMLPreElement',
};

// The names the standard reserves, which cannot become a custom element.
export var RESERVED = {
  'annotation-xml': true,
  'color-profile': true,
  'font-face': true,
  'font-face-src': true,
  'font-face-uri': true,
  'font-face-format': true,
  'font-face-name': true,
  'missing-glyph': true,
};

export function isCustomElementName(name: string) {
  if (name.length === 0 || (RESERVED as Record<string, boolean>)[name] === true) return false;
  var first = name.charCodeAt(0);
  if (first < 97 || first > 122) return false;
  if (name.indexOf('-') < 0) return false;
  for (var index = 0; index < name.length; index++) {
    var code = name.codePointAt(index);
    if (code! > 0xffff) index++;
    var allowed =
      (code! >= 97 && code! <= 122) ||
      (code! >= 48 && code! <= 57) ||
      code === 45 ||
      code === 46 ||
      code === 95 ||
      code === 0xb7 ||
      (code! >= 0xc0 && code! <= 0xd6) ||
      (code! >= 0xd8 && code! <= 0xf6) ||
      (code! >= 0xf8 && code! <= 0x37d) ||
      (code! >= 0x37f && code! <= 0x1fff) ||
      (code! >= 0x200c && code! <= 0x200d) ||
      (code! >= 0x203f && code! <= 0x2040) ||
      (code! >= 0x2070 && code! <= 0x218f) ||
      (code! >= 0x2c00 && code! <= 0x2fef) ||
      (code! >= 0x3001 && code! <= 0xd7ff) ||
      (code! >= 0xf900 && code! <= 0xfdcf) ||
      (code! >= 0xfdf0 && code! <= 0xfffd) ||
      (code! >= 0x10000 && code! <= 0xeffff);
    if (!allowed) return false;
  }
  return true;
}

// A script of another realm reads `activeElement` of this document, and its
// getter uses the map of its own realm. The symbol property carries the
// active element across the realms of the page, like the event state.
export var ACTIVE_KEY = Symbol.for('zip.dom.focus.active');

export function defaultActive(document: Doc) {
  if (document === null || document === undefined) return undefined;
  if (document.body !== null && document.body !== undefined) return document.body;
  // An XML document such as an SVG root has no body; the document element is
  // the fallback active element.
  return document.documentElement !== null && document.documentElement !== undefined
    ? document.documentElement
    : null;
}

export var FOCUS_SCROLL_SUPPRESS = 0;

// Updates the suppression counter, which a module outside this one raises
// while it moves the focus.
export function updateFocusScrollSuppress(value: number): void {
  FOCUS_SCROLL_SUPPRESS = value;
}

export interface ViewLike {
  frameElement?: (Element & { ownerDocument?: Doc | null }) | null;
  parent?: {
    __zipSetFocus?: (...args: unknown[]) => unknown;
    __zipActiveElement?: (...args: unknown[]) => unknown;
  } | null;
  [key: string]: unknown;
}

export var POINTER_CAPTURE = new Map();

export function pointerCaptureKey(pointerId: number) {
  var id = Number(pointerId);
  return Number.isFinite(id) ? id : 0;
}

export function languageMatches(value: unknown, language: unknown) {
  var actual = String(value).toLowerCase();
  var wanted = String(language).trim().toLowerCase();
  if (wanted === '' || actual === wanted) return actual === wanted;
  return actual.indexOf(wanted + '-') === 0;
}

export function strongDirectionOfText(text: string) {
  var value = String(text);
  for (var index = 0; index < value.length; index++) {
    var code = value.charCodeAt(index);
    if (code === 0x200f) return 'rtl';
    if (code === 0x200e) return 'ltr';
    if (
      (code >= 0x0590 && code <= 0x08ff) ||
      (code >= 0xfb1d && code <= 0xfdff) ||
      (code >= 0xfe70 && code <= 0xfeff)
    ) {
      return 'rtl';
    }
    var character = value.charAt(index);
    if (character.toLowerCase() !== character.toUpperCase()) return 'ltr';
  }
  return null;
}

export var DIRECTIONLESS_INPUT_TYPES = {
  date: true,
  month: true,
  week: true,
  time: true,
  'datetime-local': true,
  number: true,
  range: true,
  color: true,
  checkbox: true,
  radio: true,
  file: true,
  image: true,
};

export var PSEUDO_TOKEN =
  /:(hover|invalid|valid|user-invalid|user-valid|read-only|read-write|active|focus-visible|focus-within|focus|popover-open|placeholder-shown|out-of-range|in-range|indeterminate|checked|required|optional|default)(?![-\w(])/i;

export var LANG_TOKEN = /:lang\(([^)]*)\)/i;

export var DIR_TOKEN = /:dir\(([^)]*)\)/i;

export var HEADING_TOKEN = /:heading(?:\(([^)]*)\))?(?![\w-])/i;

/** Marks each character index that sits outside parentheses, brackets and strings. */
export function topLevelMask(text: string): boolean[] {
  var mask: boolean[] = [];
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var code = text.charAt(index);
    if (quote !== '') {
      mask.push(false);
      if (code === '\\') {
        index += 1;
        mask.push(false);
      } else if (code === quote) {
        quote = '';
      }
      continue;
    }
    if (code === '"' || code === "'") {
      quote = code;
      mask.push(false);
      continue;
    }
    if (code === '(' || code === '[') {
      mask.push(depth === 0);
      depth += 1;
      continue;
    }
    if (code === ')' || code === ']') {
      depth = Math.max(0, depth - 1);
      mask.push(depth === 0);
      continue;
    }
    mask.push(depth === 0);
  }
  return mask;
}

/** Finds the first match of `pattern` that starts outside any nested block. */
export function topLevelMatch(text: string, pattern: RegExp) {
  var mask = topLevelMask(text);
  var flags = pattern.flags.indexOf('g') < 0 ? pattern.flags + 'g' : pattern.flags;
  var scanner = new RegExp(pattern.source, flags);
  var found = scanner.exec(text);
  while (found !== null) {
    if (mask[found.index] === true) return found;
    if (found[0].length === 0) scanner.lastIndex += 1;
    found = scanner.exec(text);
  }
  return null;
}

/** Splits a selector list at the commas that sit outside any nested block. */
export function splitSelectorList(text: string): string[] {
  var mask = topLevelMask(text);
  var parts: string[] = [];
  var start = 0;
  for (var index = 0; index < text.length; index++) {
    if (mask[index] === true && text.charAt(index) === ',') {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

export function parsePseudoSelector(selector: string) {
  var text = String(selector).trim();
  var match = topLevelMatch(text, PSEUDO_TOKEN);
  if (match !== null) {
    var base = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
    if (topLevelMatch(base, PSEUDO_TOKEN) !== null) return null;
    return {
      base: base === '' ? '*' : base,
      pseudo: String(match[1]).toLowerCase(),
      argument: '',
    };
  }
  match = topLevelMatch(text, LANG_TOKEN);
  if (match !== null) {
    var langBase = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
    if (topLevelMatch(langBase, LANG_TOKEN) !== null) return null;
    return { base: langBase === '' ? '*' : langBase, pseudo: 'lang', argument: match[1] };
  }
  match = topLevelMatch(text, DIR_TOKEN);
  if (match !== null) {
    var dirBase = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
    if (topLevelMatch(dirBase, DIR_TOKEN) !== null) return null;
    return { base: dirBase === '' ? '*' : dirBase, pseudo: 'dir', argument: match[1] };
  }
  match = topLevelMatch(text, HEADING_TOKEN);
  if (match !== null) {
    var headingBase = (
      text.slice(0, match.index) + text.slice(match.index + match[0].length)
    ).trim();
    if (topLevelMatch(headingBase, HEADING_TOKEN) !== null) return null;
    return {
      base: headingBase === '' ? '*' : headingBase,
      pseudo: 'heading',
      argument: match[1] === undefined ? '' : match[1],
    };
  }
  return null;
}

export var previousMatches = Element.prototype.matches;
