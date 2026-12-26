// links-activation module of the DOM interface helpers.
import { plainGet, plainHas } from './core-types';
import { INTERACTIVE, LABELABLE, SVG_HREF } from './tables-data';
import type { El } from './focus-inert';
import { elementById, inputType } from './focus-inert';
import { CHECKED, buttonTypeOf, radioGroup, resolvedReferenceTarget } from './focus-helpers';

// A radio clears the other members of its group. The pre-activation state of
// a click keeps the group, so a canceled click leaves the old radio checked.
export function setChecked(element: El, value: unknown, keepGroup?: boolean) {
  var on = Boolean(value);
  CHECKED.set(element, on);
  if (!on || keepGroup === true || inputType(element) !== 'radio') return;
  var group = radioGroup(element);
  for (var index = 0; index < group.length; index += 1) {
    CHECKED.set(group[index]!, false);
  }
}

export function checkable(element: El) {
  if (element.localName !== 'input') return false;
  var kind = inputType(element);
  return kind === 'checkbox' || kind === 'radio';
}

export function resetButton(element: El) {
  if (element.localName === 'button') {
    return buttonTypeOf(element) === 'reset';
  }
  return element.localName === 'input' && inputType(element) === 'reset';
}

// A labelable element: a form control a label can name. A hidden input is not.
function labelable(node: El | null | undefined): boolean {
  if (node === null || node === undefined) return false;
  if ((LABELABLE as Record<string, boolean>)[node.localName] !== true) return false;
  return !(node.localName === 'input' && inputType(node) === 'hidden');
}

export function labeledControl(label: El) {
  var id = plainGet(label, 'for');
  if (id !== null) {
    // An empty `for` names nothing: the label does not fall back to its
    // first labelable descendant.
    if (id === '') return null;
    var document = label.ownerDocument;
    var root = (label.getRootNode === undefined ? document : label.getRootNode()) as unknown as El;
    var named = elementById(root, String(id));
    var resolved = resolvedReferenceTarget(named as El | null);
    if (resolved !== null && resolved !== undefined && labelable(resolved as El)) {
      return resolved as El;
    }
    return null;
  }
  if (typeof label.querySelectorAll !== 'function') return null;
  var found = label.querySelectorAll('*');
  for (var index = 0; index < found.length; index += 1) {
    var node = found[index] as unknown as El;
    if (!labelable(node)) {
      var target = resolvedReferenceTarget(node);
      if (target !== null && target !== undefined && labelable(target as El)) return target as El;
      continue;
    }
    return node;
  }
  return null;
}

// Every label associated with a control, in shadow-including tree order. The
// walk enters the shadow root of a host before its light children.
function collectLabelsIn(node: El, control: El, found: El[]) {
  if (node === null || node === undefined) return;
  if (node.nodeType === 1 && node.localName === 'label' && labeledControl(node) === control) {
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
      collectLabelsIn(shadowChildren[s] as El, control, found);
    }
  }
  var children = node.childNodes;
  if (children !== undefined && children !== null) {
    for (var index = 0; index < children.length; index += 1) {
      collectLabelsIn(children[index] as El, control, found);
    }
  }
}

export function labelsFor(control: El) {
  var found: El[] = [];
  var doc = control.ownerDocument;
  var top = (control.getRootNode === undefined ? doc : control.getRootNode()) as El | null;
  for (var guard = 0; guard < 64 && top !== null && top !== undefined; guard += 1) {
    if (top.nodeType !== 11 || top.host === null || top.host === undefined) break;
    var host = top.host as El;
    var next = (host.getRootNode === undefined ? doc : host.getRootNode()) as El | null;
    if (next === null || next === undefined || next === top) {
      top = host;
      break;
    }
    top = next;
  }
  if (top === null || top === undefined) top = doc as unknown as El;
  if (top !== null && top !== undefined) collectLabelsIn(top, control, found);
  return found;
}

export function interactiveContent(node: El) {
  if (node === null || typeof node !== 'object' || typeof node.localName !== 'string') return false;
  if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false;
  var name = node.localName;
  if (name === 'a') return plainHas(node, 'href');
  if (name === 'audio' || name === 'video') return plainHas(node, 'controls');
  if (name === 'img') return plainHas(node, 'usemap');
  if (name === 'input') return inputType(node) !== 'hidden';
  return (INTERACTIVE as Record<string, boolean>)[name] === true;
}

