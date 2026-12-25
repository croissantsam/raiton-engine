// The accessible name (AccName 2.1) over the DOM, computed styles and shadow
// trees. `index.ts` publishes the hook that the WPT test_driver bridge calls.

import {
  beginStyleScope,
  computedRole,
  computedStyleValue,
  endStyleScope,
  htmlTagOf,
} from './role';
import type { El, ElList, NameCtx, Relocations } from './types';
import { ariaSlotElements } from './aria-idl';

var NAME_FROM_CONTENT_ROLES: Record<string, boolean> = {
  button: true,
  cell: true,
  checkbox: true,
  columnheader: true,
  gridcell: true,
  heading: true,
  link: true,
  listitem: true,
  menuitem: true,
  menuitemcheckbox: true,
  menuitemradio: true,
  option: true,
  radio: true,
  row: true,
  rowheader: true,
  switch: true,
  tab: true,
  tooltip: true,
  treeitem: true,
  comment: true,
  suggestion: true,
};

var NO_CONTENT_TAGS: Record<string, boolean> = {
  tr: true,
  td: true,
  th: true,
  thead: true,
  tbody: true,
  tfoot: true,
};

var NAME_FROM_HEADING_ROLES: Record<string, boolean> = {
  alertdialog: true,
  article: true,
  dialog: true,
};

function asciiTrimText(value: unknown): string {
  return String(value).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
}

function normalizeLabel(value: unknown): string {
  return String(value)
    .replace(/[\t\n\f\r ]+/g, ' ')
    .replace(/^ | $/g, '');
}

function hiddenElementForName(element: El): boolean {
  if (element.hasAttribute && element.hasAttribute('hidden')) return true;
  if (element.getAttribute && element.getAttribute('aria-hidden') === 'true') return true;
  if (computedStyleValue(element, 'display') === 'none') {
    var tag = htmlTagOf(element);
    if (tag === 'dialog') return false;
    if (tag === 'area' && element.hasAttribute && element.hasAttribute('href')) return false;
    return true;
  }
  return false;
}

function visibilityHidden(element: El): boolean {
  var value = computedStyleValue(element, 'visibility');
  return value === 'hidden' || value === 'collapse';
}

function isControlForName(element: El): boolean {
  var tag = htmlTagOf(element);
  if (tag === 'input') return String(element.type || '').toLowerCase() !== 'hidden';
  if (tag === 'select' || tag === 'textarea') return true;
  var role = computedRole(element);
  return (
    role === 'textbox' ||
    role === 'searchbox' ||
    role === 'combobox' ||
    role === 'listbox' ||
    role === 'slider' ||
    role === 'spinbutton'
  );
}

function embeddedControlText(element: El): string {
  var role = computedRole(element);
  if (role === 'slider' || role === 'spinbutton' || role === 'progressbar' || role === 'meter') {
    var text = element.getAttribute('aria-valuetext');
    if (text !== null && text !== undefined && asciiTrimText(text) !== '') return text;
    var now = element.getAttribute('aria-valuenow');
    if (now !== null && now !== undefined && asciiTrimText(now) !== '') return now;
  }
  var tag = htmlTagOf(element);
  if (role === 'listbox' && tag !== 'select') {
    var selected = element.querySelector ? element.querySelector('[aria-selected="true"]') : null;
    if (selected !== null && selected !== undefined) return String(selected.textContent || '');
  }
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    if (tag === 'select') {
      var option: El | null = null;
      var options =
        element.options ||
        (element.querySelectorAll ? element.querySelectorAll('option') : ([] as unknown as ElList));
      for (var i = 0; i < options.length; i += 1) {
        var candidate = options[i] as El;
        if (candidate.selected || (candidate.hasAttribute && candidate.hasAttribute('selected'))) {
          option = candidate;
          break;
        }
      }
      if (option !== null && option !== undefined) {
        var label = option.getAttribute && option.getAttribute('label');
        if (label !== null && label !== undefined && asciiTrimText(label) !== '') {
          return label;
        }
        return String(option.textContent || '');
      }
      var value = element.value;
      return typeof value === 'string' ? value : '';
    }
    var controlValue = element.value;
    if (typeof controlValue === 'string') return controlValue;
    var attr = element.getAttribute && element.getAttribute('value');
    if (attr !== null && attr !== undefined) return attr;
    return String(element.textContent || '');
  }
  if (role === 'combobox' || role === 'textbox' || role === 'searchbox') {
    var fieldValue = element.value;
    if (typeof fieldValue === 'string') return fieldValue;
    return String(element.textContent || '');
  }
  return String(element.textContent || '');
}

function composedChildren(element: El): El[] {
  if (element.shadowRoot !== null && element.shadowRoot !== undefined) {
    var shadow = element.shadowRoot.childNodes || ([] as unknown as ElList);
    var list: El[] = [];
    for (var i = 0; i < shadow.length; i += 1) list.push(shadow[i] as El);
    return list;
  }
  var nodes = element.childNodes || ([] as unknown as ElList);
  var out: El[] = [];
  for (var index = 0; index < nodes.length; index += 1) out.push(nodes[index] as El);
  return out;
}

function resolveReferenceTargetElement(element: El | null | undefined): El | null | undefined {
  var current = element;
  for (var depth = 0; depth < 64 && current !== null && current !== undefined; depth += 1) {
    var record = (
      current as unknown as {
        __zipHostShadowRecord?: {
          root?: {
            getElementById?: (id: string) => El | null;
            querySelectorAll?: (selector: string) => ElList;
          };
          referenceTarget?: string | null;
        };
      }
    ).__zipHostShadowRecord;
    if (
      record === undefined ||
      record.root === undefined ||
      record.referenceTarget === null ||
      record.referenceTarget === undefined
    ) {
      return current;
    }
    var targetId = record.referenceTarget;
    if (targetId === '') return null;
    var root = record.root;
    var found: El | null = null;
    if (typeof root.getElementById === 'function') {
      found = root.getElementById(targetId);
    }
    if ((found === null || found === undefined) && typeof root.querySelectorAll === 'function') {
      var all = root.querySelectorAll('*');
      for (var index = 0; index < all.length; index += 1) {
        var candidate = all[index] as El;
        if (candidate.getAttribute && candidate.getAttribute('id') === targetId) {
          found = candidate;
          break;
        }
      }
    }
    if (found === null || found === undefined) return null;
    current = found;
  }
  return current;
}

