// Side-effect installation of the DOM interface helpers, part 1.
// index.ts imports the parts in order, so each patch runs in source order.
import { host as zipHost } from 'zip:host';
import type { Doc, TreeNodeLike, ViewLike } from './core-types';
import {
  ACTIVE_KEY,
  HTML_NAMESPACE,
  NAMES,
  POINTER_CAPTURE,
  defaultActive,
  isCustomElementName,
  namedAccessor,
  parsePseudoSelector,
  plainGet,
  plainHas,
  pointerCaptureKey,
  previousMatches,
} from './core-types';
import { DIALOG_MODAL } from './validity-state';
import type { El } from './focus-inert';
import {
  SELECTION_DRAG,
  autofocusFocusable,
  dialogOpen,
  focus,
  isInertForFocus,
  matchesFocus,
  updateSelectionDrag,
} from './focus-inert';
import {
  ACTIVE,
  FOCUS_VALUE,
  HTMLElement,
  HTMLMediaElement,
  HTMLUnknownElement,
  MathMLAnchorElement,
  MathMLElement,
  PROTOTYPES,
  USER_EDIT,
  define,
  getSVGDocument,
  htmlInterface,
  mathmlAnchorReceiver,
  mathmlAnchorUrl,
  networkStateGet,
  selectionPoint,
} from './interfaces-core';
import {
  FOCUS_VISIBLE,
  activeOf,
  blur,
  fireFocusEvent,
  focusGeneration,
  getter,
  headingOffsetOf,
  retargetToDocument,
  selectorReadOnly,
  setter,
  shadowRootActive,
  updateFocusGeneration,
} from './focus-helpers';
import { controlValue, finishValueChange, isTextControl } from './form-controls';
import {
  cancelFocusReset,
  fixupFocusForChange,
  focusTreeRemoved,
  runFocusFixups,
  trackActiveDocument,
} from './focusreset';
import { directionalityOf } from './select-tables';
import {
  matchesWithPseudo,
  pseudoCondition,
  valueMatchesInvalid,
  valueMatchesValid,
} from './validity-details';
import { moveSequentialFocus } from './focus-order';
import { POPOVER_OPEN, isDialog } from './popovers-dialog';
import { windowState } from '../../../shared/window-state';

zipHost.__zipIsNodeInert = function (node: TreeNodeLike) {
  var current: TreeNodeLike | null | undefined = node;
  while (current !== null && current !== undefined && current.nodeType !== 1) {
    current = current.parentNode;
  }
  if (current === null || current === undefined) return false;
  return isInertForFocus(current as unknown as Element);
} as unknown as (...args: unknown[]) => unknown;

windowState(globalThis)['selectionPointerDown'] = function (x: number, y: number, target: El) {
  updateSelectionDrag(null);
  var point = selectionPoint(target, x, y);
  if (point === null) return;
  updateSelectionDrag({ node: point.node, anchor: point.offset });
  var selection = typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null;
  if (selection !== null && selection !== undefined) {
    try {
      selection.removeAllRanges();
      var range = globalThis.document.createRange();
      range.setStart(point.node, point.offset);
      range.setEnd(point.node, point.offset);
      selection.addRange(range);
    } catch (error) {}
  }
} as unknown as (...args: unknown[]) => unknown;

windowState(globalThis)['selectionPointerMove'] = function (x: number, y: number, target: El) {
  if (SELECTION_DRAG === null) return;
  var point = selectionPoint(target, x, y);
  if (point === null) return;
  if (point.node !== SELECTION_DRAG.node) return;
  var start = Math.min(SELECTION_DRAG.anchor, point.offset);
  var end = Math.max(SELECTION_DRAG.anchor, point.offset);
  var selection = typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null;
  if (selection === null || selection === undefined) return;
  try {
    selection.removeAllRanges();
    var range = globalThis.document.createRange();
    range.setStart(point.node, start);
    range.setEnd(point.node, end);
    selection.addRange(range);
  } catch (error) {}
} as unknown as (...args: unknown[]) => unknown;

windowState(globalThis)['selectionPointerUp'] = function () {
  updateSelectionDrag(null);
};

