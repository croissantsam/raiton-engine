// focus-inert module of the DOM interface helpers.
import { host as zipHost } from 'zip:host';
import { ACTIVE_KEY, FOCUS_SCROLL_SUPPRESS, plainGet, plainHas } from './core-types';
import { DISABLEABLE, INPUT_TYPES, asciiLower } from './tables-data';
import { trustedEvent } from './form-state';
import { CLICKING, DIALOG_MODAL } from './validity-state';
import { windowState } from '../../../shared/window-state';

export interface El extends Element {
  [key: string]: unknown;
  parentNode: El | null;
  host?: El | null;
  assignedNodes?: (options?: { flatten?: boolean }) => El[];
  disabled?: boolean;
  willValidate?: boolean;
  validity?: { valid: boolean };
  contentDocument?: Document | null;
  __zipContentLanguage?: string;
  focus?: () => void;
  multiple?: boolean;
  getElementById?: (id: string) => El | null;
  data?: string;
  form?: El | null;
  click?: () => void;
}

export function isInertNode(node: Element) {
  var current: El | null = node as El;
  while (current !== null && current !== undefined && current.nodeType === 1) {
    if (plainHas(current, 'inert')) return true;
    current = current.parentNode;
  }
  return false;
}

export function modalTopDialog(document_: Document) {
  var list = zipHost.__zipDialogTopLayer;
  if (!Array.isArray(list)) return null;
  for (var index = list.length - 1; index >= 0; index--) {
    var dialog = list[index];
    if (
      dialog !== null &&
      dialog !== undefined &&
      dialog.isConnected === true &&
      dialog.ownerDocument === document_ &&
      dialogOpen(dialog) &&
      DIALOG_MODAL.has(dialog)
    ) {
      return dialog;
    }
  }
  return null;
}

export function isInertForFocus(element: Element) {
  if (isInertNode(element)) return true;
  var document_ = element.ownerDocument;
  if (document_ === null || document_ === undefined) return false;
  var top = modalTopDialog(document_);
  if (top === null) return false;
  if (element === top) return false;
  if (typeof top.contains === 'function' && top.contains(element)) return false;
  return true;
}

export var SELECTION_DRAG: { node: El; anchor: number } | null = null;

// Updates the pointer drag state, which the pointer handlers of the install
// modules change.
export function updateSelectionDrag(value: typeof SELECTION_DRAG): void {
  SELECTION_DRAG = value;
}

export function selectionUserSelectNone(element: El) {
  var current: El | null = element;
  while (current !== null && current !== undefined && current.nodeType === 1) {
    var value = null;
    try {
      if (typeof globalThis.getComputedStyle === 'function') {
        var style = globalThis.getComputedStyle(current);
        if (style !== null && style !== undefined) {
          if (style.userSelect !== undefined && style.userSelect !== null) value = style.userSelect;
          else if (typeof style.getPropertyValue === 'function') {
            value = style.getPropertyValue('user-select');
          }
        }
      }
    } catch (error) {}
    if (value === 'none') return true;
    current = current.parentElement as unknown as El | null;
  }
  return false;
}

export function flatTreeChildren(element: El) {
  if (element === null || element === undefined) return [];
  var source =
    element.nodeType === 1 &&
    element.shadowRoot !== null &&
    element.shadowRoot !== undefined &&
    element.shadowRoot.childNodes
      ? element.shadowRoot
      : element;
  var nodes = source.childNodes;
  var out: El[] = [];
  if (nodes === null || nodes === undefined) return out;
  for (var index = 0; index < nodes.length; index++) {
    var child = nodes[index];
    if (child!.nodeType !== 1) continue;
    if (
      (child as unknown as El)!.localName === 'slot' &&
      typeof (child as unknown as El)!['assignedNodes'] === 'function'
    ) {
      var assigned: El[] = [];
      try {
        assigned = (child as unknown as El)!['assignedNodes']!({ flatten: true }) as El[];
      } catch (error) {
        assigned = [];
      }
      for (var ai = 0; ai < assigned.length; ai++) {
        if (assigned[ai]!.nodeType === 1) out.push(assigned[ai] as unknown as El);
      }
    } else {
      out.push(child as unknown as El);
    }
  }
  return out;
}

