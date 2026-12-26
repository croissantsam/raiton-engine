// Side-effect installation of the DOM interface helpers, part 7.
// index.ts imports the parts in order, so each patch runs in source order.
import { host as zipHost } from 'zip:host';
import { PARSER_FORMS, plainGet, plainHas } from './core-types';
import { VALUES } from './tables-data';
import type { El } from './focus-inert';
import { inputType } from './focus-inert';
import { CHECKED, checkedOf, uncheckRadioGroup } from './focus-helpers';
import { sanitizeInputValue } from './form-controls';
import {
  optionElements,
  optionSelectedAttributeChanged,
  selectednessOf,
  syncSelectedContent,
} from './select-tables';
import { OPTION_SELECTED, SELECT_NONE_STATE } from './form-state';
import {
  POPOVER_OPEN,
  detailsNameChanged,
  detailsOpenAttributeChanged,
  hidePopoverFor,
} from './popovers-dialog';
import { dialogAttributeChanged } from './dialog-open';
import { fixupFocusForChange } from './focusreset';
import { isMenuCheckable, menuDefaultChanged } from './menu-items';

// A radio button that joins a group, or changes form owner while checked,
// clears the checkedness of the other radios in its new group.
zipHost.__zipFormControlAttributeChanged = function (node: El | null | undefined, name: unknown) {
  if (node === null || typeof node !== 'object' || node.nodeType !== 1) return;
  var attribute = String(name).toLowerCase();
  if (
    attribute === 'disabled' ||
    attribute === 'hidden' ||
    attribute === 'inert' ||
    attribute === 'style' ||
    attribute === 'class' ||
    attribute === 'tabindex' ||
    attribute === 'contenteditable'
  ) {
    fixupFocusForChange(node);
  }
  if (attribute === 'autofocus' && typeof zipHost.__zipAutofocusAttributeChanged === 'function') {
    zipHost.__zipAutofocusAttributeChanged(node, plainHas(node, 'autofocus'));
  }
  if (isMenuCheckable(node) && attribute === 'defaultchecked') {
    menuDefaultChanged(node);
    return;
  }
  if (node.localName === 'dialog') {
    dialogAttributeChanged(node, attribute);
    if (attribute !== 'popover') return;
  }
  if (attribute === 'popover' && POPOVER_OPEN.has(node)) {
    hidePopoverFor(node);
  }
  if (node.localName === 'details' && attribute === 'open') {
    detailsOpenAttributeChanged(node);
  }
  if (node.localName === 'details' && attribute === 'name') {
    detailsNameChanged(node);
  }
  if (node.localName === 'option' && attribute === 'selected') {
    optionSelectedAttributeChanged(node, plainHas(node, 'selected'));
  }
  if (node.localName === 'select' && (attribute === 'multiple' || attribute === 'size')) {
    // A multiple select clones all its options into selectedcontent.
    if (attribute === 'multiple') {
      if (plainHas(node, 'multiple')) {
        // Adding the multiple attribute does not clone the options by itself.
        return;
      }
      SELECT_NONE_STATE.delete(node);
      var remaining = optionElements(node);
      var keep = null;
      for (var ri = 0; ri < remaining.length; ri++) {
        if (selectednessOf(remaining[ri]! as unknown as El)) {
          keep = remaining[ri];
          break;
        }
      }
      if (keep !== null) {
        for (var di = 0; di < remaining.length; di++) {
          if (remaining[di] === keep) continue;
          if (OPTION_SELECTED.get(remaining[di]!) === true || plainHas(remaining[di]!, 'selected'))
            OPTION_SELECTED.set(remaining[di]!, false);
        }
      }
    }
    syncSelectedContent(node);
  }
  if ((node.localName === 'option' || node.localName === 'optgroup') && attribute === 'disabled') {
    var owner = node.parentNode;
    while (owner !== null && owner !== undefined && owner.localName !== 'select') {
      owner = owner.parentNode;
    }
    if (owner !== null && owner !== undefined) syncSelectedContent(owner);
  }
  if (attribute === 'form') {
    PARSER_FORMS.delete(node);
    if (typeof zipHost.__zipPastNamesForget === 'function') {
      zipHost.__zipPastNamesForget(node);
    }
  }
  if (node.localName === 'input') {
    if (attribute === 'form' || attribute === 'name' || attribute === 'type') {
      if (inputType(node) === 'radio' && checkedOf(node)) uncheckRadioGroup(node);
    } else if (attribute === 'checked') {
      if (
        inputType(node) === 'radio' &&
        CHECKED.get(node) === undefined &&
        plainHas(node, 'checked')
      ) {
        uncheckRadioGroup(node);
      }
    } else if (attribute === 'alpha' || attribute === 'colorspace') {
      if (inputType(node) === 'color' && VALUES.has(node)) {
        VALUES.set(node, sanitizeInputValue(node, VALUES.get(node)));
      }
    }
    return;
  }
  if (node.localName === 'form' && attribute === 'id') {
    var doc = node.ownerDocument;
    if (doc === null || doc === undefined || typeof doc.querySelectorAll !== 'function') {
      return;
    }
    var all = doc.querySelectorAll('input');
    for (var index = 0; index < all.length; index += 1) {
      var input = all[index];
      if (inputType(input! as unknown as El) !== 'radio') continue;
      var formId = plainGet(input!, 'form');
      if (formId === null || formId === '') continue;
      if (checkedOf(input! as unknown as El)) uncheckRadioGroup(input! as unknown as El);
    }
  }
} as unknown as (...args: unknown[]) => unknown;
