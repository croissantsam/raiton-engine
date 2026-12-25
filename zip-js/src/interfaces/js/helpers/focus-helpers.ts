// focus-helpers module of the DOM interface helpers.
import { host as zipHost } from 'zip:host';
import type { Doc } from './core-types';
import {
  ACTIVE_KEY,
  PARSER_FORMS,
  defaultActive,
  languageMatches,
  plainGet,
  plainHas,
  rawProperty,
} from './core-types';
import { asciiLower } from './tables-data';
import type { El } from './focus-inert';
import { elementById, inputType, isDisabledControl, matchesFocus } from './focus-inert';
import { ACTIVE } from './interfaces-core';
import { windowState } from '../../../shared/window-state';

export var focusGeneration = 0;

// Updates the focus generation counter, which the focus bridges of the
// install modules raise.
export function updateFocusGeneration(value: number): void {
  focusGeneration = value;
}

export function activeOf(document: Doc) {
  var element = ACTIVE.get(document);
  if (
    element === undefined &&
    document !== null &&
    (typeof document === 'object' || typeof document === 'function')
  ) {
    element = (document as unknown as { [key: symbol]: El | undefined })[ACTIVE_KEY];
  }
  if (element !== undefined && element.isConnected === false) {
    ACTIVE.delete(document);
    try {
      (document as unknown as { [key: symbol]: El | undefined })[ACTIVE_KEY] = undefined;
    } catch (error) {}
    focusGeneration += 1;
    return defaultActive(document);
  }
  return element === undefined ? defaultActive(document) : element;
}

export function fireFocusEvent(node: El, type: string, bubbles: boolean, related: El | null) {
  var event;
  if (typeof FocusEvent === 'function') {
    event = new FocusEvent(type, {
      bubbles: bubbles,
      composed: true,
      relatedTarget: related === undefined ? null : related,
    });
  } else {
    event = new Event(type, { bubbles: bubbles, composed: true });
  }
  var trustEvent = windowState(globalThis)['trustEvent'];
  if (typeof trustEvent === 'function') {
    var root: object = globalThis;
    try {
      var top = (globalThis as unknown as { top?: unknown }).top;
      if (top !== null && top !== undefined && typeof top === 'object') root = top as object;
    } catch (error) {}
    var record = windowState(root)['currentInputCapabilities'];
    (trustEvent as (...args: unknown[]) => unknown)(event, record);
  }
  node.dispatchEvent(event);
}

// The focus-visible state of the focused element. A pointer press that moves
// the focus hides the focus ring; a keyboard or script focus keeps it. The key
// is removed when the element loses the focus.
export var FOCUS_VISIBLE = new WeakMap();

export function focusVisibleOf(element: El) {
  var document_ = element.ownerDocument as unknown as Doc | null | undefined;
  if (document_ === null || document_ === undefined) return false;
  var active = activeOf(document_);
  if (!matchesFocus(element, active as unknown as El)) return false;
  return FOCUS_VISIBLE.get(element) !== false;
}

export function retargetToDocument(element: El) {
  var current: El | null = element;
  var guard = 0;
  while (current !== null && current !== undefined && guard < 256) {
    var host: El | null = null;
    var node: El | null = current.parentNode;
    while (node !== null && node !== undefined) {
      if (node.nodeType === 11 && node['host'] !== null && node['host'] !== undefined) {
        host = node['host'];
        break;
      }
      if (node.nodeType === 11) break;
      node = node.parentNode;
    }
    if (host === null) return current;
    current = host;
    guard++;
  }
  return current;
}

// The active element retargeted against `root`: the active element itself when
// it is in the root's tree, or the nearest shadow host inside the root when it
// is in a nested shadow tree.
export function shadowRootActive(root: El) {
  if (root === null || root === undefined || root.nodeType !== 11) return null;
  var document_ = root.ownerDocument || (root['host'] && root['host'].ownerDocument);
  if (document_ === null || document_ === undefined) return null;
  var active = activeOf(document_);
  if (active === null || active === undefined) return null;
  var current: El | null = active as El;
  var guard = 0;
  while (current !== null && current !== undefined && guard < 256) {
    guard++;
    var treeRoot: El = current;
    var steps = 0;
    while (
      treeRoot.parentNode !== null &&
      treeRoot.parentNode !== undefined &&
      steps < 512 &&
      treeRoot !== root
    ) {
      treeRoot = treeRoot.parentNode as El;
      steps++;
    }
    if (treeRoot === root) return current;
    if (treeRoot.nodeType !== 11) return null;
    var host = treeRoot['host'] as El | null | undefined;
    if (host === null || host === undefined) return null;
    current = host;
  }
  return null;
}