function findById(element: El, id: string): El | null {
  var root = element.getRootNode ? element.getRootNode() : element.ownerDocument;
  var target: El | null = null;
  if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
    var found = root.getElementById(id);
    if (found !== null && found !== undefined) target = found;
  }
  if (target === null || target === undefined) {
    var doc = element.ownerDocument;
    if (doc !== null && doc !== undefined && typeof doc.getElementById === 'function') {
      target = doc.getElementById(id) || null;
    }
  }
  if (target === null || target === undefined) return null;
  var resolved = resolveReferenceTargetElement(target);
  return resolved === null || resolved === undefined ? null : resolved;
}

function referencedTargetsFor(element: El, attrName: string): El[] {
  if (!element || !element.getAttribute) return [];
  var raw = element.getAttribute(attrName);
  if (raw === null || raw === undefined || asciiTrimText(raw) === '') return [];
  var ids = String(raw).split(/[\t\n\f\r ]+/);
  var found: El[] = [];
  for (var i = 0; i < ids.length; i += 1) {
    if (!ids[i]) continue;
    var target = findById(element, ids[i] as string);
    if (target !== null && target !== undefined && found.indexOf(target) === -1) {
      found.push(target);
    }
  }
  return found;
}

function renderHiddenSelf(element: El): boolean {
  if (element.hasAttribute && element.hasAttribute('hidden')) return true;
  if (computedStyleValue(element, 'display') === 'none') return true;
  return false;
}

function renderHiddenWithAncestors(element: El): boolean {
  var node: El | null | undefined = element;
  var steps = 0;
  while (node && node.nodeType === 1 && steps < 128) {
    if (renderHiddenSelf(node)) return true;
    node = node.parentElement;
    steps += 1;
  }
  return false;
}

function ariaRelocationsFor(element: El): Relocations {
  var doc =
    element.ownerDocument ||
    ((globalThis as unknown as { document?: unknown }).document as El | undefined);
  var map = new Map<El, El[]>();
  var relocated: El[] = [];
  if (!doc || typeof doc.querySelectorAll !== 'function') {
    return { map: map, relocated: relocated };
  }
  var owners: ArrayLike<El>;
  try {
    var docElements = doc as unknown as {
      getElementsByTagName?: (name: string) => ArrayLike<El>;
    };
    owners =
      typeof docElements.getElementsByTagName === 'function'
        ? docElements.getElementsByTagName('*')
        : doc.querySelectorAll('[aria-owns]');
  } catch (error) {
    owners = [] as unknown as ElList;
  }
  for (var i = 0; i < owners.length; i += 1) {
    var owner = owners[i] as El;
    if (!owner.getAttribute || owner.getAttribute('aria-owns') === null) continue;
    if (hiddenElementForName(owner) || visibilityHidden(owner)) continue;
    var targets = referencedTargetsFor(owner, 'aria-owns');
    var valid: El[] = [];
    for (var t = 0; t < targets.length; t += 1) {
      var target = targets[t] as El;
      if (target === owner || target === element) continue;
      if (target.getAttribute && target.getAttribute('aria-hidden') === 'true') continue;
      if (renderHiddenWithAncestors(target)) continue;
      if (valid.indexOf(target) === -1) valid.push(target);
    }
    if (valid.length === 0) continue;
    map.set(owner, valid);
    for (var v = 0; v < valid.length; v += 1) {
      if (relocated.indexOf(valid[v] as El) === -1) relocated.push(valid[v] as El);
    }
  }
  return { map: map, relocated: relocated };
}

function transformText(text: unknown, element: El): string {
  var transform = computedStyleValue(element, 'text-transform');
  if (transform === 'uppercase') return String(text).toUpperCase();
  if (transform === 'lowercase') return String(text).toLowerCase();
  if (transform === 'capitalize') {
    return String(text).replace(/(^|[\t\n\f\r ])([^\t\n\f\r ])/g, function (m, a, b) {
      return a + String(b).toUpperCase();
    });
  }
  return String(text);
}

interface PseudoContentRule {
  base: string;
  pseudo: string;
  content: string | undefined;
  counterSet: string | undefined;
  counterReset: string | undefined;
  counterIncrement: string | undefined;
}

interface PseudoDecls {
  content?: string;
  counterSet?: string;
  counterReset?: string;
  counterIncrement?: string;
}

interface CounterItem {
  name: string;
  value: number;
}

var PSEUDO_SUFFIXES = [
  '::before',
  '::before',
  ':before',
  '::before',
  '::after',
  '::after',
  ':after',
  '::after',
  '::marker',
  '::marker',
  ':marker',
  '::marker',
];

var pseudoRuleDoc: unknown = null;
var pseudoRuleSource = '';
var pseudoRules: PseudoContentRule[] = [];
var pseudoRuleCallId = -1;
var pseudoCallId = 0;
var cssomRuleCallId = -1;
var cssomRuleDoc: unknown = null;
var cssomRuleCache: PseudoContentRule[] = [];

function declarationValue(declarations: string, name: string): string | undefined {
  var pattern = new RegExp('(?:^|;)\\s*' + name + '\\s*:\\s*([^;]+)', 'gi');
  var match: RegExpExecArray | null;
  var value: string | undefined;
  while ((match = pattern.exec(declarations)) !== null) {
    value = String(match[1]).trim();
  }
  return value;
}

function addPseudoRules(
  selectorText: string,
  content: string | undefined,
  counterSet: string | undefined,
  counterReset: string | undefined,
  counterIncrement: string | undefined,
  out: PseudoContentRule[],
): void {
  if (
    content === undefined &&
    counterSet === undefined &&
    counterReset === undefined &&
    counterIncrement === undefined
  ) {
    return;
  }
  var selectors = String(selectorText).split(',');
  for (var s = 0; s < selectors.length; s += 1) {
    var selector = (selectors[s] as string).trim();
    if (selector === '') continue;
    var lower = selector.toLowerCase();
    var pseudo = '';
    var base = selector;
    for (var p = 0; p < PSEUDO_SUFFIXES.length; p += 2) {
      var suffix = PSEUDO_SUFFIXES[p] as string;
      var at = lower.lastIndexOf(suffix);
      if (at === -1 || at + suffix.length !== lower.length) continue;
      pseudo = PSEUDO_SUFFIXES[p + 1] as string;
      base = selector.slice(0, selector.length - suffix.length).trim();
      break;
    }
    out.push({
      base: base,
      pseudo: pseudo,
      content: pseudo === '' ? undefined : content,
      counterSet: counterSet,
      counterReset: counterReset,
      counterIncrement: counterIncrement,
    });
  }
}

