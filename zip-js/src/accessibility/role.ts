// The computed ARIA role (HTML-AAM, SVG-AAM, ARIA and the focusgroup
// content attribute). The WPT test_driver bridge calls the hook that
// `index.ts` publishes on the window state.

import type { El, ElList } from './types';

// One computed-style scope covers the many style reads of one accessible name
// or role call. A document without stylesheets and an element tree without
// inline styles take the default values directly: the cascade is expensive
// per element and the defaults are exact when no CSS applies.
var styleScopeDepth = 0;
var styleRawComputed = false;
var styleRawSource = '';
var styleRawUnknown = false;

export function beginStyleScope(): void {
  if (styleScopeDepth === 0) {
    styleRawComputed = false;
    styleRawSource = '';
    styleRawUnknown = false;
  }
  styleScopeDepth += 1;
}

export function endStyleScope(): void {
  if (styleScopeDepth > 0) styleScopeDepth -= 1;
}

var propertyPatterns: Record<string, RegExp> = {};

function propertyPattern(name: string): RegExp {
  var cached = propertyPatterns[name];
  if (cached !== undefined) return cached;
  var pattern = new RegExp('(?:^|[;{\\s])\\s*' + name + '\\s*:');
  propertyPatterns[name] = pattern;
  return pattern;
}

function rawStyleSourceFor(element: El): string | null {
  if (styleScopeDepth > 0 && styleRawComputed) return styleRawUnknown ? null : styleRawSource;
  var parts: string[] = [];
  var unknown = false;
  try {
    var doc =
      element.ownerDocument ||
      ((globalThis as unknown as { document?: unknown }).document as El | undefined);
    var docElements = doc as unknown as {
      getElementsByTagName?: (name: string) => ArrayLike<El>;
    };
    if (doc && typeof docElements.getElementsByTagName === 'function') {
      var styleNodes = docElements.getElementsByTagName('style');
      for (var i = 0; i < styleNodes.length; i += 1) {
        parts.push(String((styleNodes[i] as El).textContent || ''));
      }
      var linkNodes = docElements.getElementsByTagName('link');
      for (var l = 0; l < linkNodes.length; l += 1) {
        var rel = String((linkNodes[l] as El).getAttribute('rel') || '').toLowerCase();
        if (rel.split(/\s+/).indexOf('stylesheet') !== -1) unknown = true;
      }
    }
  } catch (error) {
    unknown = true;
  }
  if (styleScopeDepth > 0) {
    styleRawComputed = true;
    styleRawUnknown = unknown;
    styleRawSource = parts.join('\u0001');
  }
  return unknown ? null : parts.join('\u0001');
}

var propertyRuleDoc: unknown = null;
var propertyRuleSource = '';
var propertyRules: Record<string, string[]> = {};
var propertyRulesKnown = true;

function propertyRulesFor(element: El): Record<string, string[]> | null {
  var doc =
    element.ownerDocument ||
    ((globalThis as unknown as { document?: unknown }).document as El | undefined);
  if (!doc) return null;
  var source = rawStyleSourceFor(element);
  if (source === null) return null;
  if (doc === propertyRuleDoc && source === propertyRuleSource) {
    return propertyRulesKnown ? propertyRules : null;
  }
  propertyRuleDoc = doc;
  propertyRuleSource = source;
  propertyRules = {};
  propertyRulesKnown = true;
  var text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  if (
    /@(media|supports|layer|import|container|scope|document|keyframes|font-face|page|property)\b/i.test(
      text,
    )
  ) {
    propertyRulesKnown = false;
    return null;
  }
  var block = /([^{}]+)\{([^{}]*)\}/g;
  var match: RegExpExecArray | null;
  while ((match = block.exec(text)) !== null) {
    var declarations = String(match[2]).toLowerCase();
    var selectors = String(match[1]).split(',');
    var properties = ['display', 'visibility', 'text-transform', 'all'];
    for (var p = 0; p < properties.length; p += 1) {
      var property = properties[p] as string;
      if (!propertyPattern(property).test(declarations)) continue;
      var list = propertyRules[property] || (propertyRules[property] = []);
      for (var s = 0; s < selectors.length; s += 1) {
        var selector = (selectors[s] as string).trim();
        if (selector === '') continue;
        var lower = selector.toLowerCase();
        if (
          lower.indexOf('::') !== -1 ||
          lower.indexOf(':before') !== -1 ||
          lower.indexOf(':after') !== -1
        ) {
          continue;
        }
        list.push(selector);
      }
    }
  }
  return propertyRules;
}