export function blur(this: El) {
  var setFocus = windowState(globalThis)['setFocus'];
  if (typeof setFocus !== 'function') return;
  var document_ = this.ownerDocument as unknown as Doc | null | undefined;
  if (document_ !== null && document_ !== undefined) {
    var active = activeOf(document_) as unknown as El | null | undefined;
    // A host with delegatesFocus holds the focus of its shadow tree: blur()
    // removes the focus from the active element inside it. A slotted light
    // element is not in the shadow tree, so blur() leaves it focused.
    if (active !== null && active !== undefined && active !== this && matchesFocus(this, active)) {
      (setFocus as (this: unknown, ...args: unknown[]) => unknown).call(this, active, false);
      return;
    }
  }
  (setFocus as (this: unknown, ...args: unknown[]) => unknown).call(this, this, false);
}

var READONLY_INPUT_TYPES: Record<string, boolean> = {
  text: true,
  search: true,
  url: true,
  tel: true,
  email: true,
  password: true,
  date: true,
  month: true,
  week: true,
  time: true,
  'datetime-local': true,
  number: true,
};

// Returns true when the element sits inside an editing host: a
// `contenteditable` ancestor that is not `false`, or a document whose
// design mode is on.
function insideEditingHost(element: El) {
  var current: El | null = element;
  while (current !== null && current !== undefined && current.nodeType === 1) {
    var raw = plainGet(current, 'contenteditable');
    if (raw !== null) {
      var value = asciiLower(String(raw));
      if (value === 'false') return false;
      return true;
    }
    current = current.parentNode;
  }
  var document_ = element.ownerDocument as unknown as { designMode?: string } | null | undefined;
  if (document_ !== null && document_ !== undefined) {
    var host = (zipHost as unknown as { __zipDesignMode?: (doc: unknown) => boolean })
      .__zipDesignMode;
    if (typeof host === 'function') {
      try {
        if (host(document_) === true) return true;
      } catch (error) {}
    }
    if (String(document_.designMode || '').toLowerCase() === 'on') return true;
  }
  return false;
}

export function selectorReadOnly(element: El) {
  var name = element.localName;
  if (name === 'input') {
    var kind = inputType(element);
    if (READONLY_INPUT_TYPES[kind] !== true) return true;
    return isDisabledControl(element) || plainHas(element, 'readonly');
  }
  if (name === 'textarea') {
    return isDisabledControl(element) || plainHas(element, 'readonly');
  }
  if (name === 'select' || name === 'button' || name === 'fieldset') {
    return isDisabledControl(element) || !insideEditingHost(element);
  }
  return !insideEditingHost(element);
}

export function elementLanguage(element: El) {
  var current = element;
  while (current !== null && current !== undefined && current.nodeType === 1) {
    var value = null;
    if (typeof current.getAttribute === 'function') {
      var isHtml = current.namespaceURI === 'http://www.w3.org/1999/xhtml';
      if (isHtml) {
        value = current.getAttribute('lang');
      }
      if (value === null || value === undefined) {
        value =
          current.getAttributeNS &&
          current.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang');
      }
    }
    if (value !== null && value !== undefined) {
      return String(value);
    }
    var parent: El | null = current.parentElement as unknown as El | null;
    if (parent === null || parent === undefined) {
      var parentNode = current.parentNode;
      if (
        parentNode !== null &&
        parentNode !== undefined &&
        parentNode.nodeType === 11 &&
        parentNode['host']
      ) {
        parent = parentNode['host'] as unknown as El;
      }
    }
    current = parent as unknown as El;
  }
  var document_ = (element.ownerDocument || globalThis.document) as unknown as Doc;
  if (
    document_ !== null &&
    document_ !== undefined &&
    typeof document_.__zipContentLanguage === 'string'
  ) {
    return document_.__zipContentLanguage;
  }
  return null;
}

