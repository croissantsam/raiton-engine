import { windowState } from '../../shared/window-state';
import { host as zipHost } from 'zip:host';

var SVG_NEVER_RENDERED: Record<string, boolean> = {
  defs: true,
  desc: true,
  metadata: true,
  title: true,
  symbol: true,
  pattern: true,
  marker: true,
  mask: true,
  clipPath: true,
  filter: true,
  linearGradient: true,
  radialGradient: true,
  style: true,
  script: true,
  animate: true,
  animateMotion: true,
  animateTransform: true,
  set: true,
};

function isFocusable(element: Element | null | undefined): boolean {
  if (element === null || element === undefined || element.nodeType !== 1) {
    return false;
  }
  var ns = element.namespaceURI;
  var localName = element.localName;
  if (ns === 'http://www.w3.org/2000/svg' && SVG_NEVER_RENDERED[localName] === true) {
    return false;
  }
  if (
    typeof (element as Element & { hasAttribute?: (name: string) => boolean }).hasAttribute ===
      'function' &&
    (element as Element & { hasAttribute(name: string): boolean }).hasAttribute('tabindex')
  ) {
    return true;
  }
  var name = localName;
  if (name === 'a' || name === 'area') {
    return (
      typeof (element as Element & { hasAttribute?: (name: string) => boolean }).hasAttribute ===
        'function' &&
      (element as Element & { hasAttribute(name: string): boolean }).hasAttribute('href')
    );
  }
  if (ns === 'http://www.w3.org/2000/svg') return false;
  return (
    name === 'button' ||
    name === 'input' ||
    name === 'select' ||
    name === 'textarea' ||
    name === 'iframe' ||
    name === 'summary' ||
    name === 'area'
  );
}

// The autofocus candidate list of each document, in the order the
// elements became connected. A candidate stays listed until its document
// flushes the list before a frame or the element leaves the document.
var AUTOFOCUS_CANDIDATES = new WeakMap<Document, Element[]>();
var AUTOFOCUS_SEEN = new WeakSet<Element>();
var AUTOFOCUS_TARGET = new WeakMap<Document, Element>();

function autofocusList(document: Document): Element[] {
  var list = AUTOFOCUS_CANDIDATES.get(document);
  if (list === undefined) {
    list = [];
    AUTOFOCUS_CANDIDATES.set(document, list);
    var existing: ArrayLike<Element> = [];
    try {
      existing = document.querySelectorAll('[autofocus]');
    } catch (error) {}
    for (var index = 0; index < existing.length; index++) {
      var element = existing[index]!;
      if (AUTOFOCUS_SEEN.has(element)) continue;
      AUTOFOCUS_SEEN.add(element);
      if (element.isConnected === true) list.push(element);
    }
  }
  return list;
}

function documentOfNode(node: Element): Document | null {
  var owner = node.ownerDocument;
  return owner === null || owner === undefined ? null : owner;
}

function removeAutofocusCandidates(root: Element) {
  var document_ = documentOfNode(root);
  if (document_ === null) return;
  var list = AUTOFOCUS_CANDIDATES.get(document_);
  if (list === undefined) return;
  var removed: Element[] = [];
  if (root.hasAttribute !== undefined && root.hasAttribute('autofocus')) removed.push(root);
  if (typeof root.querySelectorAll === 'function') {
    var found = root.querySelectorAll('[autofocus]');
    for (var index = 0; index < found.length; index++) removed.push(found[index]!);
  }
  if (removed.length === 0) return;
  var kept: Element[] = [];
  for (var slot = 0; slot < list.length; slot++) {
    if (removed.indexOf(list[slot]!) === -1) kept.push(list[slot]!);
  }
  list.length = 0;
  for (var back = 0; back < kept.length; back++) list.push(kept[back]!);
}