[
  'protocol',
  'username',
  'password',
  'host',
  'hostname',
  'port',
  'pathname',
  'search',
  'hash',
].forEach(function (part) {
  Object.defineProperty(MathMLAnchorElement.prototype, part, {
    configurable: true,
    enumerable: true,
    get: namedAccessor(function (this: El) {
      var url = mathmlAnchorUrl(mathmlAnchorReceiver(this) as unknown as El);
      if (url === null) return part === 'protocol' ? ':' : '';
      return String((url as unknown as Record<string, unknown>)[part]);
    }, 'get ' + part),
    set: namedAccessor(function (this: El, value) {
      var element = mathmlAnchorReceiver(this);
      var url = mathmlAnchorUrl(element as unknown as El);
      if (url === null) return;
      try {
        (url as unknown as Record<string, unknown>)[part] = String(value);
        element.setAttribute('href', url.href);
      } catch (error) {}
    }, 'set ' + part),
  });
});

Object.defineProperty(MathMLAnchorElement.prototype, 'origin', {
  configurable: true,
  enumerable: true,
  get: namedAccessor(function (this: El) {
    var url = mathmlAnchorUrl(mathmlAnchorReceiver(this) as unknown as El);
    return url === null ? '' : String(url.origin);
  }, 'get origin'),
});

Object.defineProperty(MathMLAnchorElement.prototype, 'href', {
  configurable: true,
  enumerable: true,
  get: namedAccessor(function (this: El) {
    var element = mathmlAnchorReceiver(this);
    var raw = plainGet(element as unknown as Element, 'href');
    if (raw === null) return '';
    var url = mathmlAnchorUrl(element as unknown as El);
    return url === null ? String(raw) : url.href;
  }, 'get href'),
  set: namedAccessor(function (this: El, value) {
    mathmlAnchorReceiver(this).setAttribute('href', String(value));
  }, 'set href'),
});

Object.defineProperty(MathMLAnchorElement.prototype, 'target', {
  configurable: true,
  enumerable: true,
  get: namedAccessor(function (this: El) {
    var raw = plainGet(mathmlAnchorReceiver(this) as unknown as Element, 'target');
    return raw === null ? '' : String(raw);
  }, 'get target'),
  set: namedAccessor(function (this: El, value) {
    mathmlAnchorReceiver(this).setAttribute('target', String(value));
  }, 'set target'),
});

define(HTMLMediaElement, 'NETWORK_EMPTY', 0);

define(HTMLMediaElement, 'NETWORK_IDLE', 1);

define(HTMLMediaElement, 'NETWORK_LOADING', 2);

define(HTMLMediaElement, 'NETWORK_NO_SOURCE', 3);

// The constants sit on the interface prototype too, so an element reads
// `media.NETWORK_EMPTY`. A parsed media element keeps `Element.prototype`,
// so the four also go there, as the `networkState` accessor does.
['NETWORK_EMPTY', 'NETWORK_IDLE', 'NETWORK_LOADING', 'NETWORK_NO_SOURCE'].forEach(function (
  name: string,
  index: number,
) {
  define(HTMLMediaElement.prototype, name, index);
  define(Element.prototype, name, index);
});

Object.defineProperty(HTMLMediaElement.prototype, 'networkState', networkStateGet);

// A parsed media element keeps `Element.prototype`, so the accessor also
// sits there and checks the element kind itself.
Object.defineProperty(Element.prototype, 'networkState', networkStateGet);

['embed', 'object', 'iframe'].forEach(function (name: string) {
  Object.defineProperty(PROTOTYPES[name], 'getSVGDocument', {
    value: getSVGDocument,
    writable: true,
    configurable: true,
  });
});

// A parsed element keeps `Element.prototype`, so the method also sits there
// and checks the element kind itself.
Object.defineProperty(Element.prototype, 'getSVGDocument', {
  value: getSVGDocument,
  writable: true,
  configurable: true,
});