export function languageCondition(element: El, argument: unknown) {
  var language = elementLanguage(element);
  if (language === null) return false;
  var parts = String(argument).split(',');
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!.trim();
    if (
      part.length >= 2 &&
      ((part.charAt(0) === '"' && part.charAt(part.length - 1) === '"') ||
        (part.charAt(0) === "'" && part.charAt(part.length - 1) === "'"))
    ) {
      part = part.slice(1, -1);
    } else {
      part = part.split(/\s+/)[0]!;
    }
    if (languageMatches(language, part)) return true;
  }
  return false;
}

export function slotHostOf(slot: El) {
  try {
    var root = (typeof slot.getRootNode === 'function'
      ? slot.getRootNode()
      : null) as unknown as El;
    if (root !== null && root !== undefined && root.host !== null && root.host !== undefined)
      return root.host;
  } catch (error) {}
  return null;
}

export function headingOffsetOf(element: El) {
  var raw = plainGet(element, 'headingoffset');
  if (raw === null || raw === undefined || String(raw).trim() === '') return 0;
  var number = parseInt(String(raw).trim(), 10);
  if (!isFinite(number) || number < 1) return 0;
  return number;
}

export function headingLevelOf(element: El) {
  if (element === null || element === undefined || element.nodeType !== 1) return null;
  if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return null;
  var name = element.localName;
  if (
    name !== 'h1' &&
    name !== 'h2' &&
    name !== 'h3' &&
    name !== 'h4' &&
    name !== 'h5' &&
    name !== 'h6'
  )
    return null;
  var base = Number(name.charAt(1));
  var chain = [];
  var node = element;
  var guard = 0;
  while (node !== null && node !== undefined && guard < 512) {
    guard++;
    chain.push(node);
    if (node.parentNode !== null && node.parentNode !== undefined) {
      node = node.parentNode;
    } else if (node.nodeType === 11 && node['host'] !== null && node['host'] !== undefined) {
      node = node['host'];
    } else {
      break;
    }
  }
  var offset = 0;
  for (var index = chain.length - 1; index >= 0; index--) {
    var current = chain[index];
    if (current === null || current === undefined || current.nodeType !== 1) continue;
    if (plainHas(current, 'headingreset')) offset = 0;
    offset += headingOffsetOf(current);
  }
  var level = base + offset;
  if (level > 9) level = 9;
  if (level < 1) level = 1;
  return level;
}

// Activation: `click()` and the behavior a click event runs on the nearest
// element that has one. The checkedness of a checkbox or radio lives here in
// a WeakMap, keyed by the wrapper, so no tree field carries it. The events
// module calls the two hooks from `dispatchEvent`.
export var CHECKED = new WeakMap<El, boolean>();

export var INDETERMINATE = new WeakMap<El, boolean>();

export var INDETERMINATE_DIRTY = new WeakSet<El>();

export var TABLE_COLLECTIONS = new WeakMap<El, Record<string, unknown>>();

export function getter(object: unknown, name: string, read: (this: El) => unknown): void {
  Object.defineProperty(object, name, { get: read, configurable: true });
}

export function setter(
  object: unknown,
  name: string,
  write: (this: El, value: unknown) => void,
): void {
  Object.defineProperty(object, name, { set: write, configurable: true });
}

export function reflect(prototype: object, name: string, fallback: unknown) {
  getter(prototype, name, function () {
    var value = this.getAttribute(name);
    return value === null ? fallback : String(value).toLowerCase();
  });
  setter(prototype, name, function (value) {
    this.setAttribute(name, String(value));
  });
}

export function buttonTypeOf(element: El) {
  var value = plainGet(element, 'type');
  if (value !== null) {
    var lowered = asciiLower(value as unknown as string);
    if (lowered === 'reset' || lowered === 'button' || lowered === 'submit') return lowered;
  }
  // A button in the auto state is a command button when it names a command,
  // and a button inside a select never submits its form.
  if (element.localName === 'button') {
    if (
      typeof element.hasAttribute === 'function' &&
      (element.hasAttribute('command') || element.hasAttribute('commandfor'))
    ) {
      return 'button';
    }
    var parent = element.parentNode;
    while (parent !== null && parent !== undefined) {
      if (parent.localName === 'select') return 'button';
      parent = parent.parentNode;
    }
  }
  return 'submit';
}