function addAutofocusCandidates(root: Element) {
  if (root === null || root === undefined || root.nodeType !== 1) return;
  if (root.isConnected !== true) return;
  var document_ = documentOfNode(root);
  if (document_ === null) return;
  var found: Element[] = [];
  if (root.hasAttribute !== undefined && root.hasAttribute('autofocus')) found.push(root);
  if (typeof root.querySelectorAll === 'function' && root.firstElementChild !== null) {
    var nested = root.querySelectorAll('[autofocus]');
    for (var index = 0; index < nested.length; index++) found.push(nested[index]!);
  }
  if (found.length === 0) return;
  var list = autofocusList(document_);
  for (var at = 0; at < found.length; at++) {
    var candidate = found[at]!;
    var previous = list.indexOf(candidate);
    if (previous !== -1) list.splice(previous, 1);
    AUTOFOCUS_SEEN.add(candidate);
    list.push(candidate);
  }
}

function rememberRemovedTarget(node: Element) {
  var document_ = documentOfNode(node);
  if (document_ === null) return;
  if (AUTOFOCUS_TARGET.get(document_) !== undefined) return;
  var url = '';
  try {
    url = String(document_.URL || '');
  } catch (error) {}
  if (url.indexOf('#') < 0) {
    try {
      var view = document_.defaultView;
      var href = view !== null && view !== undefined ? String(view.location.href || '') : '';
      if (href.indexOf('#') >= 0) url = href;
    } catch (error) {}
  }
  var hashAt = url.indexOf('#');
  if (hashAt < 0) return;
  var fragment = url.slice(hashAt + 1);
  try {
    fragment = decodeURIComponent(fragment);
  } catch (error) {}
  if (fragment === '') return;
  var id = node.getAttribute !== undefined ? node.getAttribute('id') : null;
  if (id === fragment) {
    AUTOFOCUS_TARGET.set(document_, node);
    return;
  }
  if (
    node.localName === 'a' &&
    node.getAttribute !== undefined &&
    node.getAttribute('name') === fragment
  ) {
    AUTOFOCUS_TARGET.set(document_, node);
  }
}

function focusableAutofocusCandidate(element: Element): boolean {
  var hook = windowState(globalThis)['autofocusFocusable'];
  if (
    typeof hook === 'function'
      ? (hook as (value: Element) => boolean)(element) === false
      : !isFocusable(element)
  ) {
    return false;
  }
  if (element.isConnected !== true) return false;
  if (
    element.namespaceURI !== 'http://www.w3.org/1999/xhtml' &&
    element.namespaceURI !== 'http://www.w3.org/2000/svg' &&
    element.namespaceURI !== 'http://www.w3.org/1998/Math/MathML'
  ) {
    return false;
  }
  if (element.hasAttribute && element.hasAttribute('hidden')) return false;
  if ((element as Element & { disabled?: boolean }).disabled === true) return false;
  // A closed dialog is not rendered, so nothing inside it is focusable.
  var ancestor: Element | null = element.parentElement;
  while (ancestor !== null && ancestor !== undefined) {
    if (
      ancestor.localName === 'dialog' &&
      ancestor.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
      ancestor.hasAttribute !== undefined &&
      ancestor.hasAttribute('open') !== true
    ) {
      return false;
    }
    ancestor = ancestor.parentElement;
  }
  try {
    var computed =
      typeof globalThis.getComputedStyle === 'function'
        ? globalThis.getComputedStyle(element)
        : null;
    if (computed !== null && computed !== undefined && element.localName !== 'area') {
      if (String(computed.getPropertyValue('display')).trim() === 'none') return false;
      if (String(computed.getPropertyValue('visibility')).trim() === 'hidden') return false;
    }
  } catch (error) {}
  return true;
}

function recordAutofocusTarget(document: Document): Element | null | undefined {
  var target = AUTOFOCUS_TARGET.get(document);
  if (target !== undefined && target !== null) return target;
  try {
    var current = document.querySelector(':target');
    if (current !== null && current !== undefined) {
      AUTOFOCUS_TARGET.set(document, current);
      return current;
    }
  } catch (error) {}
  return target;
}

