// Side-effect installation of the DOM interface helpers, part 2.
// index.ts imports the parts in order, so each patch runs in source order.
import { host as zipHost } from 'zip:host';
import { HTML_NAMESPACE, PARSER_FORMS, plainGet, plainHas } from './core-types';
import {
  CONTROL_SELECTIONS,
  FILES,
  LABEL_LISTS,
  LABELABLE,
  Option,
  SELECTIONS,
  VALUES,
  asciiLower,
  previousRemove,
} from './tables-data';
import { NON_SELECTABLE, trustedEvent } from './form-state';
import type { El } from './focus-inert';
import { elementById, inputType } from './focus-inert';
import {
  HTMLElement,
  USER_EDIT,
  USER_MODIFIED,
  adopt,
  adoptTree,
  define,
  wrap,
} from './interfaces-core';
import {
  CHECKED,
  INDETERMINATE,
  INDETERMINATE_DIRTY,
  buttonTypeOf,
  checkedOf,
  formOwner,
  getter,
  radioGroup,
  rendered,
  resolvedReferenceTarget,
  setter,
} from './focus-helpers';
import {
  checkable,
  followsLink,
  interactiveContent,
  labeledControl,
  labelsFor,
  pickerInput,
  resetButton,
  setChecked,
  submitButton,
  svgHrefObject,
  toggleDetails,
  toggles,
} from './links-activation';
import type { ClickToken } from './forms-submit';
import {
  activationTarget,
  commandForElementOf,
  commandKeywordOf,
  commandTargetById,
  fire,
  followLink,
  formBase,
  forwardsToControl,
  hasPopoverTarget,
  isCommandButton,
  popoverTargetResolved,
  selectPrototype,
  setCommandForElement,
  ANCHOR_TARGET_CHOSEN,
  INTEREST_TARGET_CHOSEN,
  POPOVER_TARGET_CHOSEN,
} from './forms-submit';
import {
  POPOVER_OPEN,
  hidePopoverFor,
  showPopoverFor,
} from './popovers-dialog';
import {
  applyEmailEdit,
  applyNumberEdit,
  editingText,
  sanitizeInputValue,
  selectionApplies,
  storeValue,
  userInputKey,
} from './form-controls';
import { addOptionToSelect } from './select-tables';
import { indeterminateOf, optionsCollection } from './select-output';
import { resetControls } from './validation-validity';
import { selectWithPseudo, submitFormFrom } from './validity-details';
import { performCommand } from './dialog-open';
import {
  dismissMenuPopover,
  isMenuCheckable,
  menuChecked,
  menuDefaultChanged,
  menuItemSubmenu,
  menuSetChecked,
  queueCheckedEvent,
} from './menu-items';
import { windowState } from '../../../shared/window-state';

if (typeof zipHost.__zipLiveNodeList === 'function') {
  var wrapSelectors = function (prototype: object) {
    if (prototype === null || prototype === undefined) return;
    var all = (prototype as Element).querySelectorAll;
    var one = (prototype as Element).querySelector;
    if (typeof all === 'function') {
      define(prototype, 'querySelectorAll', function (selector: string) {
        var found = selectWithPseudo(this, selector, all);
        if (found === null) return all.apply(this, arguments as unknown as [selector: string]);
        return zipHost.__zipLiveNodeList(function () {
          return found;
        });
      });
    }
    if (typeof one === 'function') {
      define(prototype, 'querySelector', function (selector: string) {
        var found = selectWithPseudo(this, selector, all);
        if (found === null) return one.apply(this, arguments as unknown as [selector: string]);
        return found.length === 0 ? null : found[0];
      });
    }
  };
  wrapSelectors(Element.prototype);
  if (zipHost.__zipParentNode !== null && typeof zipHost.__zipParentNode === 'object') {
    wrapSelectors(zipHost.__zipParentNode);
  }
  if (typeof globalThis.Document === 'function') {
    wrapSelectors(globalThis.Document.prototype);
  }
  if (typeof globalThis.DocumentFragment === 'function') {
    wrapSelectors(globalThis.DocumentFragment.prototype);
  }
}

