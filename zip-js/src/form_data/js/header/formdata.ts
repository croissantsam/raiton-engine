import type { FormControlLike, FormEntry, FormDataLike } from './types';
import { ENTRIES, FORM_BUILT, FIRING_FORM, entriesOf, invalidState, notFound } from './state';
import { appendControl, appendDirname, controlValue, submitterEntriesFor } from './controls';

function FormData(
  this: object,
  form: FormControlLike | null | undefined,
  submitter: FormControlLike | null | undefined,
) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'FormData': use 'new'");
  }
  if (
    arguments.length > 0 &&
    form !== undefined &&
    (form === null || (typeof form !== 'object' && typeof form !== 'function'))
  ) {
    throw new TypeError("Failed to construct 'FormData': the form is not an element");
  }
  if (form !== undefined && form !== null && FIRING_FORM.has(form)) {
    throw invalidState("Failed to construct 'FormData': a formdata event is already running");
  }
  var encoding = arguments.length > 2 && typeof arguments[2] === 'string' ? arguments[2] : 'UTF-8';
  var entries: FormEntry[] = [];
  var controls: FormControlLike[] = [];
  if (form !== undefined && form !== null) {
    // `form.elements` also holds a control outside the form that names it
    // through its `form` attribute, which a descendant query misses.
    var found: ArrayLike<FormControlLike> | null | undefined =
      form.elements !== undefined && form.elements !== null
        ? form.elements
        : typeof form.querySelectorAll === 'function'
          ? form.querySelectorAll('input, select, textarea, button')
          : null;
    if (found !== null && found !== undefined) {
      for (var index = 0; index < found.length; index++) {
        var foundControl = found[index]!;
        var tag = String(
          foundControl.nodeName === undefined ? '' : foundControl.nodeName,
        ).toUpperCase();
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') {
          controls.push(foundControl);
        }
      }
    }
  }
  var submitterEntries: FormEntry[] | null = null;
  if (submitter !== undefined && submitter !== null) {
    var owner = submitter.form;
    var owned: boolean | undefined;
    if (owner === undefined || owner === null) {
      // A submit button that names the form from outside it owns it too.
      var named =
        typeof submitter.getAttribute === 'function' ? submitter.getAttribute('form') : null;
      if (typeof named === 'string' && form !== undefined && form !== null) {
        owned =
          form.id === named ||
          (typeof form.getAttribute === 'function' && form.getAttribute('id') === named);
      } else {
        owned =
          form !== undefined &&
          form !== null &&
          typeof form.contains === 'function' &&
          form.contains(submitter);
      }
    } else {
      owned = owner === form;
    }
    if (owned !== true) {
      throw notFound("Failed to construct 'FormData': the submitter is not owned by the form");
    }
    var kind = String(
      submitter.type === undefined || submitter.type === null ? '' : submitter.type,
    ).toLowerCase();
    // A `button` with no type attribute is a submit button.
    if (
      kind === '' &&
      typeof submitter.nodeName === 'string' &&
      submitter.nodeName.toLowerCase() === 'button'
    ) {
      kind = 'submit';
    }
    if (kind !== 'submit' && kind !== 'image') {
      throw new TypeError("Failed to construct 'FormData': the submitter is not a submit button");
    }
    submitterEntries = submitterEntriesFor(submitter);
  }
  for (var index = 0; index < controls.length; index++) {
    if (submitterEntries !== null && submitterEntries.length > 0 && controls[index] === submitter) {
      for (var position = 0; position < submitterEntries.length; position++) {
        entries.push(submitterEntries[position]!);
      }
      if (submitterEntries[0]![0] === String(submitter!.name)) {
        appendDirname(entries, submitter!, 'submit', controlValue(submitter!));
      }
      submitterEntries = null;
    }
    appendControl(entries, controls[index]!, form, encoding);
  }
  // A button that names the form from outside it comes before the controls.
  if (submitterEntries !== null && submitterEntries.length > 0) {
    for (var before = submitterEntries.length - 1; before >= 0; before--) {
      entries.unshift(submitterEntries[before]!);
    }
    if (submitterEntries[0]![0] === String(submitter!.name)) {
      appendDirname(entries, submitter!, 'submit', controlValue(submitter!));
    }
  }
  ENTRIES.set(this, entries);
  if (form !== undefined && form !== null) {
    FORM_BUILT.add(this);
    // The event gets a FormData of its own that starts with these entries.
    // Entries a listener adds during the event join the constructed data;
    // the event object and the constructed object stay different, so a later
    // change to the event object does not change the constructed data.
    var eventData = copyOf(entries);
    fireFormData(form, eventData);
    var collected = entriesOf(eventData);
    var finished: FormEntry[] = [];
    for (var index = 0; index < collected.length; index++) {
      var collectedEntry = collected[index]!;
      finished.push([collectedEntry[0], collectedEntry[1]]);
    }
    ENTRIES.set(this, finished);
  }
}

// A FormData that shares the entries of `entries` as a copy of each pair.
function copyOf(entries: FormEntry[]): FormDataLike {
  var copy = Object.create(FormData.prototype) as FormDataLike;
  var list: FormEntry[] = [];
  for (var index = 0; index < entries.length; index++) {
    var entry = entries[index]!;
    list.push([entry[0], entry[1]]);
  }
  ENTRIES.set(copy, list);
  return copy;
}

// The `formdata` event. `FormDataEvent` and `Event` are installed after this
// module, so the call reads them when a page constructs the data.
function fireFormData(form: FormControlLike, data: FormDataLike): void {
  if (typeof globalThis.FormDataEvent !== 'function' || typeof form.dispatchEvent !== 'function') {
    return;
  }
  FIRING_FORM.add(form);
  try {
    form.dispatchEvent!(
      new (globalThis.FormDataEvent as unknown as new (type: string, init: unknown) => unknown)(
        'formdata',
        {
          formData: data,
          bubbles: true,
          cancelable: false,
        },
      ),
    );
  } finally {
    FIRING_FORM.delete(form);
  }
}

// The submission algorithm. A submission builds the entry list, then sends
// it to the address of the form. The engine has no navigation for `_self`
// yet, so the realm does what it can: a GET submission with a frame target
// navigates that frame through the host loader, and one with `_blank` asks
// the host for a window. A POST body, and a navigation of the page itself,
// wait for the host.

export { FormData };