function selectorListMayMatch(element: El, selectors: string[] | undefined): boolean {
  if (selectors === undefined) return false;
  for (var i = 0; i < selectors.length; i += 1) {
    try {
      if (typeof element.matches === 'function' && element.matches(selectors[i] as string)) {
        return true;
      }
    } catch (error) {
      return true;
    }
  }
  return false;
}

function propertyMayBeStyled(element: El, name: string): boolean {
  var pattern = propertyPattern(name);
  var rules = propertyRulesFor(element);
  if (rules === null) return true;
  var selectors = rules[name];
  var allSelectors = rules['all'];
  var node: El | null | undefined = element;
  var steps = 0;
  while (node && node.nodeType === 1 && steps < 128) {
    if (selectorListMayMatch(node, selectors) || selectorListMayMatch(node, allSelectors)) {
      return true;
    }
    try {
      var style = node.getAttribute ? node.getAttribute('style') : null;
      if (style !== null && style !== undefined && pattern.test(String(style).toLowerCase())) {
        return true;
      }
    } catch (error) {}
    if (name === 'display') break;
    node = node.parentElement;
    steps += 1;
  }
  return false;
}

var BLOCK_TAGS: Record<string, boolean> = {
  address: true,
  article: true,
  aside: true,
  blockquote: true,
  body: true,
  caption: true,
  center: true,
  dd: true,
  details: true,
  dialog: true,
  dir: true,
  div: true,
  dl: true,
  dt: true,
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
  header: true,
  hgroup: true,
  hr: true,
  html: true,
  legend: true,
  li: true,
  main: true,
  menu: true,
  nav: true,
  ol: true,
  p: true,
  pre: true,
  search: true,
  section: true,
  summary: true,
  table: true,
  tbody: true,
  td: true,
  tfoot: true,
  th: true,
  thead: true,
  tr: true,
  ul: true,
};

var HIDDEN_TAGS: Record<string, boolean> = {
  area: true,
  base: true,
  head: true,
  link: true,
  meta: true,
  noscript: true,
  param: true,
  script: true,
  source: true,
  style: true,
  template: true,
  title: true,
  track: true,
};

var INLINE_BLOCK_TAGS: Record<string, boolean> = {
  audio: true,
  button: true,
  canvas: true,
  embed: true,
  iframe: true,
  img: true,
  input: true,
  meter: true,
  object: true,
  progress: true,
  select: true,
  svg: true,
  textarea: true,
  video: true,
};

function defaultDisplay(element: El): string {
  var tag = htmlTagOf(element);
  if (HIDDEN_TAGS[tag] === true) return 'none';
  if (tag === 'input' && String(element.type || '').toLowerCase() === 'hidden') return 'none';
  if (tag === 'dialog' && !(element.hasAttribute && element.hasAttribute('open'))) return 'none';
  if (BLOCK_TAGS[tag] === true) return 'block';
  if (INLINE_BLOCK_TAGS[tag] === true) return 'inline-block';
  return 'inline';
}

export function computedStyleValue(element: El, name: string, pseudo?: string): string {
  if (pseudo === undefined || pseudo === null || pseudo === '') {
    if (
      (name === 'display' ||
        name === 'visibility' ||
        name === 'text-transform' ||
        name === 'content') &&
      !propertyMayBeStyled(element, name)
    ) {
      if (name === 'display') return defaultDisplay(element);
      if (name === 'visibility') return 'visible';
      if (name === 'text-transform') return 'none';
      if (name === 'content') return 'none';
    }
  }
  try {
    var getComputed = (globalThis as unknown as { getComputedStyle?: Function }).getComputedStyle;
    if (typeof getComputed !== 'function') return '';
    var style = pseudo === undefined ? getComputed(element) : getComputed(element, pseudo);
    if (style === null || style === undefined) return '';
    var value = typeof style.getPropertyValue === 'function' ? style.getPropertyValue(name) : '';
    if (!value && style[name] !== undefined) value = style[name];
    return String(value === null || value === undefined ? '' : value).trim();
  } catch (error) {
    return '';
  }
}