zipHost.__zipElementInterfaceConstructor = function (
  element: { namespaceURI?: unknown; localName?: unknown } | null | undefined,
) {
  if (element === null || typeof element !== 'object') {
    return null;
  }
  if (
    element.namespaceURI === 'http://www.w3.org/2000/svg' &&
    typeof zipHost.__zipSvgInterfaceConstructor === 'function'
  ) {
    return zipHost.__zipSvgInterfaceConstructor(element);
  }
  if (element.namespaceURI === 'http://www.w3.org/1998/Math/MathML') {
    return element.localName === 'a' ? MathMLAnchorElement : MathMLElement;
  }
  if (element.namespaceURI !== HTML_NAMESPACE) {
    return null;
  }
  var localName = element.localName;
  if (typeof localName !== 'string') {
    return null;
  }
  var name = Object.prototype.hasOwnProperty.call(NAMES, localName)
    ? (NAMES as Record<string, string>)[localName]
    : undefined;
  if (name === undefined) {
    // A valid custom element name has HTMLElement as its interface until a
    // definition upgrades it; any other unknown name is an unknown element.
    return isCustomElementName(localName) ? HTMLElement : HTMLUnknownElement;
  }
  return htmlInterface(name);
} as unknown as (...args: unknown[]) => unknown;

