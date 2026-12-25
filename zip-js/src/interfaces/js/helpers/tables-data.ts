// tables-data module of the DOM interface helpers.

import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
export var INPUT_TYPES = {
  hidden: true,
  text: true,
  search: true,
  tel: true,
  url: true,
  email: true,
  password: true,
  date: true,
  month: true,
  week: true,
  time: true,
  'datetime-local': true,
  number: true,
  range: true,
  color: true,
  checkbox: true,
  radio: true,
  file: true,
  submit: true,
  image: true,
  reset: true,
  button: true,
};

export function asciiLower(text: string) {
  return String(text).replace(/[A-Z]/g, function (character) {
    return String.fromCharCode(character.charCodeAt(0) + 32);
  });
}

// The elements a `label` can name, and the control it labels: the `for`
// attribute names one by id, and the first labelable descendant is the
// default.
export var LABELABLE = {
  button: true,
  input: true,
  meter: true,
  output: true,
  progress: true,
  select: true,
  textarea: true,
};

// Interactive content does not forward from its label: a click on a button
// inside a label leaves the label alone.
export var INTERACTIVE = {
  a: true,
  audio: true,
  button: true,
  details: true,
  embed: true,
  iframe: true,
  img: true,
  input: true,
  label: true,
  object: true,
  select: true,
  textarea: true,
  video: true,
};

// The `labels` NodeList of a control is the same object for its whole life:
// it stays in the map while the control is a hidden input.
export var LABEL_LISTS = new WeakMap();

// `href` of a link is its attribute resolved against the base URL of the
// document (HTML standard). A parsed element keeps `Element.prototype`, so the
// accessors live there and check the tag, as `form` and `checked` do.
export var SVG_HREF = new WeakMap();

// The engine does not navigate, so a link with a fragment only changes the
// hash of the realm, and `hashchange` follows as a task. The host gives the
// page its `location` object; the hash is the part that changes here.
export var HASH = '';

export function documentURL() {
  var page = globalThis.document;
  if (page === null || page === undefined) return '';
  var url = page.URL;
  return url === null || url === undefined ? '' : String(url);
}

export function locationObject() {
  var location = globalThis.location;
  return location !== null && typeof location === 'object' ? location : null;
}

export function baseURL() {
  var document_ = globalThis.document;
  if (
    document_ !== null &&
    document_ !== undefined &&
    typeof document_.baseURI === 'string' &&
    document_.baseURI !== ''
  ) {
    var base = document_.baseURI;
    var hashAt = base.indexOf('#');
    return hashAt < 0 ? base : base.slice(0, hashAt);
  }
  var location = locationObject();
  var href = location !== null && location.href ? String(location.href) : documentURL();
  var index = href.indexOf('#');
  return index < 0 ? href : href.slice(0, index);
}

export function currentHash() {
  var location = locationObject();
  if (location !== null && typeof location.hash === 'string') return location.hash;
  return HASH;
}

export function setHash(value: unknown) {
  var text = value === null || value === undefined ? '' : String(value);
  if (text !== '' && text.charAt(0) !== '#') text = '#' + text;
  if (text === '#') text = '';
  if (text === currentHash()) return;
  var oldURL = baseURL() + currentHash();
  var location = locationObject();
  if (location !== null) {
    try {
      location.hash = text;
    } catch (error) {
      HASH = text;
    }
  } else {
    HASH = text;
  }
  var newURL = baseURL() + currentHash();
  if (typeof globalThis.setTimeout !== 'function') return;
  globalThis.setTimeout(function () {
    var event = new ((zipHost.__zipEventClass || globalThis.Event) as unknown as new (
      type: string,
      init: { bubbles: boolean; cancelable: boolean },
    ) => Event)('hashchange', {
      bubbles: false,
      cancelable: false,
    });
    Object.defineProperty(event, 'oldURL', { value: oldURL, configurable: true });
    Object.defineProperty(event, 'newURL', { value: newURL, configurable: true });
    globalThis.dispatchEvent(event);
  }, 0);
}

// Sends one POST `PING` request for each URL of an anchor's `ping` list and
// records a resource timing entry of type `ping` when the request settles.
export function sendPings(value: unknown, linkTarget?: string) {
  if (typeof globalThis.fetch !== 'function') return;
  var urls = String(value).split(/[\t\n\f\r ]+/);
  for (var index = 0; index < urls.length; index += 1) {
    var raw = urls[index];
    if (raw === '') continue;
    var resolved = null;
    try {
      resolved = typeof URL === 'function' ? new URL(raw!, baseURL()).href : raw;
    } catch (error) {
      continue;
    }
    (function (target) {
      var started = typeof Date.now === 'function' ? Date.now() : 0;
      function record() {
        var reportTiming = windowState(globalThis)['reportResourceTiming'];
        if (typeof reportTiming !== 'function') return;
        var now = typeof Date.now === 'function' ? Date.now() : started;
        var duration = now - started;
        if (!(duration >= 0)) duration = 0;
        try {
          (reportTiming as (...args: unknown[]) => unknown)(target, 'ping', duration);
        } catch (error) {}
      }
      try {
        var pingHeaders: Record<string, string> = { 'Content-Type': 'text/ping' };
        if (typeof linkTarget === 'string' && linkTarget !== '') {
          pingHeaders['Ping-To'] = linkTarget;
        }
        pingHeaders['Ping-From'] = baseURL();
        globalThis
          .fetch(target!, {
            method: 'POST',
            mode: 'no-cors',
            credentials: 'include',
            body: 'PING',
            headers: pingHeaders,
            keepalive: true,
            __zipPing: true,
          } as RequestInit)
          .then(record, record);
      } catch (error) {
        record();
      }
    })(resolved);
  }
}