export function htmlTagOf(element: El | null | undefined): string {
  return String((element && element.localName) || '').toLowerCase();
}

function inHtmlNamespace(element: El): boolean {
  return (
    element.namespaceURI === undefined || element.namespaceURI === 'http://www.w3.org/1999/xhtml'
  );
}

// True when an ancestor is sectioning content: article, aside, nav or
// section, plus main when the caller names it (header and footer).
function hasSectioningAncestor(element: El, includeMain: boolean): boolean {
  var ancestor = element.parentElement;
  while (ancestor !== null && ancestor !== undefined) {
    if (inHtmlNamespace(ancestor)) {
      var tag = htmlTagOf(ancestor);
      if (
        tag === 'article' ||
        tag === 'aside' ||
        tag === 'nav' ||
        tag === 'section' ||
        (includeMain && tag === 'main')
      ) {
        return true;
      }
    }
    ancestor = ancestor.parentElement;
  }
  return false;
}

function isListOwnerElement(element: El): boolean {
  var explicit = element.getAttribute('role');
  if (explicit !== null && explicit !== undefined && String(explicit).trim() !== '') {
    var tokens = String(explicit)
      .toLowerCase()
      .split(/[\t\n\f\r ]+/);
    for (var i = 0; i < tokens.length; i += 1) {
      if (!tokens[i]) continue;
      var resolved = resolveExplicitRoleToken(tokens[i] as string, element);
      if (resolved !== null) return resolved === 'list';
    }
  }
  var tag = htmlTagOf(element);
  return tag === 'ul' || tag === 'ol' || tag === 'menu' || tag === 'dir';
}

// An `li` is a listitem only when a list owns it: an ancestor list, or a
// list element whose `aria-owns` names it.
function listItemRole(element: El): string {
  var ancestor = element.parentElement;
  while (ancestor !== null && ancestor !== undefined) {
    if (ancestor.nodeType === 1 && isListOwnerElement(ancestor)) return 'listitem';
    ancestor = ancestor.parentElement;
  }
  var id = element.getAttribute('id');
  if (id !== null && id !== undefined && id !== '') {
    var doc = element.ownerDocument;
    var nodes =
      doc && typeof doc.querySelectorAll === 'function'
        ? doc.querySelectorAll('[aria-owns]')
        : null;
    if (nodes !== null && nodes !== undefined) {
      for (var index = 0; index < nodes.length; index += 1) {
        var owner = nodes[index] as El;
        if (!isListOwnerElement(owner)) continue;
        var owns = String(owner.getAttribute('aria-owns') || '').split(/[\t\n\f\r ]+/);
        for (var j = 0; j < owns.length; j += 1) {
          if (owns[j] === id) return 'listitem';
        }
      }
    }
  }
  return 'generic';
}

// HTML-AAM image mapping: an empty or whitespace `alt` hides the image
// unless an ARIA name gives it one; without `alt`, a name or a non-empty
// `src`/`srcset` keeps the image role.
function imageRole(element: El): string {
  var alt = element.getAttribute('alt');
  var ariaNamed = ariaNameOf(element);
  if (alt !== null) {
    if (String(alt).trim() === '') return ariaNamed ? 'image' : 'generic';
    return 'image';
  }
  if (ariaNamed) return 'image';
  var title = element.getAttribute('title');
  if (title !== null && String(title).trim() !== '') return 'image';
  var src = element.getAttribute('src');
  if (src !== null && String(src).trim() !== '') return 'image';
  var srcset = element.getAttribute('srcset');
  if (srcset !== null && String(srcset).trim() !== '') return 'image';
  return 'generic';
}

