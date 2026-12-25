// Checkable menu items: menuitemcheckbox and menuitemradio.
import { plainHas } from './core-types';
import type { El } from './focus-inert';
import { POPOVER_OPEN, hidePopoverFor } from './popovers-dialog';

interface MenuState {
  checked: boolean;
  dirty: boolean;
}

var STATES = new WeakMap<El, MenuState>();

export function isMenuCheckable(element: El | null | undefined): boolean {
  if (element === null || element === undefined || typeof element !== 'object') return false;
  var name = element.localName;
  return name === 'menuitemcheckbox' || name === 'menuitemradio';
}

export function isMenuRadio(element: El | null | undefined): boolean {
  return (
    element !== null &&
    element !== undefined &&
    typeof element === 'object' &&
    element.localName === 'menuitemradio'
  );
}

function stateOf(element: El): MenuState {
  var state = STATES.get(element);
  if (state === undefined) {
    state = { checked: plainHas(element, 'defaultchecked'), dirty: false };
    STATES.set(element, state);
  }
  return state;
}

export function menuChecked(element: El): boolean | undefined {
  if (!isMenuCheckable(element)) return undefined;
  return stateOf(element).checked;
}

export function menuDefaultChecked(element: El): boolean | undefined {
  if (!isMenuCheckable(element)) return undefined;
  return plainHas(element, 'defaultchecked');
}

// The fieldset or menu container that bounds an exclusive radio group, or
// the topmost element when there is none.
function radioScope(element: El): El | null {
  var current = element.parentNode as El | null | undefined;
  var last: El | null = null;
  while (current !== null && current !== undefined) {
    if (current.nodeType === 1) {
      var name = current.localName;
      if (name === 'fieldset' || name === 'menulist' || name === 'menu' || name === 'menubar') {
        return current;
      }
      last = current;
    }
    if (current.nodeType === 11) {
      var host = current['host'] as El | null | undefined;
      current = host === null || host === undefined ? null : host;
      continue;
    }
    current = current.parentNode as El | null | undefined;
  }
  return last;
}

function radioMembers(element: El): El[] {
  var scope = radioScope(element);
  if (scope === null || typeof scope.querySelectorAll !== 'function') return [];
  var found = scope.querySelectorAll('menuitemradio');
  var members: El[] = [];
  for (var index = 0; index < found.length; index++) {
    var other = found[index] as unknown as El;
    if (radioScope(other) === scope) members.push(other);
  }
  return members;
}

export function menuSetChecked(element: El, value: unknown, keepGroup?: boolean): void {
  if (!isMenuCheckable(element)) return;
  var state = stateOf(element);
  var on = Boolean(value);
  state.checked = on;
  state.dirty = true;
  if (!on || keepGroup === true || !isMenuRadio(element)) return;
  var group = radioMembers(element);
  for (var index = 0; index < group.length; index++) {
    var other = group[index]!;
    if (other === element) continue;
    var otherState = stateOf(other);
    otherState.checked = false;
    otherState.dirty = true;
  }
}

// A change of the `defaultchecked` attribute affects the checkedness only
// while the item has not been dirtied.
export function menuDefaultChanged(element: El): void {
  if (!isMenuCheckable(element)) return;
  var state = stateOf(element);
  if (!state.dirty) state.checked = plainHas(element, 'defaultchecked');
}

// The `checked` event of an activated menu item is queued, not synchronous.
export function queueCheckedEvent(element: El): void {
  var fire = function () {
    try {
      element.dispatchEvent(new Event('checked', { bubbles: false, cancelable: false }));
    } catch (error) {}
  };
  if (typeof Promise === 'function') void Promise.resolve().then(fire);
  else setTimeout(fire, 0);
}

// The menulist a submenu menuitem opens: a menuitem directly inside a submenu
// invokes the menulist of that submenu.
export function menuItemSubmenu(element: El): El | null {
  if (element.localName !== 'menuitem') return null;
  var parent = element.parentNode as El | null | undefined;
  if (parent === null || parent === undefined || parent.localName !== 'submenu') return null;
  var children = parent.childNodes;
  for (var index = 0; children !== undefined && index < children.length; index++) {
    var child = children[index] as unknown as El;
    if (
      child !== null &&
      child !== undefined &&
      child.nodeType === 1 &&
      child.localName === 'menulist'
    ) {
      return child;
    }
  }
  return null;
}

// Checking a menu item closes the open menu that holds it.
export function dismissMenuPopover(element: El): void {
  var current = element.parentNode as El | null | undefined;
  while (current !== null && current !== undefined && current.nodeType !== undefined) {
    if (current.nodeType === 1 && POPOVER_OPEN.has(current)) {
      hidePopoverFor(current);
      return;
    }
    if (current.nodeType === 11) {
      var host = current['host'] as El | null | undefined;
      current = host === null || host === undefined ? null : host;
      continue;
    }
    current = current.parentNode as El | null | undefined;
  }
}