// `Option` builds an option element, as the HTML standard says, so a test
// can fill a select before the validation API runs.
export function Option(text: string, value: unknown, defaultSelected: boolean, selected: boolean) {
  var document = globalThis.document;
  if (document === null || document === undefined) {
    throw new TypeError('Option needs a document');
  }
  var option = document.createElement('option');
  if (arguments.length > 0) {
    option.textContent = text === null || text === undefined ? '' : String(text);
  }
  if (arguments.length > 1) option.setAttribute('value', String(value));
  if (arguments.length > 2 && defaultSelected) option.setAttribute('selected', '');
  if (arguments.length > 3 && selected) option.setAttribute('selected', '');
  return option;
}

export var previousRemove = Element.prototype.remove;

// `disabled` belongs to several form controls. A parsed element keeps
// `Element.prototype`, so the accessor also lives there, guarded by the tag.
export var DISABLEABLE = {
  button: true,
  fieldset: true,
  input: true,
  menuitem: true,
  menuitemcheckbox: true,
  menuitemradio: true,
  optgroup: true,
  option: true,
  select: true,
  textarea: true,
};

// A form runs one submission at a time. The flag stays set while the submit
// event and the constraint validation run, so a listener cannot start a
// second submission or validation of the same form.
export var SUBMITTING = new WeakSet();

// A listed form element reads the form it belongs to, and the answer follows
// a move. The getter sits on `Element.prototype` because a parsed element
// keeps that prototype, as `focus` and `click` do. An element that is not a
// listed form element has no `form` property at all.
export var LISTED_FORM = {
  button: true,
  fieldset: true,
  input: true,
  object: true,
  output: true,
  select: true,
  textarea: true,
};

export var AUTOCOMPLETE_TOKENS: Record<string, boolean> = {};

export var AUTOCOMPLETE_WORDS = [
  'name',
  'honorific-prefix',
  'given-name',
  'additional-name',
  'family-name',
  'honorific-suffix',
  'nickname',
  'username',
  'new-password',
  'current-password',
  'one-time-code',
  'organization-title',
  'organization',
  'street-address',
  'address-line1',
  'address-line2',
  'address-line3',
  'address-level4',
  'address-level3',
  'address-level2',
  'address-level1',
  'country',
  'country-name',
  'postal-code',
  'cc-name',
  'cc-given-name',
  'cc-additional-name',
  'cc-family-name',
  'cc-number',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
  'cc-csc',
  'cc-type',
  'transaction-currency',
  'transaction-amount',
  'language',
  'bday',
  'bday-day',
  'bday-month',
  'bday-year',
  'sex',
  'url',
  'photo',
  'tel',
  'tel-country-code',
  'tel-national',
  'tel-area-code',
  'tel-local',
  'tel-local-prefix',
  'tel-local-suffix',
  'tel-extension',
  'email',
  'impp',
  'webauthn',
  'shipping',
  'billing',
  'home',
  'work',
  'mobile',
  'fax',
  'pager',
];

for (
  var autocompleteIndex = 0;
  autocompleteIndex < AUTOCOMPLETE_WORDS.length;
  autocompleteIndex += 1
) {
  AUTOCOMPLETE_TOKENS[AUTOCOMPLETE_WORDS[autocompleteIndex]!] = true;
}

// The value of a text control and its selection. The state lives here in
// WeakMaps keyed by the wrapper, so no tree field carries it and a control
// keeps its selection across a move.
export var VALUES = new WeakMap();

export var SELECTIONS = new WeakMap();

// The raw text a user typed into an email or number control. Its sanitized
// value lives in VALUES, but the displayed text keeps what the user typed, so
// the value can change while the editing text stays (an email keeps its
// spaces, a number keeps "1e" on its way to "1e+1").
export var EDIT_TEXT = new WeakMap();

// The internal caret and selection of a control whose selectionStart is null
// (email, number). No DOM accessor exposes it, but the editing text needs it.
export var CONTROL_SELECTIONS = new WeakMap();

export var CUSTOM_ERRORS = new WeakMap();

export var FILES = new WeakMap();

export var FILE_LISTS = new WeakMap();

export function FileList() {
  throw new TypeError('Illegal constructor');
}

export function fileListIndex(key: string) {
  return typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key);
}

export function normalizeNewlines(text: string) {
  return String(text).replace(/\r\n?/g, '\n');
}

export function isLeapYear(year: number) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].indexOf(month) >= 0 ? 30 : 31;
}

export function parseDateString(text: string) {
  var match = /^(\d{4,})-(\d\d)-(\d\d)$/.exec(text);
  if (match === null) return null;
  var year = Number(match[1]);
  var month = Number(match[2]);
  var day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year: year, month: month, day: day };
}

export function parseMonthString(text: string) {
  var match = /^(\d{4,})-(\d\d)$/.exec(text);
  if (match === null) return null;
  var year = Number(match[1]);
  var month = Number(match[2]);
  if (year < 1 || month < 1 || month > 12) return null;
  return { year: year, month: month };
}

export function weeksInYear(year: number) {
  var januaryFirst = new Date(Date.UTC(year, 0, 1)).getUTCDay();
  if (januaryFirst === 4 || (januaryFirst === 3 && isLeapYear(year))) return 53;
  return 52;
}

export function parseWeekString(text: string) {
  var match = /^(\d{4,})-W(\d\d)$/.exec(text);
  if (match === null) return null;
  var year = Number(match[1]);
  var week = Number(match[2]);
  if (year < 1 || week < 1 || week > weeksInYear(year)) return null;
  return { year: year, week: week };
}