function tableHeaderRole(element: El): string {
  var row = element.parentElement;
  while (row !== null && row !== undefined && htmlTagOf(row) !== 'tr') {
    row = row.parentElement;
  }
  if (row !== null && row !== undefined) {
    var cells = typeof row.querySelectorAll === 'function' ? row.querySelectorAll('td') : null;
    if (cells !== null && cells !== undefined && cells.length > 0) return 'rowheader';
  }
  return 'columnheader';
}

function summaryRole(element: El): string {
  var parent = element.parentElement;
  if (parent === null || parent === undefined || htmlTagOf(parent) !== 'details') {
    return 'generic';
  }
  var children = parent.children || ([] as unknown as ElList);
  for (var i = 0; i < children.length; i += 1) {
    var child = children[i] as El;
    if (htmlTagOf(child) === 'summary') {
      return child === element ? 'button' : 'generic';
    }
  }
  return 'generic';
}

function svgRole(element: El): string {
  var tag = htmlTagOf(element);
  if (tag === 'a') {
    if (element.hasAttribute('href') || element.hasAttribute('xlink:href')) return 'link';
    return 'generic';
  }
  if (tag === 'image') {
    var children = element.children || ([] as unknown as ElList);
    for (var i = 0; i < children.length; i += 1) {
      var child = children[i] as El;
      if (htmlTagOf(child) !== 'title') continue;
      var text = child.textContent;
      if (text === null || text === undefined || String(text).trim() === '') return 'generic';
      return 'image';
    }
    return 'image';
  }
  if (tag === 'g') return hasAccessibleName(element) ? 'group' : 'generic';
  if (tag === 'svg') return 'UNDEFINED in SVG-AAM, but possibly graphics-document';
  return 'generic';
}

function nativeRole(element: El): string {
  var tag = htmlTagOf(element);
  if (element.namespaceURI === 'http://www.w3.org/2000/svg') return svgRole(element);
  if (!inHtmlNamespace(element)) return 'generic';
  if (tag === 'a' || tag === 'area') {
    return element.hasAttribute('href') ? 'link' : 'generic';
  }
  if (tag === 'address') return 'group';
  if (tag === 'article') return 'article';
  if (tag === 'aside') {
    if (hasSectioningAncestor(element, false) && !hasAccessibleName(element)) {
      return 'generic';
    }
    return 'complementary';
  }
  if (tag === 'blockquote') return 'blockquote';
  if (tag === 'button' || tag === 'install' || tag === 'usermedia' || tag === 'geolocation')
    return 'button';
  if (tag === 'caption') return 'caption';
  if (tag === 'cite') return 'html-cite';
  if (tag === 'code') return 'code';
  if (tag === 'dd') return 'definition';
  if (tag === 'del' || tag === 's') return 'deletion';
  if (tag === 'details' || tag === 'fieldset' || tag === 'hgroup') return 'group';
  if (tag === 'dfn' || tag === 'dt') return 'term';
  if (tag === 'dialog') return 'dialog';
  if (tag === 'dir' || tag === 'menu' || tag === 'ol' || tag === 'ul') return 'list';
  if (tag === 'em') return 'emphasis';
  if (tag === 'figure') return 'figure';
  if (tag === 'footer' || tag === 'header') {
    if (hasSectioningAncestor(element, true)) {
      return tag === 'footer' ? 'sectionfooter' : 'sectionheader';
    }
    return tag === 'footer' ? 'contentinfo' : 'banner';
  }
  if (tag === 'form') return hasAccessibleName(element) ? 'form' : 'generic';
  if (/^h[1-6]$/.test(tag)) return 'heading';
  if (tag === 'hr') return 'separator';
  if (tag === 'img') return imageRole(element);
  if (tag === 'input') {
    var type = String(element.type || element.getAttribute('type') || 'text').toLowerCase();
    if (type === 'hidden') return 'none';
    if (type === 'checkbox') return element.hasAttribute('switch') ? 'switch' : 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'range') return 'slider';
    if (type === 'number') return 'spinbutton';
    if (type === 'search') return 'searchbox';
    if (type === 'button' || type === 'submit' || type === 'reset' || type === 'image') {
      return 'button';
    }
    return 'textbox';
  }
  if (tag === 'ins') return 'insertion';
  if (tag === 'li') return listItemRole(element);
  if (tag === 'main') return 'main';
  if (tag === 'mark') return 'mark';
  if (tag === 'menuitem') return 'menuitem';
  if (tag === 'menuitemradio') return 'menuitemradio';
  if (tag === 'menuitemcheckbox') return 'menuitemcheckbox';
  if (tag === 'meter') return 'meter';
  if (tag === 'nav') return 'navigation';
  if (tag === 'optgroup') return 'group';
  if (tag === 'option') return 'option';
  if (tag === 'output') return 'status';
  if (tag === 'p') return 'paragraph';
  if (tag === 'progress') return 'progressbar';
  if (tag === 'search') return 'search';
  if (tag === 'section') return hasAccessibleName(element) ? 'region' : 'generic';
  if (tag === 'select') {
    var size = Number(element.getAttribute('size') || 1);
    return element.hasAttribute('multiple') || size > 1 ? 'listbox' : 'combobox';
  }
  if (tag === 'strong') return 'strong';
  if (tag === 'sub') return 'subscript';
  if (tag === 'summary') return summaryRole(element);
  if (tag === 'sup') return 'superscript';
  if (tag === 'table') return 'table';
  if (tag === 'tbody' || tag === 'thead' || tag === 'tfoot') return 'rowgroup';
  if (tag === 'td') return 'cell';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'th') return tableHeaderRole(element);
  if (tag === 'time') return 'time';
  if (tag === 'tr') return 'row';
  return 'generic';
}

