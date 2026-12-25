export var HTML = 'http://www.w3.org/1999/xhtml';

export interface InnerNode {
  nodeType: number;
  localName: string | null;
  namespaceURI: string | null;
  parentNode: InnerNode | null | undefined;
  childNodes: ArrayLike<InnerNode>;
  ownerDocument: Document | null | undefined;
  textContent: string | null | undefined;
  data: string | null | undefined;
  getAttribute: (name: string) => string | null;
  hasAttribute: (name: string) => boolean;
  matches: (selector: string) => boolean;
}

export function isHtml(element: InnerNode) {
  return (
    element !== null &&
    typeof element === 'object' &&
    element.nodeType === 1 &&
    element.namespaceURI === HTML
  );
}

// The last declaration of `name` in the style attribute of `element`.
export function inlineDeclaration(element: InnerNode, name: string) {
  if (typeof element.getAttribute !== 'function') return '';
  var text = element.getAttribute('style');
  if (text === null || text === undefined) return '';
  var parts = String(text).split(';');
  var value = '';
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!;
    var colon = part.indexOf(':');
    if (colon < 1) continue;
    var key = part
      .slice(0, colon)
      .replace(/^\s+|\s+$/g, '')
      .toLowerCase();
    if (key !== name) continue;
    value = part
      .slice(colon + 1)
      .replace(/!important/i, '')
      .replace(/^\s+|\s+$/g, '')
      .toLowerCase();
  }
  return value;
}

export function inheritedInline(element: InnerNode, name: string, fallback: string) {
  var node: InnerNode | null | undefined = element;
  for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
    if (node.nodeType !== 1) break;
    var value = inlineDeclaration(node, name);
    if (value === 'inherit') return fallback;
    if (value !== '') return value;
    node = node.parentNode;
  }
  return fallback;
}

export var BLOCK_TAGS: Record<string, boolean> = {
  html: true,
  body: true,
  div: true,
  p: true,
  h1: true,
  h2: true,
  h3: true,
  h4: true,
  h5: true,
  h6: true,
  ul: true,
  ol: true,
  li: true,
  dl: true,
  dt: true,
  dd: true,
  blockquote: true,
  figure: true,
  figcaption: true,
  pre: true,
  table: true,
  form: true,
  fieldset: true,
  legend: true,
  details: true,
  summary: true,
  article: true,
  aside: true,
  footer: true,
  header: true,
  main: true,
  nav: true,
  section: true,
  hgroup: true,
  dialog: true,
  hr: true,
  address: true,
  menu: true,
  dir: true,
  center: true,
  option: true,
  optgroup: true,
  search: true,
  listing: true,
  plaintext: true,
  xmp: true,
  frameset: true,
  marquee: true,
};
export var NO_DISPLAY_TAGS: Record<string, boolean> = {
  head: true,
  script: true,
  style: true,
  meta: true,
  link: true,
  title: true,
  template: true,
  base: true,
  param: true,
  source: true,
  track: true,
  datalist: true,
  area: true,
  noscript: true,
  rp: true,
};
export var TABLE_TAGS: Record<string, string> = {
  table: 'table',
  tr: 'table-row',
  td: 'table-cell',
  th: 'table-cell',
  thead: 'table-row-group',
  tbody: 'table-row-group',
  tfoot: 'table-row-group',
  caption: 'table-caption',
  colgroup: 'table-column-group',
  col: 'table-column',
};
export var SVG_NO_DISPLAY: Record<string, boolean> = {
  defs: true,
  stop: true,
  metadata: true,
  title: true,
  desc: true,
  style: true,
  script: true,
  symbol: true,
  clipPath: true,
  mask: true,
  pattern: true,
  marker: true,
};
export var PRE_TAGS: Record<string, boolean> = {
  pre: true,
  listing: true,
  plaintext: true,
  xmp: true,
  textarea: true,
};

export function defaultDisplay(element: InnerNode) {
  if (element.hasAttribute && element.hasAttribute('hidden')) {
    var hidden = element.getAttribute('hidden');
    if (hidden === null || String(hidden).toLowerCase() !== 'until-found') {
      return 'none';
    }
  }
  var tag = String(element.localName || '');
  if (element.namespaceURI !== HTML) {
    return SVG_NO_DISPLAY[tag] === true ? 'none' : 'inline';
  }
  tag = tag.toLowerCase();
  if (NO_DISPLAY_TAGS[tag] === true) return 'none';
  if (TABLE_TAGS[tag] !== undefined) return TABLE_TAGS[tag]!;
  if (BLOCK_TAGS[tag] === true) return 'block';
  return 'inline';
}

export function displayOf(element: InnerNode) {
  var value = inlineDeclaration(element, 'display');
  var node: InnerNode | null | undefined = element;
  for (var depth = 0; depth < 64 && value === 'inherit'; depth++) {
    node = node.parentNode;
    if (node === null || node === undefined || node.nodeType !== 1) break;
    value = inlineDeclaration(node, 'display');
  }
  if (value === '' || value === 'inherit') {
    var sheetValue = stylesheetDeclaration(element, 'display');
    if (sheetValue !== '') return sheetValue;
    return defaultDisplay(element);
  }
  return value;
}

export function visibilityOf(element: InnerNode) {
  return inheritedInline(element, 'visibility', 'visible');
}