// The elements of a shadow tree in tree order. Slots are visited, but their
// assigned light children and the shadow trees of nested hosts are not: the
// focus delegate of a shadow root walks only its own tree.
export function shadowTreeDescendants(root: El) {
  var out: El[] = [];
  var nodes = root.childNodes;
  if (nodes === null || nodes === undefined) return out;
  var stack: El[] = [];
  for (var index = nodes.length - 1; index >= 0; index--) {
    var child = nodes[index];
    if (child !== null && child !== undefined && child.nodeType === 1) {
      stack.push(child as unknown as El);
    }
  }
  var guard = 0;
  while (stack.length > 0 && guard < 10000) {
    guard++;
    var element = stack.pop() as El;
    out.push(element);
    var children = element.childNodes;
    if (children === null || children === undefined) continue;
    for (var ci = children.length - 1; ci >= 0; ci--) {
      var next = children[ci];
      if (next !== null && next !== undefined && next.nodeType === 1) {
        stack.push(next as unknown as El);
      }
    }
  }
  return out;
}

// The shadow root of `host`, open or closed. The record the shadow classes
// keep on the host has the root and the delegatesFocus flag.
export function shadowRootOf(host: El): El | null {
  var record = (host as unknown as { __zipHostShadowRecord?: { root?: El } }).__zipHostShadowRecord;
  if (record === null || record === undefined) return null;
  var root = record.root;
  return root === null || root === undefined ? null : root;
}

export function delegatesFocusOf(host: El): boolean {
  var record = (host as unknown as { __zipHostShadowRecord?: { delegatesFocus?: boolean } })
    .__zipHostShadowRecord;
  return record !== null && record !== undefined && record.delegatesFocus === true;
}

// The shadow hosts whose shadow trees contain `node`, from the nearest host
// outward. A slotted light child of a host is not in its shadow tree, so the
// walk does not name that host.
export function shadowHostsOf(node: El | null | undefined) {
  var hosts: El[] = [];
  var current = node;
  var guard = 0;
  while (current !== null && current !== undefined && guard < 256) {
    guard++;
    var parent = current.parentNode as unknown as El | null | undefined;
    if (parent === null || parent === undefined) break;
    if (parent.nodeType === 11) {
      var host = parent['host'] as unknown as El | null | undefined;
      if (host === null || host === undefined) break;
      hosts.push(host);
      current = host;
      continue;
    }
    current = parent;
  }
  return hosts;
}

// Whether `element` matches `:focus` while `active` is the focused element:
// the active element itself, and every shadow host whose shadow tree holds it.
export function matchesFocus(element: El, active: El | null | undefined) {
  if (active === null || active === undefined) return false;
  if (active === element) return true;
  var hosts = shadowHostsOf(active);
  for (var index = 0; index < hosts.length; index++) {
    if (hosts[index] === element) return true;
  }
  return false;
}