function flushAutofocus(document: Document) {
  var list = autofocusList(document);
  // A connected element with `autofocus` that the parser added since the
  // list was made joins it now, in document order.
  try {
    var all = document.querySelectorAll('[autofocus]');
    for (var index = 0; index < all.length; index++) {
      var element = all[index]!;
      if (AUTOFOCUS_SEEN.has(element) || element.isConnected !== true) continue;
      AUTOFOCUS_SEEN.add(element);
      list.push(element);
    }
  } catch (error) {}
  // A target element of the document URL keeps autofocus from taking
  // focus; the element stays the target after it leaves the document.
  var target = recordAutofocusTarget(document);
  if (list.length === 0) return;
  var active = document.activeElement;
  var body = document.body;
  var root = document.documentElement;
  var hasFocus = active !== null && active !== undefined && active !== body && active !== root;
  if (hasFocus || (target !== undefined && target !== null)) {
    list.length = 0;
    return;
  }
  var chosen: Element | null = null;
  for (var at = 0; at < list.length; at++) {
    if (focusableAutofocusCandidate(list[at]!)) {
      chosen = list[at]!;
      break;
    }
  }
  list.length = 0;
  if (chosen !== null && typeof (chosen as Element & { focus?: () => void }).focus === 'function') {
    (chosen as Element & { focus(): void }).focus();
  }
}

// Applies the autofocus candidates of a document and its rendered frames
// once the document has reached a stable state, as before a frame.
export function processAutofocus(document: Document | null | undefined) {
  if (
    document === null ||
    document === undefined ||
    typeof document.querySelectorAll !== 'function'
  ) {
    return;
  }
  try {
    flushAutofocus(document);
  } catch (error) {}
  var frames: ArrayLike<Element> = [];
  try {
    frames = document.querySelectorAll('iframe, frame');
  } catch (error) {
    return;
  }
  for (var index = 0; index < frames.length; index++) {
    var frame = frames[index]!;
    try {
      var computed =
        typeof globalThis.getComputedStyle === 'function'
          ? globalThis.getComputedStyle(frame)
          : null;
      if (
        computed !== null &&
        computed !== undefined &&
        String(computed.getPropertyValue('display')).trim() === 'none'
      ) {
        continue;
      }
      var child = (frame as HTMLIFrameElement).contentDocument;
      if (child !== null && child !== undefined && child !== document) {
        processAutofocus(child);
      }
    } catch (error) {}
  }
}

export function installAutofocusHooks(): void {
  // A connected element with `autofocus` joins the candidate list at the end,
  // and an element that leaves the document leaves the list. These are the
  // only paths that change the temporal order of the candidates.
  (zipHost as unknown as { __zipAutofocusConnected: unknown }).__zipAutofocusConnected = function (
    node: Element | null | undefined,
  ) {
    if (node === null || node === undefined || node.nodeType !== 1) return;
    addAutofocusCandidates(node);
  };
  (zipHost as unknown as { __zipAutofocusDisconnected: unknown }).__zipAutofocusDisconnected =
    function (node: Element | null | undefined) {
      if (node === null || node === undefined || node.nodeType !== 1) return;
      rememberRemovedTarget(node);
      removeAutofocusCandidates(node);
    };
  (
    zipHost as unknown as { __zipAutofocusAttributeChanged: unknown }
  ).__zipAutofocusAttributeChanged = function (node: Element | null | undefined, present: boolean) {
    if (node === null || node === undefined || node.nodeType !== 1) return;
    if (present === true) addAutofocusCandidates(node);
    else removeAutofocusCandidates(node);
  };
  (zipHost as unknown as { __zipAutofocusRecordTarget: unknown }).__zipAutofocusRecordTarget =
    function (document: Document | null | undefined) {
      if (document === null || document === undefined) return;
      recordAutofocusTarget(document);
    };
  windowState(globalThis)['processAutofocus'] = processAutofocus;
  (zipHost as unknown as { __zipProcessAutofocus: unknown }).__zipProcessAutofocus =
    processAutofocus;
}
