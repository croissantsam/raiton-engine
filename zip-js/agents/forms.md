# Forms, controls and FormData — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `label.control` is the control the label names, and `label.form` answers its
  form owner. `legend.form` answers the owner of the fieldset that holds it,
  and `option.form` answers the owner of its select. `form.reset()` fires a
  trusted, bubbling, cancelable `reset` event in the realm of the form, then
  puts the text controls, the checkedness, the file list and the selectedness
  of its options back to their defaults. `select.options` is the list of its
  options, `option.selected` and `defaultSelected` reflect `selected`, and
  `select.selectedIndex` answers the first selected option or -1.
  `document.forms` is the live collection of the forms of the document, and
  `formAction` reflects `formaction` on a button or an input, with the address
  of the document when the attribute is absent or empty.
- `new FormData(form)` builds the entry list and fires `formdata` at the form
  with a different `FormData` that starts with those entries. Entries a
  listener adds during the event join the constructed `FormData`; changes to
  the event object after the event do not. Building another `FormData` for the
  same form inside its `formdata` event throws `InvalidStateError`.
  `form.submit()` builds the list, fires `formdata` and submits a `GET`: a
  target that names a frame navigates that frame, and `_blank` asks
  `window.open`. A `POST`, and a target of `_self`, `_parent`, `_top` or none,
  go to `WindowHost::submit_form` with an absolute URL, the method, the target,
  the encoding and the urlencoded entry list; a host that takes the call stops
  the realm, and a realm with no host falls back to the frame it can navigate.
  `form.requestSubmit(submitter)` checks that the
  submitter is a
  submit button of that form, fires a cancelable bubbling `submit` event that
  carries `submitter`, then submits when the event is not canceled. Both
  methods live on `Element.prototype` and check the tag, because a parsed form
  keeps `Element.prototype`.
- `Element.prototype.click()` dispatches a bubbling, cancelable, composed
  `click` and runs the activation behavior of the nearest element on the path
  that has one: a checkbox or radio takes its checkedness before the listeners
  and fires `input` and `change` after them, a submit button submits through
  its form owner, and a disabled control does nothing. The finish step reads
  the activation behavior again after the listeners run, because a listener
  can change it (an input whose `type` becomes `submit`). It lives on
  `Element.prototype` because a parsed element keeps that prototype. A click
  on a picker input (`color`, `date`, `datetime-local`, `file`, `month`, `time`,
  `week`) consumes transient user activation, as `showPicker()` does. That
  method throws `InvalidStateError` when the input is disconnected or not
  mutable (disabled, or readonly on a type whose `readonly` applies), and
  `NotAllowedError` without transient activation; on success it consumes the
  activation and leaves the focus alone. Zip has no picker UI.
- A color input reads and formats values through the canvas color bundle,
  which the sanitizer installs on demand with `__zipCanvasLazy()`. An email
  value turns a non-ASCII domain into its ASCII form through the URL parser.
- An email or number control keeps the raw editing text the user typed
  (`EDIT_TEXT`) apart from its sanitized value, and its internal caret and
  selection (`CONTROL_SELECTIONS`) apart from the selection accessors, which
  stay null. A number key that breaks the number grammar is rejected and leaves
  the text and caret alone. The engine input module (`src/input.ts`) calls
  `userInputKey` for these two types, and `getSelection().toString()` reads the
  focused control's selected editing text through `__zipControlSelectionText`.

- `FormData` is an ordered entry list. A `Blob` in an entry is a `File`
  named `blob`, or the filename the author gave, and a form-built `FormData`
  refuses a filename. A name and a string value are `USVString`s. A constructor
  takes a form and a submitter: a submitter the form does not own throws
  `NotFoundError`, one that is not a submit or image button throws `TypeError`,
  and its entry sits at its place in tree order, or first when the button names
  the form from outside it. The `formdata` event carries its own object for the
  entries.

- `valueAsNumber` reads a `number` or `range` value as its number, a `date`, `week`, `time` or `datetime-local` value as milliseconds, and a `month` value as months since 1970; an empty or invalid value gives `NaN`. Its setter writes the canonical text of that number, clears the value for `NaN`, and throws `TypeError` for an infinite number. `valueAsDate` answers a `Date` for `date`, `month`, `week` and `time`, `null` for `datetime-local`, and its setter throws `InvalidStateError` for any other type and `TypeError` for a value that is not a `Date`; `null` clears the value. `stepUp(n)` and `stepDown(n)` share one algorithm: a type that cannot step, or `step="any"`, throws `InvalidStateError`; an empty value starts at zero, a value below the minimum stays put, an unaligned value first moves to the nearest aligned value in the direction of the step, and the result clamps to the maximum or the minimum. `step` reflects its attribute, and an empty, negative or unparsable step falls back to the default of the type.
- `input.dirName` and `textarea.dirName` reflect `dirname`, and a form-built
  `FormData` adds the `dirname` entry of a control that applies it. A form
  reset also puts an `output` back to its `defaultValue`, selects the first
  option of a single select that has no selection, and resets the checkedness,
  the file list, the text values and the option selection.

- Checkable menu items (`menuitemcheckbox`, `menuitemradio`) keep their
  checkedness in `menu-items.ts`: `checked`, `defaultChecked`, `:checked`,
  `:default`, radio exclusivity inside the nearest fieldset/menu container,
  the queued `checked` event, and dismissal of the open menu on activation.
  A `menulist` is a popover with an implicit auto state.