function parseTabIndex(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  var text = String(raw).trim();
  if (!/^[+-]?\d+$/.test(text)) return null;
  var value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function isContentEditable(element: El) {
  if (typeof element.hasAttribute !== 'function' || !element.hasAttribute('contenteditable')) {
    return false;
  }
  var value = String(plainGet(element, 'contenteditable') || '')
    .trim()
    .toLowerCase();
  return value === '' || value === 'true' || value === 'plaintext-only';
}

export function focusableInShadow(element: El, allowNegativeTabindex: boolean) {
  if (element === null || element === undefined || element.nodeType !== 1) return false;
  if (element['disabled'] === true) return false;
  if (plainHas(element, 'hidden')) return false;
  if (plainHas(element, 'inert')) return false;
  var name = element.localName;
  if (name === 'input' && inputType(element) === 'hidden') return false;
  var order = parseTabIndex(plainGet(element, 'tabindex'));
  if (order !== null) return allowNegativeTabindex === true || order >= 0;
  if (
    name === 'button' ||
    name === 'input' ||
    name === 'select' ||
    name === 'textarea' ||
    name === 'iframe' ||
    name === 'summary'
  )
    return true;
  if (
    (name === 'a' || name === 'area') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('href')
  )
    return true;
  if (isContentEditable(element)) return true;
  if (delegatesFocusOf(element)) return true;
  return false;
}

// Whether `element.focus()` can give the element the focus at all.
export function isProgrammaticallyFocusable(element: El) {
  if (element === null || element === undefined || element.nodeType !== 1) return false;
  if (element['disabled'] === true) return false;
  if (plainHas(element, 'hidden')) return false;
  if (isInertForFocus(element)) return false;
  var name = element.localName;
  if (name === 'input' && inputType(element) === 'hidden') return false;
  var order = parseTabIndex(plainGet(element, 'tabindex'));
  if (order !== null) return true;
  // An invalid tabindex attribute is ignored; the default focusability applies.
  // The root svg element of an SVG document is focusable without tabindex.
  if (name === 'svg' && element.namespaceURI === 'http://www.w3.org/2000/svg') {
    var view_ = element.ownerDocument;
    if (view_ !== null && view_ !== undefined && view_.documentElement === element) return true;
  }
  if (delegatesFocusOf(element)) return true;
  if (
    name === 'button' ||
    name === 'input' ||
    name === 'select' ||
    name === 'textarea' ||
    name === 'iframe' ||
    name === 'summary'
  )
    return true;
  if (
    (name === 'a' || name === 'area') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('href')
  )
    return true;
  if (
    (name === 'audio' || name === 'video') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('controls')
  )
    return true;
  return isContentEditable(element);
}

// Whether an autofocus candidate can take the focus: the programmatic focus
// rules, plus a host with delegatesFocus needs a focusable shadow delegate,
// because focus() on such a host does nothing when the shadow tree has none.
export function autofocusFocusable(element: El): boolean {
  if (!isProgrammaticallyFocusable(element)) return false;
  if (delegatesFocusOf(element)) {
    var root = shadowRootOf(element);
    if (root === null) return false;
    var delegate = shadowFocusDelegate(root, true);
    return delegate !== null && delegate !== element;
  }
  return true;
}

export function shadowFocusDelegate(root: El, allowNegativeTabindex: boolean) {
  var elements = shadowTreeDescendants(root);
  for (var index = 0; index < elements.length; index++) {
    var element = elements[index];
    if (
      typeof element!.hasAttribute === 'function' &&
      element!.hasAttribute('autofocus') &&
      focusableInShadow(element as unknown as El, true)
    )
      return element;
  }
  for (var second = 0; second < elements.length; second++) {
    if (focusableInShadow(elements[second] as unknown as El, allowNegativeTabindex === true)) {
      return elements[second];
    }
  }
  return null;
}

export function scrollFocusedIntoView(element: El) {
  if (FOCUS_SCROLL_SUPPRESS > 0) return;
  if (
    element === null ||
    element === undefined ||
    typeof element.getBoundingClientRect !== 'function'
  )
    return;
  var rect = element.getBoundingClientRect();
  if (rect === null || rect === undefined) return;
  var viewHeight = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
  var currentY = typeof globalThis.scrollY === 'number' ? globalThis.scrollY : 0;
  var delta = 0;
  if (rect.bottom > viewHeight) delta = rect.bottom - viewHeight;
  else if (rect.top < 0) delta = rect.top;
  if (delta === 0) return;
  var document_ = element.ownerDocument;
  var target = Math.max(0, currentY + delta);
  if (typeof globalThis.scrollTo === 'function') void globalThis.scrollTo(0, target);
  if (
    document_ !== null &&
    document_ !== undefined &&
    typeof document_.dispatchEvent === 'function'
  ) {
    try {
      document_.dispatchEvent(
        trustedEvent('scroll', { bubbles: false, cancelable: false }) as unknown as Event,
      );
    } catch (error) {}
  }
}

export function focusElementCore(element: El, backward?: boolean) {
  if (element === null || element === undefined || element.nodeType !== 1) return;
  if (delegatesFocusOf(element)) {
    // A host with delegatesFocus never takes the focus itself: the first
    // focusable element of its shadow tree takes it, and with none the call
    // does nothing.
    var root = shadowRootOf(element);
    if (root === null) return;
    var delegate = shadowFocusDelegate(root, true);
    if (delegate === null || delegate === element) return;
    focusElementCore(delegate as unknown as El);
    return;
  }
  var setFocus = windowState(globalThis)['setFocus'];
  if (typeof setFocus === 'function') {
    (setFocus as (...args: unknown[]) => unknown)(element, true);
  }
  scrollFocusedIntoView(element);
}

export function focus(this: El) {
  var document = this.ownerDocument;
  // An element outside the document cannot take the focus. A node in a
  // shadow tree of a connected host is connected even though the document
  // does not hold it in its own tree.
  if (!document || this.isConnected !== true) {
    return;
  }
  if (this.localName === 'label') {
    var control = null;
    var forId = plainGet(this, 'for');
    if (forId !== null && forId !== '') {
      control = elementById(document as unknown as El, forId as unknown as string);
    }
    if (control === null && typeof this.querySelector === 'function') {
      control = this.querySelector('button, input, select, textarea');
    }
    if (control !== null && control !== undefined && control !== this) {
      (control as unknown as El)['focus']!();
      return;
    }
  }
  if (isDisabledControl(this)) {
    return;
  }
  if (isInertForFocus(this)) {
    return;
  }
  if (delegatesFocusOf(this)) {
    // A focus already inside this shadow tree stays where it is.
    var current = (document as unknown as Record<symbol, El | undefined>)[ACTIVE_KEY];
    if (
      current !== undefined &&
      current !== null &&
      (current === this || matchesFocus(this, current))
    ) {
      return;
    }
  }
  if (!isProgrammaticallyFocusable(this)) {
    return;
  }
  // A script in a fenced frame cannot pull the focus across the fenced
  // boundary without user activation.
  var view_ = document.defaultView as Record<string, unknown> | null | undefined;
  if (view_ !== null && view_ !== undefined) {
    var fencedCheck = windowState(view_)['fencedFocusCheck'];
    if (typeof fencedCheck === 'function' && (fencedCheck as () => unknown)() === false) {
      return;
    }
  }
  focusElementCore(this);
}

export function inputType(element: El) {
  var value = plainGet(element, 'type');
  if (value === null) return 'text';
  var lowered = asciiLower(value! as unknown as string);
  return (INPUT_TYPES as Record<string, boolean>)[lowered] === true ? lowered : 'text';
}

// `getElementById` also matches a namespaced `id` attribute; the `form`
// attribute only names a form through a null-namespace id.
export function elementById(root: El, id: string) {
  if (root === null || root === undefined) return null;
  if (root.nodeType === 1 && plainGet(root, 'id') === id) return root;
  var owner = root as unknown as { getElementById?: (name: string) => El | null };
  if (typeof owner.getElementById === 'function') {
    var candidate = owner.getElementById(id);
    if (candidate !== null && candidate !== undefined) {
      var found =
        typeof candidate.getAttributeNS === 'function'
          ? candidate.getAttributeNS(null, 'id')
          : candidate.getAttribute('id');
      if (found === id) return candidate;
    }
  }
  if (typeof root.querySelectorAll !== 'function') return null;
  var all = root.querySelectorAll('*');
  for (var index = 0; index < all.length; index += 1) {
    if (plainGet(all[index]!, 'id') === id) return all[index];
  }
  return null;
}

export function isCustomFormAssociated(element: El) {
  return (
    typeof zipHost.__zipCustomElementFormAssociated === 'function' &&
    zipHost.__zipCustomElementFormAssociated(element) === true
  );
}

export function containsNode(ancestor: El, node: El) {
  while (node !== null && node !== undefined) {
    if (node === ancestor) return true;
    node = node.parentNode as unknown as El;
  }
  return false;
}

export function isDisabledControl(element: El) {
  if (
    (DISABLEABLE as Record<string, boolean>)[element.localName] !== true &&
    !isCustomFormAssociated(element)
  )
    return false;
  if (plainHas(element, 'disabled')) return true;
  var node = element.parentNode;
  while (node !== null && node !== undefined) {
    if (node.localName === 'fieldset' && plainHas(node, 'disabled')) {
      var legend = null;
      var children = node.childNodes;
      if (children !== undefined && children !== null) {
        for (var index = 0; index < children.length; index++) {
          if ((children[index] as unknown as El)!.localName === 'legend') {
            legend = children[index];
            break;
          }
        }
      }
      if (legend === null || !containsNode(legend! as unknown as El, element)) return true;
    }
    node = node.parentNode;
  }
  return false;
}

export function click(this: El) {
  if (this === null || typeof this !== 'object') return;
  // A disabled form control does not dispatch (HTML standard). A disabled
  // fieldset itself still dispatches click events.
  if (this['disabled'] === true && this.localName !== 'fieldset') return;
  // A click() call during the click event of this element is ignored.
  if (CLICKING.has(this)) return;
  var event = new globalThis.MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  CLICKING.add(this);
  (zipHost as unknown as { __zipClickInProgress: unknown }).__zipClickInProgress = this;
  try {
    this.dispatchEvent(event);
  } finally {
    zipHost.__zipClickInProgress = null as unknown as (...args: unknown[]) => unknown;
    CLICKING.delete(this);
  }
}

export function dialogOpen(dialog: El) {
  return plainHas(dialog, 'open');
}