zipHost.__zipAdoptInterfaces = function (document) {
  wrap(document as unknown as Document, 'createElement', 'createElement', 1);
  wrap(document as unknown as Document, 'createElementNS', 'createElementNS', 2);
};

zipHost.__zipAdoptElement = adopt as unknown as (...args: unknown[]) => unknown;

zipHost.__zipAdoptTree = adoptTree as unknown as (...args: unknown[]) => unknown;

windowState(globalThis)['userInputValue'] = function (element: El, raw: unknown) {
  if (element === null || typeof element !== 'object') return;
  var text = String(raw);
  var kind = inputType(element);
  if (kind === 'number') {
    applyNumberEdit(element, text);
    CONTROL_SELECTIONS.set(element, { start: text.length, end: text.length });
  } else if (kind === 'email') {
    applyEmailEdit(element, text);
    CONTROL_SELECTIONS.set(element, { start: text.length, end: text.length });
  } else {
    storeValue(element, raw as unknown as string);
    USER_EDIT.add(element);
    USER_MODIFIED.add(element);
  }
} as unknown as (...args: unknown[]) => unknown;

// One key press in the editing text of an email or number control. The typing
// simulation of the harness calls this hook.
windowState(globalThis)['userInputKey'] = userInputKey as unknown as (
  ...args: unknown[]
) => unknown;

// The editing text of a text control, the raw text the user typed.
windowState(globalThis)['userInputText'] = editingText as unknown as (
  ...args: unknown[]
) => unknown;

zipHost.__zipFormOwnerFor = function (element: El) {
  if (element === null || typeof element !== 'object') return null;
  return formOwner(element);
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipParserAssociate = function (control: El, form: El) {
  if (control === null || typeof control !== 'object') return;
  if (form === null || typeof form !== 'object') return;
  PARSER_FORMS.set(control, form);
} as unknown as (...args: unknown[]) => unknown;

getter(Element.prototype, 'list', function () {
  if (this === null || typeof this !== 'object') return undefined;
  var id = plainGet(this, 'list');
  if (id === null) return null;
  if (id === '') return null;
  var root = this.getRootNode === undefined ? this.ownerDocument : this.getRootNode();
  if (root === null || root === undefined) return null;
  var found = elementById(root as unknown as El, String(id));
  if (found === null || found === undefined) return null;
  var resolved = resolvedReferenceTarget(found as El);
  if (resolved !== null && resolved !== undefined && resolved.localName === 'datalist') {
    return found;
  }
  return null;
});

getter(Element.prototype, 'labels', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if ((LABELABLE as Record<string, boolean>)[this.localName] !== true) return undefined;
  if (this.localName === 'input' && inputType(this) === 'hidden') return null;
  var element = this;
  function collect() {
    return labelsFor(element);
  }
  var cached = LABEL_LISTS.get(element);
  if (cached !== undefined) return cached;
  var list =
    typeof zipHost.__zipLiveNodeList === 'function'
      ? zipHost.__zipLiveNodeList(collect)
      : collect();
  LABEL_LISTS.set(element, list);
  return list;
});

getter(Element.prototype, 'href', function () {
  if (this.localName !== 'a' && this.localName !== 'area') return undefined;
  if (this.namespaceURI === 'http://www.w3.org/2000/svg') {
    return svgHrefObject(this);
  }
  var value = plainGet(this, 'href');
  if (value === null) return '';
  var text = String(value);
  var base = formBase(this);
  if (base.length === 0) return text;
  try {
    if (typeof URL === 'function') return new URL(text, base).href;
  } catch (error) {
    // A value that does not parse reads back as it is written.
  }
  return text;
});

setter(Element.prototype, 'href', function (value) {
  if (this.localName !== 'a' && this.localName !== 'area') return;
  this.setAttribute('href', String(value));
});