function cssomPseudoRules(doc: El): PseudoContentRule[] {
  if (doc === cssomRuleDoc && pseudoCallId === cssomRuleCallId) return cssomRuleCache;
  var out: PseudoContentRule[] = [];
  try {
    var sheets = (doc as unknown as { styleSheets?: ArrayLike<unknown> }).styleSheets;
    if (sheets === undefined || sheets === null) return out;
    for (var i = 0; i < sheets.length; i += 1) {
      var sheet = sheets[i] as { cssRules?: ArrayLike<unknown> };
      var rules = sheet && sheet.cssRules;
      if (rules === undefined || rules === null) continue;
      for (var j = 0; j < rules.length; j += 1) {
        var rule = rules[j] as {
          selectorText?: unknown;
          style?: { getPropertyValue?: (name: string) => string };
        };
        if (rule === null || rule === undefined || typeof rule.selectorText !== 'string') continue;
        var style = rule.style;
        if (style === undefined || style === null || typeof style.getPropertyValue !== 'function') {
          continue;
        }
        var content = style.getPropertyValue('content');
        var cset = style.getPropertyValue('counter-set');
        var creset = style.getPropertyValue('counter-reset');
        var cinc = style.getPropertyValue('counter-increment');
        addPseudoRules(
          rule.selectorText,
          content === '' ? undefined : content,
          cset === '' ? undefined : cset,
          creset === '' ? undefined : creset,
          cinc === '' ? undefined : cinc,
          out,
        );
      }
    }
  } catch (error) {}
  cssomRuleDoc = doc;
  cssomRuleCallId = pseudoCallId;
  cssomRuleCache = out;
  return out;
}