windowState(globalThis)['autofocusFocusable'] = function (element: El) {
  return autofocusFocusable(element);
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipFocusGeneration = function () {
  return focusGeneration;
};

zipHost.__zipFocusTreeRemoved = function (node: unknown) {
  if ((zipHost as unknown as Record<string, unknown>)['__zipSuppressFocusReset'] === true) return;
  // A removed subtree loses the pointer capture it held: pointer capture is
  // implicit release on removal, and `moveBefore` keeps it because the move
  // suppresses this hook.
  if (POINTER_CAPTURE.size > 0 && node !== null && typeof node === 'object') {
    POINTER_CAPTURE.forEach(function (target, key) {
      if (
        target === node ||
        (target !== null &&
          typeof target === 'object' &&
          typeof (node as El).contains === 'function' &&
          (node as El).contains(target as unknown as Node))
      ) {
        POINTER_CAPTURE.delete(key);
      }
    });
  }
  focusTreeRemoved(node);
} as unknown as (...args: unknown[]) => unknown;

// A moved node keeps its focus, but the move can put the focused element in
// an inert, hidden or display:none subtree. The fixup runs at the rendering
// update, after the move, as the HTML focus fixup rule says.
zipHost.__zipMoveFocusFixup = function (node: unknown) {
  fixupFocusForChange(node);
} as unknown as (...args: unknown[]) => unknown;

// A moved subtree leaves the hover chain it had: its position under the
// pointer changed, so `:hover` no longer matches it until the next pointer
// event names it again.
zipHost.__zipMoveHoverFixup = function (node: unknown) {
  if (node === null || typeof node !== 'object') return;
  var root: object = globalThis;
  try {
    var top = (globalThis as unknown as { top?: object }).top;
    if (top !== null && top !== undefined && typeof top === 'object') root = top;
  } catch (error) {}
  var state = windowState(root);
  var hovered = state['hoverTarget'];
  if (hovered === null || hovered === undefined) return;
  if (
    hovered === node ||
    (typeof (node as El).contains === 'function' &&
      (node as El).contains(hovered as unknown as Node))
  ) {
    state['hoverTarget'] = null;
    state['hoverGeneration'] = Number(state['hoverGeneration'] || 0) + 1;
  }
} as unknown as (...args: unknown[]) => unknown;

windowState(globalThis)['runFocusFixups'] = function () {
  runFocusFixups();
};

zipHost.__zipShadowRootActiveElement = shadowRootActive as unknown as (
  ...args: unknown[]
) => unknown;

windowState(globalThis)['activeElement'] = function (document_: Doc) {
  return retargetToDocument(activeOf(document_) as unknown as El);
} as unknown as (...args: unknown[]) => unknown;

// The harness and the shell move the sequential focus with this call for Tab
// and Shift+Tab.
windowState(globalThis)['sequentialFocusNavigation'] = function (
  document_: Doc,
  backward: unknown,
) {
  moveSequentialFocus(document_ as unknown as El, backward === true);
} as unknown as (...args: unknown[]) => unknown;

// `document.activeElement` asks the realm for this global function.
(globalThis as unknown as { __zipActiveElement?: unknown }).__zipActiveElement =
  windowState(globalThis)['activeElement'];

windowState(globalThis)['setFocus'] = function (
  element: object & { ownerDocument?: { defaultView?: ViewLike | null } },
  focused: unknown,
) {
  var document = element.ownerDocument;
  var previous = activeOf(document as unknown as Document);
  var fallback = defaultActive(document as unknown as Document);
  if (focused) {
    if (previous === element && ACTIVE.get(document! as unknown as Document) === element) return;
    cancelFocusReset();
    // The default active element is not focusable, so it does not get a
    // `blur` when the first element takes the focus.
    if (previous !== null && previous !== undefined && previous !== fallback) {
      finishValueChange(previous as unknown as El);
      fireFocusEvent(previous as unknown as El, 'blur', false, element as unknown as El | null);
      fireFocusEvent(previous as unknown as El, 'focusout', true, element as unknown as El | null);
    }
    if (isTextControl(element as unknown as El)) {
      FOCUS_VALUE.set(element as unknown as El, controlValue(element as unknown as El));
      USER_EDIT.delete(element as unknown as El);
    }
    ACTIVE.set(document! as unknown as Document, element as unknown as El);
    trackActiveDocument(document);
    try {
      Object.defineProperty(document, ACTIVE_KEY, {
        value: element,
        writable: true,
        configurable: true,
      });
    } catch (error) {}
    updateFocusGeneration(focusGeneration + 1);
    FOCUS_VISIBLE.set(
      element as unknown as El,
      windowState(globalThis)['focusFromPointer'] !== true,
    );
    fireFocusEvent(
      element as unknown as El,
      'focus',
      false,
      previous === fallback ? null : (previous as unknown as El | null),
    );
    fireFocusEvent(
      element as unknown as El,
      'focusin',
      true,
      previous === fallback ? null : (previous as unknown as El | null),
    );
    // A focused element of a child browsing context also focuses its
    // browsing context container in the parent document.
    var view = document!.defaultView;
    if (
      view !== null &&
      view !== undefined &&
      view.frameElement !== null &&
      view.frameElement !== undefined
    ) {
      var parentView = view.parent;
      if (
        parentView !== null &&
        parentView !== undefined &&
        typeof windowState(parentView)['setFocus'] === 'function'
      ) {
        var parentDocument = view.frameElement.ownerDocument;
        var parentActiveElement = windowState(parentView)['activeElement'];
        var parentActive =
          typeof parentActiveElement === 'function'
            ? (parentActiveElement as (doc: unknown) => unknown)(parentDocument)
            : null;
        if (
          parentActive !== null &&
          parentActive !== undefined &&
          parentActive !== view.frameElement &&
          parentActive !==
            (parentDocument !== null && parentDocument !== undefined
              ? parentDocument.body
              : null) &&
          parentActive !==
            (parentDocument !== null && parentDocument !== undefined
              ? parentDocument.documentElement
              : null)
        ) {
          try {
            windowState(view)['framePreviousFocus'] = {
              view: parentView,
              element: parentActive,
            };
          } catch (error) {}
        }
        (
          windowState(parentView)['setFocus'] as (this: unknown, ...args: unknown[]) => unknown
        ).call(parentView, view.frameElement, true);
      }
    }
    return;
  }
  if (previous !== element) return;
  cancelFocusReset();
  FOCUS_VISIBLE.delete(element as unknown as El);
  ACTIVE.delete(document! as unknown as Document);
  try {
    (document as unknown as { [key: symbol]: El | undefined })[ACTIVE_KEY] = undefined;
  } catch (error) {}
  updateFocusGeneration(focusGeneration + 1);
  fireFocusEvent(element as unknown as El, 'blur', false, null);
  fireFocusEvent(element as unknown as El, 'focusout', true, null);
  finishValueChange(element as unknown as El);
} as unknown as (...args: unknown[]) => unknown;

// A parsed element keeps `Element.prototype`, so the method goes there and not
// on `HTMLElement.prototype`, where the HTML standard puts it.
define(Element.prototype, 'focus', focus);

define(Element.prototype, 'blur', blur);

define(Element.prototype, 'setPointerCapture', function setPointerCapture(pointerId: number) {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  POINTER_CAPTURE.set(pointerCaptureKey(pointerId), this);
});

define(
  Element.prototype,
  'releasePointerCapture',
  function releasePointerCapture(pointerId: number) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    var key = pointerCaptureKey(pointerId);
    if (POINTER_CAPTURE.get(key) === this) POINTER_CAPTURE.delete(key);
  },
);

