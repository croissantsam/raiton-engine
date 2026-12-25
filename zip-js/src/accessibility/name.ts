// The accessible name (AccName 2.1) over the DOM, computed styles and shadow
// trees. `index.ts` publishes the hook that the WPT test_driver bridge calls.

import { computedRole, computedStyleValue, htmlTagOf } from './role';
import type { El, ElList, NameCtx, Relocations } from './types';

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
  term: true,
  tooltip: true,
  treeitem: true,
  comment: true,
  suggestion: true,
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
  if (computedStyleValue(element, 'display') === 'none') return true;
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

function findById(element: El, id: string): El | null {
  var root = element.getRootNode ? element.getRootNode() : element.ownerDocument;
  if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
    var found = root.getElementById(id);
    if (found !== null && found !== undefined) return found;
  }
  var doc = element.ownerDocument;
  if (doc !== null && doc !== undefined && typeof doc.getElementById === 'function') {
    return doc.getElementById(id) || null;
  }
  return null;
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
  var owners: ElList;
  try {
    owners = doc.querySelectorAll('[aria-owns]');
  } catch (error) {
    owners = [] as unknown as ElList;
  }
  for (var i = 0; i < owners.length; i += 1) {
    var owner = owners[i] as El;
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

function pseudoContentText(element: El, pseudo: string): string {
  var content = computedStyleValue(element, 'content', pseudo);
  if (!content || content === 'none' || content === 'normal') return '';
  var match = /^(["'])([\s\S]*)\1$/.exec(content);
  if (match !== null) return String(match[2]).replace(/\\(["'\\])/g, '$1');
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
  if (tag === 'input') {
    var type = String(element.type || element.getAttribute('type') || 'text').toLowerCase();
    if (type === 'image' && element.hasAttribute && element.hasAttribute('alt')) {
      return element.getAttribute('alt') || '';
    }
    if (type === 'button' || type === 'submit' || type === 'reset') {
      var value = element.getAttribute && element.getAttribute('value');
      if (value !== null && value !== undefined) return value;
    }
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
  var ancestor = element.parentElement;
  while (ancestor !== null && ancestor !== undefined) {
    if (ancestor.nodeType === 1 && htmlTagOf(ancestor) === 'label') {
      labels.push(ancestor);
    }
    ancestor = ancestor.parentElement;
  }
  var id = element.getAttribute && element.getAttribute('id');
  if (id !== null && id !== undefined && id !== '') {
    var all = doc.querySelectorAll ? doc.querySelectorAll('label[for]') : ([] as unknown as ElList);
    for (var i = 0; i < all.length; i += 1) {
      var candidate = all[i] as El;
      if (candidate.getAttribute('for') === id && labels.indexOf(candidate) === -1) {
        labels.push(candidate);
      }
    }
  }
  var parts: string[] = [];
  for (var k = 0; k < labels.length; k += 1) {
    var label = labels[k] as El;
    if (hiddenElementForName(label)) continue;
    var text = labelContentText(label, ctx, element);
    if (asciiTrimText(text) !== '') parts.push(text);
  }
  if (parts.length > 0) return parts.join(' ');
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
    if (labelledby !== null && labelledby !== undefined && asciiTrimText(labelledby) !== '') {
      chain.push(element);
      var ids = String(labelledby).split(/[\t\n\f\r ]+/);
      var parts: string[] = [];
      for (var i = 0; i < ids.length; i += 1) {
        if (!ids[i]) continue;
        var ref = findById(element, ids[i] as string);
        if (ref === null || ref === undefined) continue;
        if (ctx.visited.indexOf(ref) !== -1) continue;
        ctx.visited.push(ref);
        var part = textAlt(ref, {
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
  var role = computedRole(element);
  var tag = htmlTagOf(element);
  var allows =
    NAME_FROM_CONTENT_ROLES[role] === true ||
    ctx.referenced ||
    ctx.content === true ||
    tag === 'label' ||
    tag === 'legend' ||
    tag === 'figcaption';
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
      typeName !== 'number' &&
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
  }
  return '';
}

export function computedLabel(element: unknown): string {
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