function roleHidden(element: El): boolean {
  if (element.hasAttribute && element.hasAttribute('hidden')) return true;
  // An area has the default display of none but its link role is still
  // exposed to assistive technology.
  if (String(element.localName || '').toLowerCase() === 'area') return false;
  if (
    computedStyleValue(element, 'display') === 'none' ||
    computedStyleValue(element, 'visibility') === 'hidden' ||
    computedStyleValue(element, 'visibility') === 'collapse'
  ) {
    return true;
  }
  if (
    element.hasAttribute &&
    element.hasAttribute('popover') &&
    typeof element.matches === 'function'
  ) {
    var open = false;
    try {
      open = element.matches(':popover-open');
    } catch (error) {}
    if (!open) {
      var inline = element.getAttribute('style') || '';
      if (!/(?:^|;)\s*display\s*:\s*(?!none)/i.test(inline)) return true;
    }
  }
  return false;
}

function focusgroupBehavior(element: El): string | null {
  var value = element.getAttribute('focusgroup');
  if (value === null || value === undefined) return null;
  var token = String(value).trim().toLowerCase().split(/\s+/)[0];
  if (
    token === 'tablist' ||
    token === 'radiogroup' ||
    token === 'listbox' ||
    token === 'menu' ||
    token === 'menubar' ||
    token === 'feed' ||
    token === 'toolbar' ||
    token === 'grid'
  ) {
    return token;
  }
  return null;
}

function focusgroupOwnerRole(behavior: string): string {
  return behavior;
}

function focusgroupItemRole(behavior: string, isButton: boolean): string | null {
  if (behavior === 'tablist') return 'tab';
  if (behavior === 'radiogroup') return 'radio';
  if (behavior === 'listbox') return 'option';
  if (behavior === 'menu' || behavior === 'menubar') return 'menuitem';
  if (behavior === 'feed') return isButton ? null : 'article';
  return null;
}

function menuTagOf(element: El | null | undefined): string {
  return String((element && element.localName) || '').toLowerCase();
}

function isMenuOwnerTag(tag: string): boolean {
  return tag === 'menulist' || tag === 'menubar';
}

function isMenuItemTag(tag: string): boolean {
  return tag === 'menuitem' || tag === 'menuitemradio' || tag === 'menuitemcheckbox';
}

function isMenuElementTag(tag: string): boolean {
  return isMenuOwnerTag(tag) || tag === 'submenu' || isMenuItemTag(tag);
}

function menuRoot(element: El): El | null {
  var root: El | null = null;
  var node: El | null | undefined = element;
  while (node !== null && node !== undefined) {
    if (node.nodeType === 1 && isMenuOwnerTag(menuTagOf(node))) root = node;
    node = node.parentElement;
  }
  return root;
}

