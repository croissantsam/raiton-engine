// validity-details module of the DOM interface helpers.
//
// The pseudo-class conditions, dynamic selector matching and form validation
// live in sibling modules; this file re-exports them and owns the dialog and
// details element state shared by the interface helpers.
import { plainGet } from './core-types';
import type { El } from './focus-inert';

export {
  pseudoCondition,
  selectorValid,
  valueMatchesInvalid,
  valueMatchesValid,
} from './validity-details-pseudo';
export { matchesWithPseudo, selectWithPseudo } from './validity-details-selector-match';
export {
  checkElementValidity,
  customErrorOf,
  fireInvalid,
  formValidationControls,
  isValidControl,
  requestSubmit,
  resetMovedParserFormOwners,
  resetParserFormOwner,
  stepMismatchOf,
  submitFormFrom,
  tooShortOf,
  validityStateOf,
} from './validity-details-validation';

export var DIALOG_CHANGING = new WeakSet();

export var DIALOG_REQUESTING = new WeakSet();

export var DIALOG_TOGGLE_PENDING = new WeakMap();

export var DIALOG_DOCUMENTS = new WeakSet();

export var DIALOG_PREVIOUS_FOCUS = new WeakMap();

export var DIALOG_SHOWN = new WeakSet();

export var DIALOG_CLOSING_MODELESS = new WeakSet();

export var DETAILS_TOGGLE_PENDING = new WeakMap<
  El,
  { oldState: string; newState: string; source: unknown }
>();

export var DETAILS_OPEN_STATE = new WeakMap<El, string>();

export var DETAILS_TOGGLE_SOURCE = new WeakMap<El, unknown>();

export function detailsName(details: El) {
  var raw = plainGet(details as unknown as Element, 'name');
  if (raw === null || raw === undefined) return null;
  var text = String(raw);
  return text === '' ? null : text;
}

export function detailsScope(details: El) {
  try {
    if (typeof details.getRootNode === 'function') return details.getRootNode();
  } catch (error) {}
  return details.ownerDocument || null;
}

export function detailsInScope(details: El) {
  var scope = detailsScope(details) as unknown as El;
  var list: El[] = [];
  if (scope === null || scope === undefined) return list;
  if (scope.nodeType === 1 && scope.localName === 'details') list.push(scope as unknown as El);
  if (typeof scope.querySelectorAll === 'function') {
    var found = scope.querySelectorAll('details');
    for (var index = 0; index < found.length; index++) {
      if (list.indexOf(found[index] as unknown as El) === -1)
        list.push(found[index] as unknown as El);
    }
  }
  return list;
}