export function checkedOf(element: El) {
  var stored = CHECKED.get(element);
  if (stored !== undefined) return stored === true;
  return plainHas(element, 'checked');
}

// An element is rendered when it is in the document, also inside a shadow
// tree whose host is in the document.
export function rendered(element: El) {
  if (element.isConnected === true) return true;
  var node = element;
  while (node.parentNode !== null && node.parentNode !== undefined) {
    node = node.parentNode;
  }
  var host = node['host'];
  return host !== null && host !== undefined && host.isConnected === true;
}

export function treeRoot(node: El) {
  var current = node;
  while (true) {
    var parent = current.parentNode;
    if (parent === null || parent === undefined) return current;
    current = parent;
  }
}

// Follows the shadow root `referenceTarget` chain of an element. A host with a
// null reference target resolves to itself, an empty or missing target ID
// resolves to null, and a target element that is itself a host continues the
// chain. An element that is not a host resolves to itself.
export function resolvedReferenceTarget(element: El | null | undefined): El | null | undefined {
  var current = element;
  for (var depth = 0; depth < 64 && current !== null && current !== undefined; depth += 1) {
    var record = (
      current as unknown as {
        __zipHostShadowRecord?: { root?: El; referenceTarget?: string | null };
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
    var id = record.referenceTarget;
    if (id === '') return null;
    var target = elementById(record.root, id);
    if (target === null || target === undefined) return null;
    current = target as El;
  }
  return current;
}

export function nearestAncestorForm(element: El) {
  var node = element.parentNode;
  while (node !== null && node !== undefined) {
    if (rawProperty(node, 'localName') === 'form') return node;
    node = node.parentNode;
  }
  return null;
}

// The form a listed form element belongs to: the `form` attribute names a
// form by id in the root of the element, and an ancestor `form` is the
// default. A move changes the answer, so the getter reads the tree each time.
export function formOwner(element: El) {
  var id = plainGet(element, 'form');
  if (id === '') return null;
  if (id !== null) {
    if (element.isConnected === true) {
      var document = element.ownerDocument;
      var root = element.getRootNode === undefined ? document : element.getRootNode();
      if (root === null || root === undefined) return null;
      var named = elementById(root as unknown as El, id as unknown as string);
      var resolved = resolvedReferenceTarget(named as El | null);
      if (
        resolved !== null &&
        resolved !== undefined &&
        rawProperty(
          resolved as unknown as Record<string, unknown> | null | undefined,
          'localName',
        ) === 'form'
      )
        return resolved;
      return null;
    }
  } else {
    var parserForm = PARSER_FORMS.get(element);
    if (parserForm !== undefined && treeRoot(parserForm) === treeRoot(element)) {
      return parserForm;
    }
  }
  return nearestAncestorForm(element);
}

export function radioGroup(element: El) {
  var name = plainGet(element, 'name');
  var document = element.ownerDocument;
  var group: El[] = [];
  if (name === null || name === '' || document === null || document === undefined) {
    return group;
  }
  var root = (element.getRootNode === undefined
    ? document
    : element.getRootNode()) as unknown as El;
  if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
    root = document as unknown as El;
  }
  var all = typeof root.querySelectorAll === 'function' ? root.querySelectorAll('input') : [];
  var owner = formOwner(element);
  for (var index = 0; index < all.length; index += 1) {
    var other = all[index] as unknown as El;
    if (other === element) continue;
    if (inputType(other) !== 'radio') continue;
    if (plainGet(other, 'name') !== name) continue;
    if (formOwner(other) !== owner) continue;
    group.push(other);
  }
  return group;
}

export function uncheckRadioGroup(element: El) {
  if (inputType(element) !== 'radio') return;
  var group = radioGroup(element);
  for (var index = 0; index < group.length; index += 1) {
    CHECKED.set(group[index]!, false);
  }
}