// The activation behavior an element has now. A listener can change it during
// the dispatch (an input whose type becomes submit), so the finish step reads
// it again when the setup step found no activation.
function clickKind(target: El, path: El[]) {
  if (isMenuCheckable(target)) return 'menu';
  if (target.localName === 'menuitem') {
    if (buttonHasMenuCommand(target) || menuItemSubmenu(target) !== null) return 'command';
  }
  if (checkable(target)) return 'checkable';
  if (followsLink(target)) return 'follow';
  // A button with a command attribute follows its form and type: a form
  // owner sends submit and reset to the form and lets a command button act
  // only with an explicit `type=button`.
  if (target.localName === 'button' && buttonHasCommand(target)) {
    var formButton = formOwner(target);
    if (formButton === null || formButton === undefined) {
      return isCommandButton(target) ? 'command' : 'none';
    }
    var rawType = plainGet(target, 'type');
    var typeWord = rawType === null ? '' : asciiLower(String(rawType));
    if (typeWord === 'submit') return 'submit';
    if (typeWord === 'reset') return 'reset';
    if (typeWord === 'button' && isCommandButton(target)) return 'command';
    return 'none';
  }
  // An explicit submit or reset type wins over the command attributes.
  if (hasPopoverTarget(target)) return 'popover';
  if (submitButton(target)) return 'submit';
  if (resetButton(target)) return 'reset';
  if (isCommandButton(target)) return 'command';
  if (pickerInput(target)) return 'picker';
  if (toggles(target)) return 'toggle';
  if (forwardsToControl(target)) {
    // A click on interactive content inside the label, or on a descendant of
    // that content, does nothing.
    for (var index = 0; index < path.length && path[index] !== target; index += 1) {
      if (interactiveContent(path[index] as unknown as El)) return 'none';
    }
    return 'label';
  }
  return 'none';
}