function menuTreeViolated(node: El, inItem: boolean): boolean {
  var children = node.childNodes || ([] as unknown as ElList);
  for (var index = 0; index < children.length; index += 1) {
    var child = children[index] as El;
    if (child.nodeType === 3) {
      if (!inItem && /\S/.test(String(child.data || child.textContent || ''))) return true;
      continue;
    }
    if (child.nodeType !== 1) continue;
    var tag = menuTagOf(child);
    if (tag === 'script' || tag === 'style' || tag === 'template') continue;
    if (
      tag === 'a' ||
      tag === 'button' ||
      tag === 'input' ||
      tag === 'select' ||
      tag === 'textarea' ||
      tag === 'option'
    ) {
      return true;
    }
    if (!inItem && child.hasAttribute && child.hasAttribute('tabindex')) return true;
    if (menuTreeViolated(child, inItem || isMenuItemTag(tag) || tag === 'legend')) {
      return true;
    }
  }
  return false;
}

function menuOwnerRole(element: El): string {
  var tag = menuTagOf(element);
  var root = menuRoot(element);
  if (root !== null && menuTreeViolated(root, false)) return 'group';
  if (tag === 'menulist') return 'menu';
  if (tag === 'menubar') return 'menubar';
  return 'menuitem';
}

function menuItemRole(element: El): string {
  var tag = menuTagOf(element);
  var root = menuRoot(element);
  var violated = root !== null && menuTreeViolated(root, false);
  if (tag === 'menuitem') return violated ? 'button' : 'menuitem';
  if (tag === 'menuitemradio') return violated ? 'radio' : 'menuitemradio';
  if (tag === 'menuitemcheckbox') return violated ? 'checkbox' : 'menuitemcheckbox';
  return tag === 'submenu' ? 'menuitem' : 'generic';
}

var ARIA_CONCRETE_ROLES: Record<string, boolean> = {
  alert: true,
  alertdialog: true,
  application: true,
  article: true,
  associationlist: true,
  associationlistitemkey: true,
  associationlistitemvalue: true,
  banner: true,
  blockquote: true,
  button: true,
  caption: true,
  cell: true,
  checkbox: true,
  code: true,
  columnheader: true,
  combobox: true,
  comment: true,
  complementary: true,
  contentinfo: true,
  definition: true,
  deletion: true,
  dialog: true,
  directory: true,
  document: true,
  emphasis: true,
  feed: true,
  figure: true,
  form: true,
  generic: true,
  grid: true,
  gridcell: true,
  group: true,
  heading: true,
  image: true,
  img: true,
  insertion: true,
  link: true,
  list: true,
  listbox: true,
  listitem: true,
  listitemkey: true,
  listitemvalue: true,
  log: true,
  main: true,
  marquee: true,
  math: true,
  menu: true,
  menubar: true,
  menuitem: true,
  menuitemcheckbox: true,
  menuitemradio: true,
  meter: true,
  navigation: true,
  none: true,
  note: true,
  option: true,
  paragraph: true,
  presentation: true,
  progressbar: true,
  radio: true,
  radiogroup: true,
  region: true,
  row: true,
  rowgroup: true,
  rowheader: true,
  scrollbar: true,
  search: true,
  searchbox: true,
  sectionfooter: true,
  sectionheader: true,
  separator: true,
  slider: true,
  spinbutton: true,
  status: true,
  strong: true,
  subscript: true,
  suggestion: true,
  superscript: true,
  switch: true,
  tab: true,
  table: true,
  tablist: true,
  tabpanel: true,
  term: true,
  textbox: true,
  time: true,
  timer: true,
  toolbar: true,
  tooltip: true,
  tree: true,
  treegrid: true,
  treeitem: true,
  'graphics-document': true,
  'graphics-object': true,
  'graphics-symbol': true,
  'doc-abstract': true,
  'doc-acknowledgments': true,
  'doc-afterword': true,
  'doc-appendix': true,
  'doc-backlink': true,
  'doc-biblioentry': true,
  'doc-bibliography': true,
  'doc-biblioref': true,
  'doc-chapter': true,
  'doc-colophon': true,
  'doc-conclusion': true,
  'doc-cover': true,
  'doc-credit': true,
  'doc-credits': true,
  'doc-dedication': true,
  'doc-endnote': true,
  'doc-endnotes': true,
  'doc-epigraph': true,
  'doc-epilogue': true,
  'doc-errata': true,
  'doc-example': true,
  'doc-footnote': true,
  'doc-foreword': true,
  'doc-glossary': true,
  'doc-glossref': true,
  'doc-index': true,
  'doc-introduction': true,
  'doc-noteref': true,
  'doc-notice': true,
  'doc-pagebreak': true,
  'doc-pagefooter': true,
  'doc-pageheader': true,
  'doc-pagelist': true,
  'doc-part': true,
  'doc-preface': true,
  'doc-prologue': true,
  'doc-pullquote': true,
  'doc-qna': true,
  'doc-subtitle': true,
  'doc-tip': true,
  'doc-toc': true,
};