// A click on the summary of a details, or on the details itself, opens or
// closes it, and the `toggle` event follows.
export function toggles(element: El) {
  return element.localName === 'details' && element.namespaceURI === 'http://www.w3.org/1999/xhtml';
}

export function toggleDetails(element: El) {
  if (plainHas(element, 'open')) element.removeAttribute('open');
  else element.setAttribute('open', '');
}

// The input types whose activation behavior opens a picker. A click on one
// consumes transient user activation, as `showPicker()` does.
export var PICKER_TYPES: Record<string, boolean> = {
  color: true,
  date: true,
  'datetime-local': true,
  file: true,
  month: true,
  time: true,
  week: true,
};

export function pickerInput(element: El) {
  return element.localName === 'input' && PICKER_TYPES[inputType(element)] === true;
}

export function submitButton(element: El) {
  if (element.localName === 'button') {
    return buttonTypeOf(element) === 'submit';
  }
  if (element.localName === 'input') {
    var kind = inputType(element);
    return kind === 'submit' || kind === 'image';
  }
  return false;
}

// A link follows its `href`. Only a `javascript:` URL has an effect here:
// the engine does not navigate, so another URL changes nothing.
// The SVG `<a>` an SVG `<use>` element instantiates, when its `href` is a
// local `#id` reference. A click on the `<use>` element follows that link.
export function useLinkAnchor(element: El) {
  if (element.namespaceURI !== 'http://www.w3.org/2000/svg') return null;
  if (element.localName !== 'a' && element.localName !== 'use') return null;
  if (element.localName !== 'use') return null;
  var href = svgLinkHref(element);
  if (href === null || href.charAt(0) !== '#') return null;
  var id = href.slice(1);
  if (id === '') return null;
  var target = null;
  var root = (typeof element.getRootNode === 'function'
    ? element.getRootNode()
    : null) as unknown as El;
  if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
    target = root.getElementById(id);
  }
  if (
    (target === null || target === undefined) &&
    element.ownerDocument &&
    typeof element.ownerDocument.getElementById === 'function'
  ) {
    target = element.ownerDocument.getElementById(id);
  }
  if (target === null || target === undefined) return null;
  if (target.namespaceURI !== 'http://www.w3.org/2000/svg' || target.localName !== 'a') {
    return null;
  }
  return target;
}

export function svgLinkHref(element: El) {
  if (element.namespaceURI !== 'http://www.w3.org/2000/svg') return null;
  var value = null;
  if (typeof element.getAttribute === 'function') {
    value = element.getAttribute('href');
    if (value === null || value === undefined) {
      value =
        typeof element.getAttributeNS === 'function'
          ? element.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
          : null;
      if (value === null || value === undefined) value = element.getAttribute('xlink:href');
    }
  }
  if (value === null || value === undefined) return null;
  value = String(value);
  return value === '' ? null : value;
}

export function followsLink(element: El) {
  if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
    if (element.localName === 'a') return svgLinkHref(element) !== null;
    if (element.localName === 'use') {
      var anchor = useLinkAnchor(element);
      return anchor !== null && svgLinkHref(anchor as unknown as El) !== null;
    }
    return false;
  }
  if (element.localName !== 'a' && element.localName !== 'area') return false;
  return linkHref(element) !== null;
}

// The `href` of a link. The attribute is the usual source. A script can leave
// an own `href` property on an element of another namespace, and that value
// counts too; an empty one names no link.
export function linkHref(element: El) {
  if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
    return svgLinkHref(element);
  }
  var value = plainGet(element, 'href');
  if (value !== null) return String(value);
  if (typeof element['href'] === 'string') {
    return element['href'] === '' ? null : element['href'];
  }
  return null;
}

export function svgHrefObject(element: El) {
  var existing = SVG_HREF.get(element);
  if (existing !== undefined) return existing;
  var object = {
    get baseVal() {
      var value = plainGet(element, 'href');
      return value === null ? '' : String(value);
    },
    set baseVal(value) {
      element.setAttribute('href', String(value));
    },
    get animVal() {
      var value = plainGet(element, 'href');
      return value === null ? '' : String(value);
    },
  };
  SVG_HREF.set(element, object);
  return object;
}