define(Element.prototype, 'hasPointerCapture', function hasPointerCapture(pointerId: number) {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  return POINTER_CAPTURE.get(pointerCaptureKey(pointerId)) === this;
});

windowState(globalThis)['pointerCaptureTarget'] = function (pointerId: number) {
  return POINTER_CAPTURE.get(pointerCaptureKey(pointerId)) || null;
} as unknown as (...args: unknown[]) => unknown;

windowState(globalThis)['releasePointerCapture'] = function (pointerId: number) {
  POINTER_CAPTURE.delete(pointerCaptureKey(pointerId));
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipDirectionality = directionalityOf as unknown as (...args: unknown[]) => unknown;

getter(Element.prototype, 'dir', function () {
  var raw = plainGet(this, 'dir');
  if (raw === null || raw === undefined) return '';
  var value = String(raw).toLowerCase();
  return value === 'ltr' || value === 'rtl' || value === 'auto' ? value : '';
});

setter(Element.prototype, 'dir', function (value) {
  var text = String(value);
  if (text === '') this.removeAttribute('dir');
  else this.setAttribute('dir', text);
});

getter(Element.prototype, 'headingOffset', function () {
  if (this === null || typeof this !== 'object') return undefined;
  return headingOffsetOf(this);
});

setter(Element.prototype, 'headingOffset', function (value) {
  if (this === null || typeof this !== 'object') return;
  var number = Number(value);
  if (!isFinite(number) || number < 0) number = 0;
  number = Math.floor(number);
  this.setAttribute('headingoffset', String(number));
});

getter(Element.prototype, 'headingReset', function () {
  if (this === null || typeof this !== 'object') return undefined;
  return plainHas(this, 'headingreset');
});

setter(Element.prototype, 'headingReset', function (value) {
  if (this === null || typeof this !== 'object') return;
  if (value) this.setAttribute('headingreset', '');
  else this.removeAttribute('headingreset');
});

if (typeof previousMatches === 'function') {
  define(Element.prototype, 'matches', function (selector: string) {
    var text = String(selector).trim();
    if (text === ':focus') {
      var document_ = this.ownerDocument;
      if (document_ === null || document_ === undefined) return false;
      var active = activeOf(document_);
      return matchesFocus(this, active as unknown as El);
    }
    if (text === ':active') {
      return pseudoCondition(this, 'active', '');
    }
    if (text === ':modal') {
      return (
        isDialog(this) && dialogOpen(this) && this.isConnected === true && DIALOG_MODAL.has(this)
      );
    }
    if (text === ':open') {
      return isDialog(this) && dialogOpen(this);
    }
    if (text === ':popover-open') {
      return this !== null && typeof this === 'object' && POPOVER_OPEN.has(this);
    }
    if (text === ':valid') return valueMatchesValid(this);
    if (text === ':invalid') return valueMatchesInvalid(this);
    if (text === ':read-only') return selectorReadOnly(this);
    if (text === ':read-write') return !selectorReadOnly(this);
    var pseudoMatched = matchesWithPseudo(this, text);
    if (pseudoMatched !== null) return pseudoMatched;
    var parsed = parsePseudoSelector(text);
    if (parsed !== null) {
      return (
        previousMatches.call(this, parsed.base) &&
        pseudoCondition(this, parsed.pseudo, parsed.argument)
      );
    }
    return previousMatches.apply(this, arguments as unknown as [selectors: string]);
  });
}