var ARIA_ROLE_ALIASES: Record<string, string> = {
  img: 'image',
  presentation: 'none',
  directory: 'list',
};

var ARIA_GLOBAL_ATTRIBUTES: Record<string, boolean> = {
  'aria-atomic': true,
  'aria-busy': true,
  'aria-controls': true,
  'aria-current': true,
  'aria-describedby': true,
  'aria-details': true,
  'aria-disabled': true,
  'aria-dropeffect': true,
  'aria-errormessage': true,
  'aria-flowto': true,
  'aria-grabbed': true,
  'aria-haspopup': true,
  'aria-hidden': true,
  'aria-invalid': true,
  'aria-keyshortcuts': true,
  'aria-label': true,
  'aria-labelledby': true,
  'aria-live': true,
  'aria-owns': true,
  'aria-relevant': true,
  'aria-roledescription': true,
};

function ariaNameOf(element: El): boolean {
  var label = element.getAttribute('aria-label');
  if (label !== null && label !== undefined && String(label).trim() !== '') return true;
  var labelledby = element.getAttribute('aria-labelledby');
  if (!labelledby) return false;
  var doc = element.ownerDocument;
  if (doc === null || doc === undefined) return false;
  var ids = String(labelledby).split(/[\t\n\f\r ]+/);
  for (var i = 0; i < ids.length; i += 1) {
    if (!ids[i]) continue;
    var ref = doc.getElementById ? doc.getElementById(ids[i] as string) : null;
    if (ref === null || ref === undefined) continue;
    var text = ref.textContent;
    if (text !== null && text !== undefined && String(text).trim() !== '') return true;
  }
  return false;
}

function hasAccessibleName(element: El): boolean {
  if (ariaNameOf(element)) return true;
  var title = element.getAttribute('title');
  return title !== null && title !== undefined && String(title).trim() !== '';
}

function hasGlobalAria(element: El): boolean {
  if (!element.attributes) return false;
  for (var i = 0; i < element.attributes.length; i += 1) {
    var entry = element.attributes[i];
    var name = String((entry && entry.name) || '').toLowerCase();
    if (ARIA_GLOBAL_ATTRIBUTES[name]) return true;
  }
  return false;
}

function isFocusable(element: El): boolean {
  if (element.hasAttribute && element.hasAttribute('tabindex')) return true;
  var tag = String(element.localName || '').toLowerCase();
  var disabled = element.hasAttribute && element.hasAttribute('disabled');
  if (disabled) return false;
  if ((tag === 'a' || tag === 'area') && element.hasAttribute && element.hasAttribute('href'))
    return true;
  if (
    tag === 'button' ||
    tag === 'select' ||
    tag === 'textarea' ||
    tag === 'summary' ||
    tag === 'iframe'
  )
    return true;
  if (tag === 'input') return String(element.type || '').toLowerCase() !== 'hidden';
  return false;
}

function resolveExplicitRoleToken(token: string, element: El): string | null {
  var role = ARIA_ROLE_ALIASES[token] || token;
  if (!ARIA_CONCRETE_ROLES[role]) return null;
  if ((role === 'region' || role === 'form') && !hasAccessibleName(element)) return null;
  if (role === 'none' && (isFocusable(element) || hasGlobalAria(element))) return null;
  return role;
}