zipHost.__zipClickLate = function (path: El[], bubbles: boolean, event: Event) {
  if (typeof globalThis.MouseEvent !== 'function') return null;
  if (!(event instanceof globalThis.MouseEvent)) return null;
  var target = activationTarget(path, bubbles);
  if (target === null) return null;
  var kind = clickKind(target, path);
  if (kind === 'none' || kind === 'checkable' || kind === 'menu') return null;
  return { target: target, kind: kind, before: false };
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipClickSetup = function (path: El[], bubbles: boolean, event: Event) {
  if (typeof globalThis.MouseEvent !== 'function') return null;
  if (!(event instanceof globalThis.MouseEvent)) return null;
  var target = activationTarget(path, bubbles);
  if (target === null) return null;
  if (isMenuCheckable(target)) {
    if (event.defaultPrevented) return { target: target, kind: 'none', before: false };
    var menuBefore = menuChecked(target) === true;
    menuSetChecked(target, !menuBefore);
    return { target: target, kind: 'menu', before: menuBefore };
  }
  if (!checkable(target)) {
    return { target: target, kind: clickKind(target, path), before: false };
  }
  if (event.defaultPrevented) return { target: target, kind: 'none', before: false };
  var before = checkedOf(target);
  var kind = inputType(target);
  var beforeIndeterminate = kind === 'checkbox' ? indeterminateOf(target) : false;
  var previousChecked = null;
  if (kind === 'radio') {
    var group = radioGroup(target);
    for (var index = 0; index < group.length; index += 1) {
      if (checkedOf(group[index] as unknown as El) && previousChecked === null)
        previousChecked = group[index];
      CHECKED.set(group[index] as unknown as El, false);
    }
  }
  setChecked(target, kind === 'checkbox' ? before !== true : true, true);
  if (kind === 'checkbox') {
    INDETERMINATE_DIRTY.add(target);
    INDETERMINATE.set(target, false);
  }
  return {
    target: target,
    kind: 'checkable',
    before: before,
    beforeIndeterminate: beforeIndeterminate,
    previousChecked: previousChecked,
  };
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipClickFinish = function (
  token: ClickToken | null | undefined,
  event: Event,
  canceled: unknown,
  path: El[] | null | undefined,
) {
  if (token === null || token === undefined) return;
  var target = token.target;
  var route = path === null || path === undefined ? [target] : path;
  // A listener can change the activation behavior during the dispatch, as an
  // input whose type becomes submit. Read the behavior of the element as it
  // is now.
  var kind = checkable(target) ? 'checkable' : clickKind(target, route);
  if (kind === 'menu') {
    if (canceled) {
      menuSetChecked(target, token.before);
      return;
    }
    if (menuChecked(target) !== token.before) queueCheckedEvent(target);
    dismissMenuPopover(target);
    return;
  }
  if (kind === 'checkable') {
    if (canceled) {
      setChecked(target, token.before, true);
      if (inputType(target) === 'checkbox') {
        INDETERMINATE_DIRTY.add(target);
        INDETERMINATE.set(target, token.beforeIndeterminate === true);
      } else if (
        token.previousChecked !== null &&
        token.previousChecked !== undefined &&
        token.previousChecked !== target
      ) {
        setChecked(token.previousChecked, true, true);
      }
      return;
    }
    if (inputType(target) === 'checkbox' && token.before === true) {
      setChecked(target, false);
    } else {
      setChecked(target, true);
    }
    // The input and change events follow only a rendered control (HTML
    // standard). An unchecked checkbox changes state on every click, so it
    // always fires them; a radio that was already checked does not.
    if ((inputType(target) === 'checkbox' || token.before !== true) && rendered(target)) {
      fire(target, 'input', true, false);
      fire(target, 'change', true, false);
    }
    return;
  }
  if (token.kind === 'checkable' && canceled) {
    // The element stopped being checkable during the dispatch; a canceled
    // click still puts its checkedness back, and puts back the radio of its
    // group that the pre-activation step unchecked.
    setChecked(target, token.before, true);
    if (
      token.previousChecked !== null &&
      token.previousChecked !== undefined &&
      token.previousChecked !== target
    ) {
      setChecked(token.previousChecked, true, true);
    }
    return;
  }
  if (kind === 'follow') {
    if (!canceled) followLink(target);
    return;
  }
  if (kind === 'reset') {
    if (canceled || target.disabled === true) return;
    var owner = formOwner(target);
    if (owner === null || owner.isConnected !== true) return;
    var event = trustedEvent('reset', { bubbles: true, cancelable: true });
    if (owner.dispatchEvent(event)) resetControls(owner);
    return;
  }
  if (kind === 'toggle') {
    if (!canceled) toggleDetails(target);
    return;
  }
  if (kind === 'popover') {
    if (canceled || target.disabled === true) return;
    var popover = popoverTargetResolved(target);
    if (popover === null || popover === undefined) return;
    if (POPOVER_OPEN.has(popover)) hidePopoverFor(popover, target);
    else showPopoverFor(popover, target);
    return;
  }
  if (kind === 'picker') {
    // Opening a picker uses up the transient user activation.
    if (!canceled) {
      var pickerState = windowState(globalThis);
      pickerState['userActivationActive'] = false;
      var pickerTree = pickerState['activationTree'] as { isActive?: boolean } | undefined;
      if (pickerTree !== null && pickerTree !== undefined && typeof pickerTree === 'object')
        pickerTree.isActive = false;
    }
    return;
  }
  if (kind === 'command') {
    if (canceled || target.disabled === true) return;
    performCommand(target);
    return;
  }
  if (kind === 'label') {
    if (canceled) return;
    var control = labeledControl(target);
    if (
      control !== null &&
      control !== undefined &&
      typeof (control as unknown as El).click === 'function'
    ) {
      (control as unknown as El).click!();
    }
    return;
  }
  if (kind !== 'submit' || canceled) return;
  if (target.disabled === true) return;
  submitFormFrom(formOwner(target), target, true);
} as unknown as (...args: unknown[]) => unknown;

// `hidden` reflects the `hidden` attribute: `until-found` in any ASCII case
// is that string, another value is true, and an absent attribute is false.
getter(Element.prototype, 'contentEditable', function () {
  if (this === null || typeof this !== 'object') return undefined;
  var raw = plainGet(this, 'contenteditable');
  if (raw === null) return 'inherit';
  var value = asciiLower(raw);
  if (value === 'true' || value === 'false' || value === 'plaintext-only') return value;
  return 'inherit';
});

setter(Element.prototype, 'contentEditable', function (value) {
  if (this === null || typeof this !== 'object') return;
  var lowered = asciiLower(String(value));
  if (lowered === 'inherit') {
    this.removeAttribute('contenteditable');
    return;
  }
  if (lowered !== 'true' && lowered !== 'false' && lowered !== 'plaintext-only') {
    throw new DOMException('The value is not a valid contentEditable value.', 'SyntaxError');
  }
  this.setAttribute('contenteditable', lowered);
});

getter(Element.prototype, 'hidden', function () {
  if (this === null || typeof this !== 'object') return undefined;
  var value = plainGet(this, 'hidden');
  if (value === null) return false;
  if (asciiLower(value! as unknown as string) === 'until-found') return 'until-found';
  return true;
});

setter(Element.prototype, 'hidden', function (value) {
  if (this === null || typeof this !== 'object') return;
  if (typeof value === 'string') {
    if (asciiLower(value) === 'until-found') {
      this.setAttribute('hidden', 'until-found');
      return;
    }
    if (value === '') {
      this.removeAttribute('hidden');
      return;
    }
    this.setAttribute('hidden', '');
    return;
  }
  if (value) this.setAttribute('hidden', '');
  else this.removeAttribute('hidden');
});

getter(HTMLElement.prototype, 'disabled', function () {
  return plainHas(this, 'disabled');
});

setter(HTMLElement.prototype, 'disabled', function (value) {
  if (value) this.setAttribute('disabled', '');
  else this.removeAttribute('disabled');
});

// A parsed element keeps `Element.prototype` and not the prototype of its
// interface, so these properties live there and check the tag, as `form`
// does. An element a creator made inherits them through its interface, so
// one install serves both kinds.
getter(Element.prototype, 'checked', function () {
  if (this.localName !== 'input') return undefined;
  return checkedOf(this);
});

setter(Element.prototype, 'checked', function (value) {
  if (this.localName !== 'input') return;
  setChecked(this, value);
});

if (globalThis.HTMLOptionElement !== undefined) {
  Option.prototype = globalThis.HTMLOptionElement.prototype;
}

Object.defineProperty(Option, 'length', { value: 0, configurable: true });

(globalThis as unknown as { Option: unknown }).Option = Option;

define(selectPrototype, 'add', function add(element: El, before: El | null) {
  if (this === null || typeof this !== 'object' || this.localName !== 'select') {
    throw new TypeError('Illegal invocation');
  }
  if (element === null || typeof element !== 'object') {
    throw new TypeError('The element is not a node');
  }
  addOptionToSelect(this, element, before);
});

define(selectPrototype, 'namedItem', function namedItem(name: string) {
  if (this === null || typeof this !== 'object' || this.localName !== 'select') {
    return null;
  }
  return optionsCollection(this).namedItem(name);
});

define(selectPrototype, 'item', function item(index: number) {
  if (this === null || typeof this !== 'object' || this.localName !== 'select') {
    return null;
  }
  return optionsCollection(this).item(index);
});

define(Element.prototype, 'remove', function remove() {
  if (
    this !== null &&
    typeof this === 'object' &&
    this.localName === 'select' &&
    arguments.length > 0
  ) {
    optionsCollection(this).remove(arguments[0] as number);
    return;
  }
  if (typeof previousRemove === 'function') {
    previousRemove.apply(this, arguments as unknown as []);
    return;
  }
  var parent = this.parentNode;
  if (parent !== null && parent !== undefined && typeof parent.removeChild === 'function') {
    parent.removeChild(this);
  }
});

function buttonHasCommand(element: El) {
  return (
    element.localName === 'button' &&
    typeof element.getAttribute === 'function' &&
    (element.getAttribute('command') !== null || element.getAttribute('commandfor') !== null)
  );
}

function buttonHasMenuCommand(element: El) {
  return (
    element.localName === 'menuitem' &&
    typeof element.getAttribute === 'function' &&
    (element.getAttribute('command') !== null || element.getAttribute('commandfor') !== null)
  );
}

getter(Element.prototype, 'command', function () {
  if (this.localName !== 'button' && this.localName !== 'menuitem') return undefined;
  return commandKeywordOf(this);
});

setter(Element.prototype, 'command', function (value) {
  if (this.localName !== 'button' && this.localName !== 'menuitem') return;
  this.setAttribute('command', String(value));
});

getter(Element.prototype, 'commandfor', function () {
  if (this.localName !== 'button' && this.localName !== 'menuitem') return undefined;
  var value = plainGet(this, 'commandfor');
  return value === null ? '' : String(value);
});

setter(Element.prototype, 'commandfor', function (value) {
  if (this.localName !== 'button' && this.localName !== 'menuitem') return;
  this.setAttribute('commandfor', String(value));
});

getter(Element.prototype, 'commandForElement', function () {
  if (this === null || typeof this !== 'object') return undefined;
  return commandForElementOf(this);
});

setter(Element.prototype, 'commandForElement', function (value) {
  if (this === null || typeof this !== 'object') return;
  setCommandForElement(this, value);
});

function elementRefGetter(element: El, attr: string, map: WeakMap<object, El>) {
  if (typeof element.getAttribute !== 'function') return null;
  var id = element.getAttribute(attr);
  var rawId = id === null || id === undefined ? '' : String(id);
  var chosen = map.get(element);
  if (chosen !== undefined) {
    var chosenId = typeof chosen.getAttribute === 'function' ? chosen.getAttribute('id') : null;
    if ((chosenId === null ? '' : String(chosenId)) === rawId && rawId !== '') return chosen;
    map.delete(element);
  }
  if (rawId === '') return null;
  return commandTargetById(element, rawId);
}

function elementRefSetter(element: El, attr: string, map: WeakMap<object, El>, value: unknown) {
  if (value === null) {
    map.delete(element);
    element.removeAttribute(attr);
    return;
  }
  if (value === undefined || typeof value !== 'object' || (value as El).nodeType !== 1) {
    throw new TypeError('The value must be an Element');
  }
  var chosen = value as El;
  map.set(element, chosen);
  var id = typeof chosen.getAttribute === 'function' ? chosen.getAttribute('id') : null;
  element.setAttribute(attr, id === null || id === undefined ? '' : String(id));
}

var ELEMENT_REFS: Array<[string, string, WeakMap<object, El>]> = [
  ['popoverTargetElement', 'popovertarget', POPOVER_TARGET_CHOSEN],
  ['interestForElement', 'interestfor', INTEREST_TARGET_CHOSEN],
  ['anchorElement', 'anchor', ANCHOR_TARGET_CHOSEN],
];
ELEMENT_REFS.forEach(function (entry) {
  var idl = entry[0];
  var attr = entry[1];
  var map = entry[2];
  Object.defineProperty(Element.prototype, idl, {
    get: function (this: El) {
      if (this === null || typeof this !== 'object') return undefined;
      return elementRefGetter(this, attr, map);
    },
    set: function (this: El, value: unknown) {
      if (this === null || typeof this !== 'object') return;
      elementRefSetter(this, attr, map, value);
    },
    enumerable: true,
    configurable: true,
  });
});

var priorHtmlFor = Object.getOwnPropertyDescriptor(Element.prototype, 'htmlFor');
Object.defineProperty(Element.prototype, 'htmlFor', {
  get: function (this: El) {
    if (this === null || typeof this !== 'object') return undefined;
    if (this.localName === 'output') {
      return priorHtmlFor && typeof priorHtmlFor.get === 'function'
        ? priorHtmlFor.get.call(this)
        : '';
    }
    var value = plainGet(this, 'for');
    return value === null || value === undefined ? '' : String(value);
  },
  set: function (this: El, value: unknown) {
    if (this === null || typeof this !== 'object') return;
    if (this.localName === 'output') {
      if (priorHtmlFor && typeof priorHtmlFor.set === 'function') priorHtmlFor.set.call(this, value);
      return;
    }
    this.setAttribute('for', String(value));
  },
  enumerable: true,
  configurable: true,
});

var ACTIVE_INTEREST_SOURCE: El | null = null;
function dispatchInterestEvent(type: string, target: El, source: El) {
  var ctor = (globalThis as unknown as { InterestEvent?: unknown }).InterestEvent;
  if (typeof ctor !== 'function') return;
  var event = new (ctor as new (type: string, init: Record<string, unknown>) => Event)(type, {
    composed: true,
    source: source,
  });
  target.dispatchEvent(event);
}

(zipHost as unknown as { __zipInterestFocus: unknown }).__zipInterestFocus = function (target: El) {
  if (target === null || target === undefined || typeof target !== 'object') return;
  if (target.nodeType !== 1) return;
  if (ACTIVE_INTEREST_SOURCE !== null && ACTIVE_INTEREST_SOURCE !== target) {
    var previous = ACTIVE_INTEREST_SOURCE;
    ACTIVE_INTEREST_SOURCE = null;
    var previousAttr = previous.getAttribute('interestfor');
    if (previousAttr !== null && previousAttr !== '') {
      var previousRaw = commandTargetById(previous, String(previousAttr));
      var previousTarget = resolvedReferenceTarget(previousRaw);
      if (previousTarget !== null && previousTarget !== undefined) {
        dispatchInterestEvent('loseinterest', previousTarget as El, previous);
      }
    }
  }
  var attr = target.getAttribute('interestfor');
  if (attr === null || attr === '') return;
  var raw = commandTargetById(target, String(attr));
  var resolved = resolvedReferenceTarget(raw);
  if (resolved === null || resolved === undefined) return;
  ACTIVE_INTEREST_SOURCE = target;
  dispatchInterestEvent('interest', resolved as El, target);
};

(zipHost as unknown as { __zipInterestInvoke: unknown }).__zipInterestInvoke = function (target: El) {
  if (target === null || target === undefined || typeof target.getAttribute !== 'function') return;
  var attr = target.getAttribute('interestfor');
  if (attr === null || attr === undefined || attr === '') return;
  var raw = commandTargetById(target, String(attr));
  var resolved = resolvedReferenceTarget(raw);
  if (resolved === null || resolved === undefined) return;
  var popover = resolved as El;
  if (typeof popover.hasAttribute !== 'function' || !popover.hasAttribute('popover')) return;
  if (!POPOVER_OPEN.has(popover)) showPopoverFor(popover, target);
};

getter(Element.prototype, 'checked', function () {
  if (isMenuCheckable(this)) return menuChecked(this);
  if (this.localName !== 'input') return undefined;
  return checkedOf(this);
});

setter(Element.prototype, 'checked', function (value) {
  if (isMenuCheckable(this)) {
    menuSetChecked(this, value);
    return;
  }
  if (this.localName !== 'input') return;
  setChecked(this, value);
});

// The menu element IDL members live on their own interface prototypes and
// reject a receiver of another kind, as the WebIDL brand check asks.
function menuBrand(receiver: El, localNames: string[]) {
  if (
    receiver === null ||
    typeof receiver !== 'object' ||
    receiver.nodeType !== 1 ||
    receiver.namespaceURI !== HTML_NAMESPACE ||
    localNames.indexOf(receiver.localName as unknown as string) < 0
  ) {
    throw new TypeError('Illegal invocation');
  }
}

function defineMenuInterface(name: string, localName: string, checkable: boolean) {
  var ctor = (globalThis as unknown as Record<string, unknown>)[name] as
    | { prototype?: Record<string, unknown> }
    | undefined;
  if (
    ctor === undefined ||
    ctor === null ||
    (typeof ctor !== 'object' && typeof ctor !== 'function')
  )
    return;
  var proto = ctor.prototype;
  if (proto === undefined || proto === null) return;
  var localNames = [localName];
  var named = function (fn: (this: El, value?: unknown) => unknown, label: string, length: number) {
    Object.defineProperty(fn, 'name', { value: label, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
    return fn;
  };
  Object.defineProperty(proto, 'disabled', {
    get: named(
      function (this: El) {
        menuBrand(this, localNames);
        return plainHas(this, 'disabled');
      },
      'get disabled',
      0,
    ),
    set: named(
      function (this: El, value: unknown) {
        menuBrand(this, localNames);
        if (value) this.setAttribute('disabled', '');
        else this.removeAttribute('disabled');
      },
      'set disabled',
      1,
    ),
    enumerable: true,
    configurable: true,
  });
  if (!checkable) return;
  Object.defineProperty(proto, 'checked', {
    get: named(
      function (this: El) {
        menuBrand(this, localNames);
        return menuChecked(this) === true;
      },
      'get checked',
      0,
    ),
    set: named(
      function (this: El, value: unknown) {
        menuBrand(this, localNames);
        menuSetChecked(this, value);
      },
      'set checked',
      1,
    ),
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(proto, 'defaultChecked', {
    get: named(
      function (this: El) {
        menuBrand(this, localNames);
        return plainHas(this, 'defaultchecked');
      },
      'get defaultChecked',
      0,
    ),
    set: named(
      function (this: El, value: unknown) {
        menuBrand(this, localNames);
        if (value) this.setAttribute('defaultchecked', '');
        else this.removeAttribute('defaultchecked');
        menuDefaultChanged(this);
      },
      'set defaultChecked',
      1,
    ),
    enumerable: true,
    configurable: true,
  });
}

defineMenuInterface('HTMLMenuItemElement', 'menuitem', false);
defineMenuInterface('HTMLMenuItemCheckboxElement', 'menuitemcheckbox', true);
defineMenuInterface('HTMLMenuItemRadioElement', 'menuitemradio', true);

getter(Element.prototype, 'type', function () {
  if (this.localName === 'input') return inputType(this);
  if (this.localName === 'button') return buttonTypeOf(this);
  if (this.localName === 'textarea') return 'textarea';
  if (this.localName === 'output') return 'output';
  if (this.localName === 'fieldset') return 'fieldset';
  if (this.localName === 'select') {
    return plainHas(this, 'multiple') ? 'select-multiple' : 'select-one';
  }
  return undefined;
});

setter(Element.prototype, 'type', function (value) {
  if (this.localName !== 'input' && this.localName !== 'button') return;
  if (this.localName === 'button') {
    this.setAttribute('type', String(value));
    return;
  }
  var before = inputType(this);
  var wasSelectable = (NON_SELECTABLE as Record<string, boolean>)[before] !== true;
  this.setAttribute('type', String(value));
  var after = inputType(this);
  if (before === after) return;
  if (after === 'file') {
    VALUES.delete(this);
    FILES.delete(this);
    SELECTIONS.delete(this);
  } else {
    if (before === 'file') {
      VALUES.delete(this);
      FILES.delete(this);
    } else if (VALUES.has(this)) {
      var nextValue = sanitizeInputValue(this, VALUES.get(this));
      if (
        (after === 'checkbox' || after === 'radio') &&
        nextValue === '' &&
        plainGet(this, 'value') === null
      ) {
        nextValue = 'on';
      }
      VALUES.set(this, nextValue);
    }
    if (selectionApplies(this)) {
      if (!wasSelectable) {
        SELECTIONS.set(this, { start: 0, end: 0, direction: 'none' });
      }
    } else {
      SELECTIONS.delete(this);
    }
  }
});

getter(Element.prototype, 'alpha', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'input') {
    return undefined;
  }
  return plainHas(this, 'alpha');
});

setter(Element.prototype, 'alpha', function (value) {
  if (this === null || typeof this !== 'object' || this.localName !== 'input') return;
  if (value) this.setAttribute('alpha', '');
  else this.removeAttribute('alpha');
});