export function whiteSpaceOf(element: InnerNode) {
  var node: InnerNode | null | undefined = element;
  for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
    if (node.nodeType !== 1) break;
    var value = inlineDeclaration(node, 'white-space');
    if (value === 'inherit') return 'normal';
    if (value !== '') return value;
    if (
      node.namespaceURI === HTML &&
      typeof node.localName === 'string' &&
      PRE_TAGS[node.localName] === true
    ) {
      return 'pre';
    }
    node = node.parentNode;
  }
  return 'normal';
}

export function textTransformOf(element: InnerNode) {
  return inheritedInline(element, 'text-transform', 'none');
}

export function langOf(element: InnerNode) {
  var node: InnerNode | null | undefined = element;
  for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
    if (node.nodeType !== 1) break;
    if (typeof node.getAttribute === 'function') {
      var lang = node.getAttribute('lang');
      if (lang !== null && lang !== undefined && lang !== '') return String(lang);
    }
    node = node.parentNode;
  }
  return '';
}

export function stylesheetDeclaration(element: InnerNode, name: string) {
  var document_ = element.ownerDocument || globalThis.document;
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  )
    return '';
  var result = '';
  var styles = document_.querySelectorAll('style');
  for (var index = 0; index < styles.length; index++) {
    var sheet = String(styles[index]!.textContent || '');
    var rules = sheet.match(/[^{}]+\{[^{}]*\}/g) || [];
    for (var ruleIndex = 0; ruleIndex < rules.length; ruleIndex++) {
      var rule = rules[ruleIndex]!;
      var open = rule.indexOf('{');
      if (open < 0) continue;
      var selectors = rule.slice(0, open).split(',');
      var body = rule.slice(open + 1, rule.lastIndexOf('}'));
      for (var selectorIndex = 0; selectorIndex < selectors.length; selectorIndex++) {
        var selector = selectors[selectorIndex]!.trim();
        if (selector === '' || selector.indexOf('::') !== -1 || /:first-/.test(selector)) continue;
        var matches = false;
        try {
          matches = element.matches(selector);
        } catch (error) {
          matches = false;
        }
        if (!matches) continue;
        var declarations = body.split(';');
        for (var declarationIndex = 0; declarationIndex < declarations.length; declarationIndex++) {
          var declaration = declarations[declarationIndex]!;
          var colon = declaration.indexOf(':');
          if (colon < 0) continue;
          if (declaration.slice(0, colon).trim().toLowerCase() !== name) continue;
          var value = declaration
            .slice(colon + 1)
            .replace(/!important/i, '')
            .trim()
            .toLowerCase();
          if (value !== '') result = value;
        }
      }
    }
  }
  return result;
}

export function pseudoTextTransform(element: InnerNode, pseudo: string) {
  var document_ = element.ownerDocument || globalThis.document;
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  )
    return '';
  var styles = document_.querySelectorAll('style');
  for (var index = 0; index < styles.length; index++) {
    var sheet = String(styles[index]!.textContent || '');
    var rules = sheet.match(/[^{}]+\{[^{}]*\}/g) || [];
    for (var ruleIndex = 0; ruleIndex < rules.length; ruleIndex++) {
      var rule = rules[ruleIndex]!;
      var open = rule.indexOf('{');
      if (open < 0) continue;
      var selectors = rule.slice(0, open).split(',');
      var body = rule.slice(open + 1, rule.lastIndexOf('}'));
      for (var selectorIndex = 0; selectorIndex < selectors.length; selectorIndex++) {
        var selector = selectors[selectorIndex]!.trim();
        var pseudoPattern = new RegExp('::?' + pseudo + '\\s*$');
        if (!pseudoPattern.test(selector)) continue;
        var base = selector.replace(pseudoPattern, '').trim();
        if (base === '') base = '*';
        var matches = false;
        try {
          matches = element.matches(base);
        } catch (error) {
          matches = false;
        }
        if (!matches) continue;
        var declarations = body.split(';');
        for (var declarationIndex = 0; declarationIndex < declarations.length; declarationIndex++) {
          var declaration = declarations[declarationIndex]!;
          var colon = declaration.indexOf(':');
          if (colon < 0) continue;
          var name = declaration.slice(0, colon).trim().toLowerCase();
          if (name !== 'text-transform') continue;
          var value = declaration
            .slice(colon + 1)
            .replace(/!important/i, '')
            .trim()
            .toLowerCase();
          if (value !== '') return value;
        }
      }
    }
  }
  return '';
}

export function transformText(text: string, transform: string, element: InnerNode) {
  if (transform === 'uppercase') {
    var lang = langOf(element);
    if (/^(tr|az)\b/i.test(lang)) {
      return text
        .replace(/i/g, '\u0130')
        .replace(/\u0131/g, 'I')
        .toUpperCase();
    }
    return text.toUpperCase();
  }
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform === 'capitalize') {
    var out = '';
    var word = true;
    for (var index = 0; index < text.length; index++) {
      var character = text.charAt(index);
      if (/\s/.test(character)) {
        word = true;
        out += character;
      } else if (word) {
        out += character.toUpperCase();
        word = false;
      } else {
        out += character;
      }
    }
    return out;
  }
  return text;
}