function explicitRole(element: El): string | null {
  var explicit = element.getAttribute('role');
  if (explicit === null || explicit === undefined) return null;
  var tokens = String(explicit)
    .toLowerCase()
    .split(/[\t\n\f\r ]+/);
  for (var i = 0; i < tokens.length; i += 1) {
    if (!tokens[i]) continue;
    var role = resolveExplicitRoleToken(tokens[i] as string, element);
    if (role !== null) return role;
  }
  return null;
}

function insidePresentational(element: El): boolean {
  var ancestor = element.parentElement;
  while (ancestor !== null && ancestor !== undefined) {
    if (explicitRole(ancestor) === 'none') return true;
    ancestor = ancestor.parentElement;
  }
  return false;
}

// HTML-AAM minimum role: an element that would be generic or none but
// carries `autofocus`, `draggable` or `popover` is a group instead.
function minimumRoleApplies(element: El): boolean {
  if (!element.hasAttribute) return false;
  return (
    element.hasAttribute('autofocus') ||
    element.hasAttribute('draggable') ||
    element.hasAttribute('popover')
  );
}

function connectedToDocument(element: El): boolean {
  var node: El | null | undefined = element;
  while (node !== null && node !== undefined) {
    if (node.nodeType === 9) return true;
    if (node.nodeType === 11 && node.host !== null && node.host !== undefined) {
      node = node.host;
      continue;
    }
    node = node.parentNode;
  }
  return false;
}

export function computedRole(value: unknown): string {
  beginStyleScope();
  try {
    return computedRoleInScope(value);
  } finally {
    endStyleScope();
  }
}

function computedRoleInScope(value: unknown): string {
  var element = value as El | null | undefined;
  if (element === null || element === undefined || element.nodeType !== 1) return 'none';
  // A disconnected element has no accessible object.
  if (!connectedToDocument(element)) return '';
  // A popover with a minimum role is a group even while it is closed.
  if (explicitRole(element) === null && element.hasAttribute && element.hasAttribute('popover')) {
    return 'group';
  }
  if (roleHidden(element)) return 'none';
  var explicit = explicitRole(element);
  if (explicit !== null) {
    if ((explicit === 'generic' || explicit === 'none') && minimumRoleApplies(element)) {
      return 'group';
    }
    return explicit;
  }
  if (insidePresentational(element)) return 'generic';
  var tagName = menuTagOf(element);
  if (isMenuOwnerTag(tagName)) return menuOwnerRole(element);
  if (isMenuItemTag(tagName) || tagName === 'submenu') return menuItemRole(element);
  var role = nativeRole(element);
  var behavior = focusgroupBehavior(element);
  if (behavior !== null && role === 'generic') {
    return focusgroupOwnerRole(behavior);
  }
  if (
    (role === 'generic' || role === 'button') &&
    !(element.hasAttribute && element.hasAttribute('focusgroup'))
  ) {
    var isButton = role === 'button';
    var parent = element.parentElement;
    while (parent !== null && parent !== undefined) {
      if (parent.hasAttribute && parent.hasAttribute('popover')) {
        var shown = false;
        try {
          shown = typeof parent.matches === 'function' && parent.matches(':popover-open');
        } catch (error) {}
        if (shown) {
          parent = null as unknown as El;
          break;
        }
      }
      var owner = focusgroupBehavior(parent);
      if (owner !== null) {
        var ownerRole = nativeRole(parent);
        if (ownerRole === 'generic') ownerRole = focusgroupOwnerRole(owner);
        if (ownerRole === owner) {
          var inferred = focusgroupItemRole(owner, isButton);
          if (inferred !== null) role = inferred;
        }
        break;
      }
      parent = parent.parentElement;
    }
  }
  if ((role === 'generic' || role === 'none') && minimumRoleApplies(element)) {
    return 'group';
  }
  if (role === 'generic' && element.hasAttribute && element.hasAttribute('popover')) {
    return 'group';
  }
  return role;
}

export { isMenuElementTag };