function pseudoContentRulesFor(element: El): PseudoContentRule[] {
  var doc =
    element.ownerDocument ||
    ((globalThis as unknown as { document?: unknown }).document as El | undefined);
  if (!doc || typeof doc.querySelectorAll !== 'function') return [];
  if (doc === pseudoRuleDoc && pseudoCallId === pseudoRuleCallId) return pseudoRules;
  var styles: ArrayLike<El>;
  try {
    var docStyles = doc as unknown as {
      getElementsByTagName?: (name: string) => ArrayLike<El>;
    };
    styles =
      typeof docStyles.getElementsByTagName === 'function'
        ? docStyles.getElementsByTagName('style')
        : doc.querySelectorAll('style');
  } catch (error) {
    return [];
  }
  var parts: string[] = [];
  for (var i = 0; i < styles.length; i += 1) {
    parts.push(String((styles[i] as El).textContent || ''));
  }
  var rawSource = parts.join('\u0001');
  var sheets = (doc as unknown as { styleSheets?: ArrayLike<unknown> }).styleSheets;
  var sheetCount = sheets !== undefined && sheets !== null ? sheets.length : 0;
  if (sheetCount === 0 && rawSource === '') {
    pseudoRuleDoc = doc;
    pseudoRuleSource = '';
    pseudoRuleCallId = pseudoCallId;
    pseudoRules = [];
    return pseudoRules;
  }
  var fromCssom = sheetCount > 0 ? cssomPseudoRules(doc as unknown as El) : [];
  var cssomSignature = '';
  for (var c = 0; c < fromCssom.length; c += 1) {
    var cr = fromCssom[c] as PseudoContentRule;
    cssomSignature +=
      cr.base +
      '|' +
      cr.pseudo +
      '|' +
      (cr.content || '') +
      '|' +
      (cr.counterSet || '') +
      '|' +
      (cr.counterReset || '') +
      '|' +
      (cr.counterIncrement || '') +
      '\u0002';
  }
  var source = rawSource + '\u0003' + cssomSignature;
  if (doc === pseudoRuleDoc && source === pseudoRuleSource) {
    pseudoRuleCallId = pseudoCallId;
    return pseudoRules;
  }
  pseudoRuleDoc = doc;
  pseudoRuleSource = source;
  pseudoRuleCallId = pseudoCallId;
  pseudoRules = [];
  var text = rawSource.replace(/\/\*[\s\S]*?\*\//g, '');
  var block = /([^{}]+)\{([^{}]*)\}/g;
  var match: RegExpExecArray | null;
  while ((match = block.exec(text)) !== null) {
    var declarations = String(match[2]);
    addPseudoRules(
      String(match[1]),
      declarationValue(declarations, 'content'),
      declarationValue(declarations, 'counter-set'),
      declarationValue(declarations, 'counter-reset'),
      declarationValue(declarations, 'counter-increment'),
      pseudoRules,
    );
  }
  for (var d = 0; d < fromCssom.length; d += 1) {
    pseudoRules.push(fromCssom[d] as PseudoContentRule);
  }
  return pseudoRules;
}

function selectorMatches(element: El, selector: string): boolean {
  if (selector === '') return true;
  if (selector === ':root') {
    var owner = element.ownerDocument as unknown as { documentElement?: El } | null | undefined;
    return owner !== null && owner !== undefined && element === owner.documentElement;
  }
  try {
    return typeof element.matches === 'function' && element.matches(selector);
  } catch (error) {
    return false;
  }
}

function effectivePseudoRule(element: El, pseudo: string): PseudoDecls {
  var out: PseudoDecls = {};
  var rules = pseudoContentRulesFor(element);
  for (var i = 0; i < rules.length; i += 1) {
    var rule = rules[i] as PseudoContentRule;
    if (rule.pseudo !== pseudo) continue;
    if (!selectorMatches(element, rule.base)) continue;
    if (rule.content !== undefined) out.content = rule.content;
    if (rule.counterSet !== undefined) out.counterSet = rule.counterSet;
    if (rule.counterReset !== undefined) out.counterReset = rule.counterReset;
    if (rule.counterIncrement !== undefined) out.counterIncrement = rule.counterIncrement;
  }
  return out;
}

function effectiveElementCounters(element: El): PseudoDecls {
  var out: PseudoDecls = {};
  var rules = pseudoContentRulesFor(element);
  for (var i = 0; i < rules.length; i += 1) {
    var rule = rules[i] as PseudoContentRule;
    if (rule.pseudo !== '') continue;
    if (!selectorMatches(element, rule.base)) continue;
    if (rule.counterSet !== undefined) out.counterSet = rule.counterSet;
    if (rule.counterReset !== undefined) out.counterReset = rule.counterReset;
    if (rule.counterIncrement !== undefined) out.counterIncrement = rule.counterIncrement;
  }
  var style = element.getAttribute ? element.getAttribute('style') : null;
  if (style !== null && style !== undefined) {
    var text = String(style);
    var cset = declarationValue(text, 'counter-set');
    var creset = declarationValue(text, 'counter-reset');
    var cinc = declarationValue(text, 'counter-increment');
    if (cset !== undefined) out.counterSet = cset;
    if (creset !== undefined) out.counterReset = creset;
    if (cinc !== undefined) out.counterIncrement = cinc;
  }
  return out;
}

function parseCounterItems(value: string | undefined, defaultValue: number): CounterItem[] {
  var out: CounterItem[] = [];
  if (value === undefined) return out;
  var trimmed = value.trim();
  if (trimmed === '' || /^(none|initial|inherit|unset|revert)$/i.test(trimmed)) return out;
  var words = trimmed.split(/\s+/);
  var i = 0;
  while (i < words.length) {
    var name = words[i] as string;
    i += 1;
    if (name === '' || /^[+-]?\d/.test(name)) continue;
    var num = defaultValue;
    if (i < words.length && /^[+-]?\d+$/.test(words[i] as string)) {
      num = parseInt(words[i] as string, 10);
      i += 1;
    }
    out.push({ name: name, value: num });
  }
  return out;
}

function applyCounterDeclarations(
  declarations: PseudoDecls,
  active: Record<string, number | undefined>,
  restore: Record<string, number | undefined>,
  restoreNames: string[],
): void {
  var reset = parseCounterItems(declarations.counterReset, 0);
  for (var r = 0; r < reset.length; r += 1) {
    var item = reset[r] as CounterItem;
    if (!(item.name in restore)) {
      restore[item.name] = active[item.name];
      restoreNames.push(item.name);
    }
    active[item.name] = item.value;
  }
  var set = parseCounterItems(declarations.counterSet, 0);
  for (var s = 0; s < set.length; s += 1) {
    var sitem = set[s] as CounterItem;
    if (!(sitem.name in restore)) {
      restore[sitem.name] = active[sitem.name];
      restoreNames.push(sitem.name);
    }
    active[sitem.name] = sitem.value;
  }
  var inc = parseCounterItems(declarations.counterIncrement, 1);
  for (var n = 0; n < inc.length; n += 1) {
    var iitem = inc[n] as CounterItem;
    var current = active[iitem.name];
    if (current !== undefined) {
      active[iitem.name] = current + iitem.value;
    } else {
      active[iitem.name] = iitem.value;
      if (!(iitem.name in restore)) {
        restore[iitem.name] = undefined;
        restoreNames.push(iitem.name);
      }
    }
  }
}

var counterCacheKey = '';
var counterValues: Map<El, Map<string, Record<string, number | undefined>>> = new Map();

function getCounterValue(element: El, pseudo: string, name: string): number {
  ensureCountersFor(element);
  var byPseudo = counterValues.get(element);
  var state = byPseudo === undefined ? undefined : byPseudo.get(pseudo);
  if (state === undefined) return 0;
  var value = state[name];
  return typeof value === 'number' ? value : 0;
}

function recordPseudoCounters(
  element: El,
  pseudo: string,
  active: Record<string, number | undefined>,
): void {
  var declarations = effectivePseudoRule(element, pseudo);
  var needsState =
    declarations.counterSet !== undefined ||
    declarations.counterReset !== undefined ||
    declarations.counterIncrement !== undefined ||
    (declarations.content !== undefined && declarations.content.indexOf('counter(') !== -1);
  if (!needsState) return;
  var restore: Record<string, number | undefined> = {};
  var restoreNames: string[] = [];
  applyCounterDeclarations(declarations, active, restore, restoreNames);
  var byPseudo = counterValues.get(element);
  if (byPseudo === undefined) {
    byPseudo = new Map();
    counterValues.set(element, byPseudo);
  }
  byPseudo.set(pseudo, Object.assign({}, active));
  for (var n = restoreNames.length - 1; n >= 0; n -= 1) {
    var name = restoreNames[n] as string;
    active[name] = restore[name];
  }
}

function walkCounterTree(node: El, active: Record<string, number | undefined>): void {
  if (node.nodeType !== 1) return;
  var tag = htmlTagOf(node);
  if (tag === 'script' || tag === 'style' || tag === 'link' || tag === 'meta' || tag === 'title') {
    return;
  }
  var restore: Record<string, number | undefined> = {};
  var restoreNames: string[] = [];
  applyCounterDeclarations(effectiveElementCounters(node), active, restore, restoreNames);
  if (tag !== 'head') {
    recordPseudoCounters(node, '::marker', active);
    recordPseudoCounters(node, '::before', active);
  }
  var children = node.childNodes;
  if (children !== undefined && children !== null) {
    for (var i = 0; i < children.length; i += 1) {
      var child = children[i] as El;
      if (child.nodeType === 1) walkCounterTree(child, active);
    }
  }
  if (tag !== 'head') recordPseudoCounters(node, '::after', active);
  for (var n = restoreNames.length - 1; n >= 0; n -= 1) {
    var name = restoreNames[n] as string;
    active[name] = restore[name];
  }
}

function ensureCountersFor(element: El): void {
  pseudoContentRulesFor(element);
  if (pseudoRuleSource === counterCacheKey) return;
  counterCacheKey = pseudoRuleSource;
  counterValues = new Map();
  var doc =
    element.ownerDocument ||
    ((globalThis as unknown as { document?: unknown }).document as El | undefined);
  var root = doc as unknown as { documentElement?: El } | null | undefined;
  if (!root || !root.documentElement) return;
  walkCounterTree(root.documentElement, {});
}

function splitContentAlt(value: string): string[] {
  var parts: string[] = [];
  var depth = 0;
  var quote = '';
  var start = 0;
  for (var i = 0; i < value.length; i += 1) {
    var ch = value.charAt(i);
    if (quote !== '') {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      if (depth > 0) depth -= 1;
    } else if (ch === '/' && depth === 0) {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

function formatCounterValue(value: number): string {
  return String(Math.round(Number(value) || 0));
}

function evaluateContentExpr(element: El, pseudo: string, expr: string): string {
  var text = String(expr);
  var trimmed = text.trim().toLowerCase();
  if (trimmed === 'none' || trimmed === 'normal') return '';
  var out = '';
  var i = 0;
  var length = text.length;
  while (i < length) {
    var ch = text.charAt(i);
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      var quote = ch;
      i += 1;
      var content = '';
      while (i < length) {
        var c = text.charAt(i);
        if (c === '\\' && i + 1 < length) {
          content += text.charAt(i + 1);
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        content += c;
        i += 1;
      }
      out += content;
      continue;
    }
    if (/[A-Za-z_-]/.test(ch)) {
      var start = i;
      while (i < length && /[A-Za-z0-9_-]/.test(text.charAt(i))) i += 1;
      var name = text.slice(start, i).toLowerCase();
      while (i < length && /\s/.test(text.charAt(i))) i += 1;
      if (i < length && text.charAt(i) === '(') {
        var depth = 0;
        var begin = i;
        while (i < length) {
          var pc = text.charAt(i);
          if (pc === '"' || pc === "'") {
            var q = pc;
            i += 1;
            while (i < length) {
              if (text.charAt(i) === '\\') i += 2;
              else if (text.charAt(i) === q) {
                i += 1;
                break;
              } else i += 1;
            }
            continue;
          }
          if (pc === '(') depth += 1;
          else if (pc === ')') {
            depth -= 1;
            if (depth === 0) {
              i += 1;
              break;
            }
          }
          i += 1;
        }
        var args = text.slice(begin + 1, Math.max(begin + 1, i - 1));
        if (name === 'attr') {
          var attrName = args.trim().split(/[\s,]/)[0] || '';
          var attrValue = element.getAttribute ? element.getAttribute(attrName) : null;
          if (attrValue !== null && attrValue !== undefined) out += attrValue;
        } else if (name === 'counter') {
          var comma = args.indexOf(',');
          var counterName = (comma === -1 ? args : args.slice(0, comma)).trim();
          out += formatCounterValue(getCounterValue(element, pseudo, counterName));
        }
        continue;
      }
      continue;
    }
    i += 1;
  }
  return out;
}

function evaluatePseudoContent(element: El, pseudo: string, content: string): string {
  var value = String(content);
  var trimmed = value.trim().toLowerCase();
  if (trimmed === 'none' || trimmed === 'normal') return '';
  var parts = splitContentAlt(value);
  if (parts.length > 1) {
    var alt = evaluateContentExpr(element, pseudo, parts[1] as string);
    if (alt !== '' && !/\s$/.test(alt)) alt += ' ';
    return alt;
  }
  return evaluateContentExpr(element, pseudo, value);
}

function pseudoContentText(element: El, pseudo: string): string {
  var declarations = effectivePseudoRule(element, pseudo);
  if (declarations.content === undefined) return '';
  return evaluatePseudoContent(element, pseudo, declarations.content);
}

function markerText(element: El): string {
  if (htmlTagOf(element) !== 'li') return '';
  var declarations = effectivePseudoRule(element, '::marker');
  if (declarations.content !== undefined) {
    var content = evaluatePseudoContent(element, '::marker', declarations.content);
    if (content === '') return '';
    return /\s$/.test(content) ? content : content + ' ';
  }
  var parent = element.parentElement;
  if (parent === null || parent === undefined) return '';
  var parentTag = htmlTagOf(parent);
  if (parentTag === 'ul' || parentTag === 'menu') return '\u2022 ';
  if (parentTag === 'ol') {
    var start = 1;
    var attr = parent.getAttribute ? parent.getAttribute('start') : null;
    if (attr !== null && attr !== undefined && /^[+-]?\d+$/.test(String(attr).trim())) {
      start = parseInt(String(attr).trim(), 10);
    }
    var before = 0;
    var children = parent.childNodes;
    if (children !== undefined && children !== null) {
      for (var i = 0; i < children.length; i += 1) {
        var child = children[i] as El;
        if (child === element) break;
        if (child.nodeType === 1 && htmlTagOf(child) === 'li') before += 1;
      }
    }
    return String(start + before) + '. ';
  }
  return '';
}

function childContentPart(child: El, ctx: NameCtx, hiddenVisibility: boolean, parent: El): string {
  if (child === ctx.skip) return '';
  if (child.nodeType === 3) {
    if (hiddenVisibility && !ctx.referenced && !ctx.includeHidden) return '';
    return transformText(String(child.data || child.textContent || ''), parent);
  }
  if (child.nodeType !== 1) return '';
  if (ctx.excludeActions && ctx.excludeActions.indexOf(child) !== -1) return '';
  if (ctx.relocated && ctx.relocated.indexOf(child) !== -1) return '';
  if (hiddenElementForName(child) && !ctx.includeHidden) return '';
  var display = computedStyleValue(child, 'display');
  if (display === 'none' && !ctx.includeHidden) return '';
  var part = textAlt(child, {
    referenced: false,
    visited: ctx.visited,
    chain: ctx.chain,
    content: true,
    skip: ctx.skip,
    includeHidden: ctx.includeHidden === true,
    excludeActions: ctx.excludeActions,
    relocations: ctx.relocations,
    relocated: ctx.relocated,
  });
  if (part === '') return '';
  if (display === 'inline' || display === '') return part;
  return ' ' + part + ' ';
}

function contentParts(element: El, ctx: NameCtx): string {
  var out = '';
  var marker = markerText(element);
  if (marker !== '') out += marker;
  var before = pseudoContentText(element, '::before');
  if (before !== '') out += before;
  var children = composedChildren(element);
  var hiddenVisibility = visibilityHidden(element);
  for (var i = 0; i < children.length; i += 1) {
    var child = children[i] as El;
    if (child.nodeType === 1 && htmlTagOf(child) === 'slot') {
      var assigned =
        typeof child.assignedNodes === 'function'
          ? child.assignedNodes({ flatten: true })
          : ([] as unknown as ElList);
      var slotted =
        assigned && assigned.length > 0 ? assigned : child.childNodes || ([] as unknown as ElList);
      var slotHidden = visibilityHidden(child);
      for (var s = 0; s < slotted.length; s += 1) {
        out += childContentPart(slotted[s] as El, ctx, slotHidden, element);
      }
      continue;
    }
    out += childContentPart(child, ctx, hiddenVisibility, element);
  }
  if (ctx.relocations && ctx.relocations.map.has(element)) {
    var ownedTargets = ctx.relocations.map.get(element) || [];
    for (var o = 0; o < ownedTargets.length; o += 1) {
      var owned = ownedTargets[o] as El;
      if (ctx.excludeActions && ctx.excludeActions.indexOf(owned) !== -1) continue;
      var ownedText = textAlt(owned, {
        referenced: true,
        visited: ctx.visited,
        chain: ctx.chain,
        content: false,
        skip: ctx.skip,
        includeHidden: false,
        excludeActions: ctx.excludeActions,
        relocated: ctx.relocated,
      });
      if (ownedText !== '') {
        var ownedDisplay = computedStyleValue(owned, 'display');
        if (ownedDisplay === 'inline' || ownedDisplay === '') out += ownedText;
        else out += ' ' + ownedText + ' ';
      }
    }
  }
  var after = pseudoContentText(element, '::after');
  if (after !== '') out += after;
  return out;
}

function labelContentText(label: El, ctx: NameCtx, skip: El): string {
  return contentParts(label, {
    referenced: true,
    visited: ctx.visited,
    chain: ctx.chain,
    content: false,
    skip: skip,
    excludeActions: ctx.excludeActions,
    relocations: ctx.relocations,
    relocated: ctx.relocated,
  });
}

function collectLabelsForElement(node: El, control: El, found: El[]): void {
  if (node === null || node === undefined) return;
  if (
    node.nodeType === 1 &&
    htmlTagOf(node) === 'label' &&
    (node as unknown as { control?: unknown }).control === control
  ) {
    found.push(node);
  }
  var record = (
    node as unknown as {
      __zipHostShadowRecord?: { root?: { childNodes?: ArrayLike<El> } };
    }
  ).__zipHostShadowRecord;
  if (record !== undefined && record.root !== undefined && record.root.childNodes !== undefined) {
    var shadowChildren = record.root.childNodes;
    for (var s = 0; s < shadowChildren.length; s += 1) {
      collectLabelsForElement(shadowChildren[s] as El, control, found);
    }
  }
  var children = node.childNodes;
  if (children !== undefined && children !== null) {
    for (var index = 0; index < children.length; index += 1) {
      collectLabelsForElement(children[index] as El, control, found);
    }
  }
}

function labelableElement(tag: string, element: El): boolean {
  if (tag === 'input') {
    return String(element.type || '').toLowerCase() !== 'hidden';
  }
  return (
    tag === 'select' ||
    tag === 'textarea' ||
    tag === 'button' ||
    tag === 'output' ||
    tag === 'meter' ||
    tag === 'progress'
  );
}

function figureCaptionText(element: El, ctx: NameCtx): string {
  var figure = element.parentElement;
  if (figure === null || figure === undefined || htmlTagOf(figure) !== 'figure') {
    return '';
  }
  var caption: El | null = null;
  var children = figure.children || ([] as unknown as ElList);
  for (var i = 0; i < children.length; i += 1) {
    var child = children[i] as El;
    var tag = htmlTagOf(child);
    if (tag === 'figcaption') {
      caption = child;
      continue;
    }
    if (child !== element) return '';
  }
  var nodes = figure.childNodes || ([] as unknown as ElList);
  for (var j = 0; j < nodes.length; j += 1) {
    var node = nodes[j] as El;
    if (node.nodeType === 3 && String(node.data || '').trim() !== '') return '';
  }
  if (caption === null) return '';
  return labelContentText(caption, ctx, element);
}

function hostLanguageLabel(element: El, ctx: NameCtx): string | null {
  var tag = htmlTagOf(element);
  var ns = element.namespaceURI;
  if (ns === 'http://www.w3.org/2000/svg') {
    var svgChildren = element.children || ([] as unknown as ElList);
    for (var t = 0; t < svgChildren.length; t += 1) {
      var svgChild = svgChildren[t] as El;
      if (htmlTagOf(svgChild) !== 'title') continue;
      var titleText = svgChild.textContent;
      if (titleText !== null && titleText !== undefined && asciiTrimText(titleText) !== '') {
        return String(titleText);
      }
    }
    var xlinkTitle = element.getAttribute && element.getAttribute('xlink:title');
    if (xlinkTitle !== null && xlinkTitle !== undefined && asciiTrimText(xlinkTitle) !== '') {
      return xlinkTitle;
    }
    return null;
  }
  if (tag === 'img' || tag === 'area') {
    if (element.hasAttribute && element.hasAttribute('alt')) {
      var alt = element.getAttribute('alt');
      return alt === null || alt === undefined ? '' : alt;
    }
    return null;
  }
  if (tag === 'optgroup') {
    var legends = element.children || ([] as unknown as ElList);
    if (
      legends.length > 0 &&
      htmlTagOf(legends[0] as El) === 'legend' &&
      !hiddenElementForName(legends[0] as El)
    ) {
      return labelContentText(legends[0] as El, ctx, element);
    }
    var groupLabel = element.getAttribute && element.getAttribute('label');
    if (groupLabel !== null && groupLabel !== undefined && asciiTrimText(groupLabel) !== '')
      return groupLabel;
    return null;
  }
  if (tag === 'option') {
    var optionLabel = element.getAttribute && element.getAttribute('label');
    if (optionLabel !== null && optionLabel !== undefined && asciiTrimText(optionLabel) !== '')
      return optionLabel;
    return String(element.textContent || '');
  }
  if (tag === 'fieldset') {
    var legendsFound = element.querySelectorAll
      ? element.querySelectorAll('legend')
      : ([] as unknown as ElList);
    for (var lg = 0; lg < legendsFound.length; lg += 1) {
      var legend = legendsFound[lg] as El;
      if (hiddenElementForName(legend)) continue;
      return labelContentText(legend, ctx, element);
    }
    return null;
  }
  if (tag === 'table') {
    var captions = element.querySelectorAll
      ? element.querySelectorAll('caption')
      : ([] as unknown as ElList);
    for (var c = 0; c < captions.length; c += 1) {
      var captionNode = captions[c] as El;
      if (hiddenElementForName(captionNode)) continue;
      return labelContentText(captionNode, ctx, element);
    }
    return null;
  }
  if (!labelableElement(tag, element)) return null;
  var doc = element.ownerDocument;
  if (doc === null || doc === undefined) return null;
  var labels: El[] = [];
  var labelStart: El = doc as unknown as El;
  if (element.isConnected !== true && typeof element.getRootNode === 'function') {
    var detachedRoot = element.getRootNode() as El | null;
    if (detachedRoot !== null && detachedRoot !== undefined) labelStart = detachedRoot;
  }
  collectLabelsForElement(labelStart, element, labels);
  var parts: string[] = [];
  for (var k = 0; k < labels.length; k += 1) {
    var label = labels[k] as El;
    if (hiddenElementForName(label)) continue;
    var text = labelContentText(label, ctx, element);
    if (asciiTrimText(text) !== '') parts.push(text);
  }
  if (parts.length > 0) return parts.join(' ');
  if (tag === 'input') {
    var inputType = String(element.type || element.getAttribute('type') || 'text').toLowerCase();
    if (inputType === 'image' && element.hasAttribute && element.hasAttribute('alt')) {
      return element.getAttribute('alt') || '';
    }
    if (inputType === 'button' || inputType === 'submit' || inputType === 'reset') {
      var inputValue = element.getAttribute && element.getAttribute('value');
      if (inputValue !== null && inputValue !== undefined) return inputValue;
    }
  }
  return null;
}

function headingTextOf(element: El, ctx: NameCtx): string {
  var children = element.children || ([] as unknown as ElList);
  for (var i = 0; i < children.length; i += 1) {
    var node = children[i] as El;
    if (hiddenElementForName(node)) continue;
    if (computedRole(node) === 'heading') {
      return textAlt(node, {
        referenced: true,
        visited: ctx.visited,
        chain: ctx.chain,
        content: false,
        skip: ctx.skip,
        includeHidden: false,
        excludeActions: ctx.excludeActions,
        relocations: ctx.relocations,
        relocated: ctx.relocated,
      });
    }
    var nested = headingTextOf(node, ctx);
    if (asciiTrimText(nested) !== '') return nested;
  }
  return '';
}

function textAlt(element: El, ctx: NameCtx): string {
  if (element === null || element === undefined || element.nodeType !== 1) return '';
  if (ctx.content && ctx.visited.indexOf(element) !== -1) return '';
  if (!ctx.referenced && !ctx.includeHidden && hiddenElementForName(element)) return '';
  var skipText = visibilityHidden(element) && !ctx.referenced && ctx.includeHidden !== true;
  var includeHidden =
    ctx.includeHidden === true ||
    (ctx.referenced && (hiddenElementForName(element) || visibilityHidden(element)));
  if (ctx.content && isControlForName(element)) return embeddedControlText(element);
  var chain = ctx.chain;
  if (chain.indexOf(element) === -1 && !skipText) {
    var labelledby = element.getAttribute && element.getAttribute('aria-labelledby');
    var slotRefs = ariaSlotElements(element);
    if (
      (labelledby !== null && labelledby !== undefined && asciiTrimText(labelledby) !== '') ||
      (slotRefs !== null && slotRefs.length > 0)
    ) {
      chain.push(element);
      var refs: El[] = [];
      if (slotRefs !== null && slotRefs.length > 0) {
        for (var r = 0; r < slotRefs.length; r += 1) refs.push(slotRefs[r] as El);
      } else {
        var ids = String(labelledby).split(/[\t\n\f\r ]+/);
        for (var i = 0; i < ids.length; i += 1) {
          if (!ids[i]) continue;
          var ref = findById(element, ids[i] as string);
          if (ref !== null && ref !== undefined) refs.push(ref);
        }
      }
      var parts: string[] = [];
      for (var j = 0; j < refs.length; j += 1) {
        var slotRef = resolveReferenceTargetElement(refs[j]);
        if (slotRef === null || slotRef === undefined) continue;
        if (ctx.visited.indexOf(slotRef) !== -1) continue;
        ctx.visited.push(slotRef);
        var part = textAlt(slotRef, {
          referenced: true,
          visited: ctx.visited,
          chain: chain,
          content: false,
          skip: ctx.skip,
          includeHidden: false,
          excludeActions: ctx.excludeActions,
          relocations: ctx.relocations,
          relocated: ctx.relocated,
        });
        if (asciiTrimText(part) !== '') parts.push(part);
      }
      chain.pop();
      var joined = parts.join(' ');
      if (asciiTrimText(joined) !== '') return joined;
    }
  }
  if (!skipText) {
    var label = element.getAttribute && element.getAttribute('aria-label');
    if (label !== null && label !== undefined && asciiTrimText(label) !== '') {
      return label;
    }
  }
  if (!skipText) {
    var host = hostLanguageLabel(element, ctx);
    if (host !== null) return host;
  }
  if (!skipText) {
    var targetName = targetNamedBy(element, ctx);
    if (targetName !== null) return targetName;
  }
  var role = computedRole(element);
  var tag = htmlTagOf(element);
  var allows =
    NAME_FROM_CONTENT_ROLES[role] === true ||
    ctx.referenced ||
    ctx.content === true ||
    tag === 'label' ||
    tag === 'legend' ||
    tag === 'figcaption';
  if (NO_CONTENT_TAGS[tag] === true && !ctx.referenced && ctx.content !== true) {
    allows = false;
  }
  if (allows) {
    var content = contentParts(element, {
      referenced: ctx.referenced,
      visited: ctx.visited,
      chain: ctx.chain,
      content: ctx.content,
      skip: ctx.skip,
      includeHidden: includeHidden,
      excludeActions: ctx.excludeActions,
      relocations: ctx.relocations,
      relocated: ctx.relocated,
    });
    if (content !== '') return content;
  }
  if (!skipText && NAME_FROM_HEADING_ROLES[role] === true) {
    var headingText = headingTextOf(element, ctx);
    if (asciiTrimText(headingText) !== '') return headingText;
  }
  if (!skipText) {
    var title = element.getAttribute && element.getAttribute('title');
    if (title !== null && title !== undefined && asciiTrimText(title) !== '') {
      return title;
    }
  }
  if (!skipText && tag === 'img') {
    var captionText = figureCaptionText(element, ctx);
    if (asciiTrimText(captionText) !== '') return captionText;
  }
  if (!skipText && (tag === 'input' || tag === 'textarea')) {
    var typeName = String(element.type || '').toLowerCase();
    var placeholder = element.getAttribute && element.getAttribute('placeholder');
    if (
      typeName !== 'button' &&
      typeName !== 'submit' &&
      typeName !== 'reset' &&
      typeName !== 'checkbox' &&
      typeName !== 'radio' &&
      typeName !== 'range' &&
      typeName !== 'image' &&
      typeName !== 'color' &&
      typeName !== 'date' &&
      typeName !== 'time' &&
      typeName !== 'month' &&
      typeName !== 'week' &&
      typeName !== 'datetime-local' &&
      typeName !== 'file' &&
      placeholder !== null &&
      placeholder !== undefined &&
      asciiTrimText(placeholder) !== ''
    ) {
      return placeholder;
    }
    var ariaPlaceholder = element.getAttribute && element.getAttribute('aria-placeholder');
    if (
      typeName !== 'button' &&
      typeName !== 'submit' &&
      typeName !== 'reset' &&
      typeName !== 'checkbox' &&
      typeName !== 'radio' &&
      typeName !== 'range' &&
      typeName !== 'image' &&
      typeName !== 'color' &&
      typeName !== 'date' &&
      typeName !== 'time' &&
      typeName !== 'month' &&
      typeName !== 'week' &&
      typeName !== 'datetime-local' &&
      typeName !== 'file' &&
      typeName !== 'hidden' &&
      ariaPlaceholder !== null &&
      ariaPlaceholder !== undefined &&
      asciiTrimText(ariaPlaceholder) !== ''
    ) {
      return ariaPlaceholder;
    }
  }
  return '';
}

// The accessible name a control takes from its hint or interest target: an
// `interestfor` IDREF list, or the `popovertarget` of an image input. The
// host's `aria-actions` IDREFs are excluded from that target's content.
function targetNamedBy(element: El, ctx: NameCtx): string | null {
  if (!element || !element.getAttribute) return null;
  var refs: El[] = [];
  var interest = element.getAttribute('interestfor');
  if (interest !== null && interest !== undefined && asciiTrimText(interest) !== '') {
    refs = referencedTargetsFor(element, 'interestfor');
  }
  if (refs.length === 0) {
    var popover = element.getAttribute('popovertarget');
    if (popover !== null && popover !== undefined && asciiTrimText(popover) !== '') {
      refs = referencedTargetsFor(element, 'popovertarget');
    }
  }
  if (refs.length === 0) return null;
  var parts: string[] = [];
  for (var i = 0; i < refs.length; i += 1) {
    var part = textAlt(refs[i] as El, {
      referenced: true,
      visited: ctx.visited,
      chain: ctx.chain,
      content: false,
      skip: ctx.skip,
      includeHidden: false,
      excludeActions: ctx.excludeActions,
      relocations: ctx.relocations,
      relocated: ctx.relocated,
    });
    if (asciiTrimText(part) !== '') parts.push(part);
  }
  if (parts.length === 0) return null;
  return parts.join(' ');
}

export function computedLabel(element: unknown): string {
  pseudoCallId += 1;
  beginStyleScope();
  try {
    return computedLabelInScope(element);
  } finally {
    endStyleScope();
  }
}

function computedLabelInScope(element: unknown): string {
  var target = element as El | null | undefined;
  if (target === null || target === undefined || target.nodeType !== 1) return '';
  var relocations = ariaRelocationsFor(target);
  var excludeActions = referencedTargetsFor(target, 'aria-actions');
  var result = textAlt(target, {
    referenced: false,
    visited: [],
    chain: [],
    content: false,
    skip: target,
    excludeActions: excludeActions,
    relocations: relocations,
    relocated: relocations.relocated,
  });
  return normalizeLabel(result);
}

// The accessible description: aria-describedby, aria-description, or the
// content of the control's interest or popover hint target. Actions stay in
// the description even when the control's label excludes them.
export function computedDescription(element: unknown): string {
  pseudoCallId += 1;
  beginStyleScope();
  try {
    return computedDescriptionInScope(element);
  } finally {
    endStyleScope();
  }
}

function computedDescriptionInScope(element: unknown): string {
  var target = element as El | null | undefined;
  if (target === null || target === undefined || target.nodeType !== 1) return '';
  var ctx: NameCtx = {
    referenced: false,
    visited: [],
    chain: [],
    content: false,
    skip: target,
  };
  var described = target.getAttribute && target.getAttribute('aria-describedby');
  if (described !== null && described !== undefined && asciiTrimText(described) !== '') {
    var refs = referencedTargetsFor(target, 'aria-describedby');
    var parts: string[] = [];
    for (var i = 0; i < refs.length; i += 1) {
      var part = textAlt(refs[i] as El, {
        referenced: true,
        visited: ctx.visited,
        chain: ctx.chain,
        content: false,
        skip: target,
        includeHidden: false,
      });
      if (asciiTrimText(part) !== '') parts.push(part);
    }
    if (parts.length > 0) return normalizeLabel(parts.join(' '));
  }
  var description = target.getAttribute && target.getAttribute('aria-description');
  if (description !== null && description !== undefined && asciiTrimText(description) !== '') {
    return normalizeLabel(description);
  }
  var hintRefs: El[] = [];
  var interest = target.getAttribute && target.getAttribute('interestfor');
  if (interest !== null && interest !== undefined && asciiTrimText(interest) !== '') {
    hintRefs = referencedTargetsFor(target, 'interestfor');
  }
  if (hintRefs.length === 0) {
    var popover = target.getAttribute && target.getAttribute('popovertarget');
    if (popover !== null && popover !== undefined && asciiTrimText(popover) !== '') {
      hintRefs = referencedTargetsFor(target, 'popovertarget');
    }
  }
  var hintParts: string[] = [];
  for (var h = 0; h < hintRefs.length; h += 1) {
    var hintText = textAlt(hintRefs[h] as El, {
      referenced: true,
      visited: [],
      chain: [],
      content: false,
      skip: target,
      includeHidden: false,
    });
    if (asciiTrimText(hintText) !== '') hintParts.push(hintText);
  }
  return normalizeLabel(hintParts.join(' '));
}
