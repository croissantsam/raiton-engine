// Side-effect installation of the DOM interface helpers, part 3.
// index.ts imports the parts in order, so each patch runs in source order.
import { host as zipHost } from 'zip:host';
import { plainGet, plainHas } from './core-types';
import { imageNaturalSize } from '../../../shared/image-natural-size';
import {
  AUTOCOMPLETE_TOKENS,
  AUTOCOMPLETE_WORDS,
  DISABLEABLE,
  FILE_LISTS,
  FileList,
  LISTED_FORM,
  VALUES,
  asciiLower,
  fileListIndex,
} from './tables-data';
import { SELECTED_OPTIONS, toUnsignedLong, trustedEvent } from './form-state';
import type { El } from './focus-inert';
import { elementById, inputType, isCustomFormAssociated } from './focus-inert';
import { define } from './interfaces-core';
import { formOwner, getter, resolvedReferenceTarget, setter } from './focus-helpers';
import { labeledControl } from './links-activation';
import { formAbsolute, formAttribute, formDocumentUrl } from './forms-submit';
import {
  autocompleteOf,
  colorSpaceOf,
  controlValue,
  fileListItem,
  formActionControl,
  formEncoding,
  formProperty,
  formText,
  isInput,
  isTextControl,
  optionValue,
  storeValue,
} from './form-controls';
import {
  optionElements,
  selectValue,
  selectedOptionsFor,
  setSelectLength,
  setSelectValue,
} from './select-tables';
import { optionsCollection, outputText, outputValueSet, selectHook } from './select-output';
import { resetControls } from './validation-validity';
import { requestSubmit } from './validity-details';
import { windowState } from '../../../shared/window-state';

getter(Element.prototype, 'colorSpace', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'input') {
    return undefined;
  }
  return colorSpaceOf(this);
});

setter(Element.prototype, 'colorSpace', function (value) {
  if (this === null || typeof this !== 'object' || this.localName !== 'input') return;
  this.setAttribute('colorspace', String(value));
});

getter(Element.prototype, 'disabled', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (
    (DISABLEABLE as Record<string, boolean>)[this.localName] !== true &&
    !isCustomFormAssociated(this)
  )
    return undefined;
  return plainHas(this, 'disabled');
});

setter(Element.prototype, 'disabled', function (value) {
  if (this === null || typeof this !== 'object') return;
  if (
    (DISABLEABLE as Record<string, boolean>)[this.localName] !== true &&
    !isCustomFormAssociated(this)
  )
    return;
  if (value) this.setAttribute('disabled', '');
  else this.removeAttribute('disabled');
});

// `draggable` reads its keyword, then falls back to the element default:
// an `img` and a link with `href` are draggable, other elements are not.
getter(Element.prototype, 'draggable', function () {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
    return undefined;
  }
  var value = plainGet(this, 'draggable');
  if (value !== null) {
    var lowered = asciiLower(value! as unknown as string);
    if (lowered === 'true') return true;
    if (lowered === 'false') return false;
  }
  if (this.localName === 'img') return true;
  if (this.localName === 'a' && plainHas(this, 'href')) return true;
  return false;
});

setter(Element.prototype, 'draggable', function (value) {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
  this.setAttribute('draggable', value ? 'true' : 'false');
});

getter(Element.prototype, 'open', function () {
  if (this.localName !== 'details') return undefined;
  return plainHas(this, 'open');
});

setter(Element.prototype, 'open', function (value) {
  if (this.localName !== 'details') return;
  if (value) this.setAttribute('open', '');
  else this.removeAttribute('open');
});

// The form methods. A parsed element keeps `Element.prototype`, so they live
// there and check the tag. `submit()` runs the submission algorithm of the
// form-data module, and `requestSubmit()` also runs the `submit` event,
// which may cancel the submission. A click on a submit button does the same:
// a trusted `submit` event, then the submission when nothing cancels it.
define(Element.prototype, 'submit', function submit() {
  if (this.localName !== 'form') {
    throw new TypeError('Illegal invocation');
  }
  zipHost.__zipFormSubmit(this);
});

Object.defineProperty(requestSubmit, 'length', { value: 0, configurable: true });

define(Element.prototype, 'requestSubmit', requestSubmit);

define(Element.prototype, 'reset', function reset() {
  if (this.localName !== 'form') {
    throw new TypeError('Illegal invocation');
  }
  var event = trustedEvent('reset', { bubbles: true, cancelable: true });
  if (this.dispatchEvent(event as unknown as Event)) resetControls(this);
});

getter(Element.prototype, 'form', function () {
  if (this.localName === 'label') {
    var control = labeledControl(this);
    if (control === null || control === undefined) return null;
    var owner = (control as unknown as El).form;
    return owner === undefined ? null : owner;
  }
  if (this.localName === 'legend') {
    var parent = this.parentNode;
    if (parent === null || parent === undefined || parent.localName !== 'fieldset') {
      return null;
    }
    return formOwner(parent);
  }
  if (this.localName === 'option') {
    var node = this.parentNode;
    var seenOptgroup = false;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      var tag = String(node.localName || '').toLowerCase();
      if (tag === 'select') return formOwner(node);
      if (tag === 'option' || tag === 'hr' || tag === 'datalist' || tag === 'selectedcontent')
        return null;
      if (tag === 'optgroup') {
        if (seenOptgroup) return null;
        seenOptgroup = true;
      }
      node = node.parentNode;
    }
    return null;
  }
  if ((LISTED_FORM as Record<string, boolean>)[this.localName] !== true) {
    var formAttr = plainGet(this, 'form');
    if (formAttr === null || formAttr === '') return null;
    var formRoot = (this.getRootNode === undefined
      ? this.ownerDocument
      : this.getRootNode()) as unknown as El | null;
    if (formRoot === null || formRoot === undefined) return null;
    var formNamed = elementById(formRoot, String(formAttr));
    if (formNamed === null || formNamed === undefined) return null;
    var formTarget = resolvedReferenceTarget(formNamed as El);
    if (
      formTarget !== null &&
      formTarget !== undefined &&
      formTarget.localName === 'form'
    ) {
      return formNamed as El;
    }
    return null;
  }
  var listedOwner = formOwner(this);
  if (listedOwner === null || listedOwner === undefined) return null;
  var rawForm = plainGet(this, 'form');
  if (rawForm !== null && rawForm !== '') {
    var ownerRoot = (this.getRootNode === undefined
      ? this.ownerDocument
      : this.getRootNode()) as unknown as El | null;
    if (ownerRoot !== null && ownerRoot !== undefined) {
      var rawNamed = elementById(ownerRoot, String(rawForm));
      if (rawNamed !== null && rawNamed !== undefined && rawNamed !== listedOwner) {
        return rawNamed as El;
      }
    }
  }
  return listedOwner;
});

getter(Element.prototype, 'control', function () {
  if (this === null || typeof this !== 'object') return undefined;
  var raw = plainGet(this, 'for');
  if (raw === null) {
    if (this.localName !== 'label') return null;
    return labeledControl(this);
  }
  if (raw === '') return null;
  var root = (this.getRootNode === undefined
    ? this.ownerDocument
    : this.getRootNode()) as unknown as El | null;
  if (root === null || root === undefined) return null;
  var named = elementById(root, String(raw));
  if (named === null || named === undefined) return null;
  var resolved = resolvedReferenceTarget(named as El);
  if (resolved === null || resolved === undefined) return null;
  var tag = resolved.localName;
  var isLabelable =
    tag === 'button' ||
    tag === 'input' ||
    tag === 'meter' ||
    tag === 'output' ||
    tag === 'progress' ||
    tag === 'select' ||
    tag === 'textarea';
  if (!isLabelable) return null;
  if (tag === 'input' && inputType(resolved as El) === 'hidden') return null;
  return named as El;
});

formProperty(
  'target',
  function (form: El) {
    return formText(form, 'target');
  },
  function (form: El, value: unknown) {
    form.setAttribute('target', String(value));
  },
);

// `name` stays the property of an element above: a form, an input and a
// button all reflect it, and a second definition here would take the write
// of an `input` and do nothing.

formProperty(
  'action',
  function (form: El) {
    var value = formAttribute(form, 'action');
    if (value === null || value === '') return formDocumentUrl(form);
    return formAbsolute(form, value);
  },
  function (form: El, value: unknown) {
    form.setAttribute('action', String(value));
  },
);

getter(Element.prototype, 'formAction', function () {
  if (!formActionControl(this)) return undefined;
  var value = formAttribute(this, 'formaction');
  if (value === null || value === '') return formDocumentUrl(this);
  return formAbsolute(this, value);
});

setter(Element.prototype, 'formAction', function (value) {
  if (!formActionControl(this)) return;
  this.setAttribute('formaction', String(value));
});

formProperty(
  'method',
  function (form: El) {
    var value = formAttribute(form, 'method');
    if (value === null) return 'get';
    var lower = value.toLowerCase();
    if (lower === 'post' || lower === 'dialog') return lower;
    return 'get';
  },
  function (form: El, value: unknown) {
    form.setAttribute('method', String(value));
  },
);

formProperty('enctype', formEncoding, function (form: El, value: unknown) {
  form.setAttribute('enctype', String(value));
});

formProperty('encoding', formEncoding, function (form: El, value: unknown) {
  form.setAttribute('enctype', String(value));
});

getter(Element.prototype, 'autocomplete', function () {
  if (this === null || typeof this !== 'object') return undefined;
  var tag = this.localName;
  if (tag !== 'form' && tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
    return undefined;
  }
  return autocompleteOf(this);
});

setter(Element.prototype, 'autocomplete', function (value) {
  if (this === null || typeof this !== 'object') return;
  var tag = this.localName;
  if (tag !== 'form' && tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
    return;
  }
  this.setAttribute('autocomplete', String(value));
});

Object.defineProperty(FileList.prototype, Symbol.toStringTag, {
  value: 'FileList',
  configurable: true,
});

Object.defineProperty(FileList.prototype, 'length', {
  get: function () {
    return fileListItem(this).length;
  },
  enumerable: true,
  configurable: true,
});

define(FileList.prototype, 'item', function item(index: number) {
  var items = fileListItem(this as unknown as El[]);
  var number = toUnsignedLong(index);
  return number < items.length ? items[number] : null;
});

Object.defineProperty(FileList.prototype, Symbol.iterator, {
  value: function () {
    var items = fileListItem(this);
    var index = 0;
    var iterator = {
      next: function () {
        if (index < items.length) {
          var value = items[index];
          index += 1;
          return { value: value, done: false };
        }
        return { value: undefined, done: true };
      },
    };
    (iterator as unknown as Record<symbol, unknown>)[Symbol.iterator] = function () {
      return iterator;
    };
    return iterator;
  },
  writable: true,
  configurable: true,
});

zipHost.__zipFileListItems = function (value: object): unknown[] | null {
  var items = FILE_LISTS.get(value);
  return items === undefined ? null : items;
} as unknown as (...args: unknown[]) => unknown;
zipHost.__zipMakeFileList = function (
  files: { length: number; [index: number]: unknown } | null | undefined,
) {
  var items: unknown[] = [];
  if (files !== null && files !== undefined) {
    for (var index = 0; index < files.length; index += 1) items.push(files[index]);
  }
  var target = Object.create(FileList.prototype);
  var proxy = new Proxy(target, {
    get: function (object, key, receiver) {
      if (key === 'length') return items.length;
      if (key === 'item') return FileList.prototype.item;
      if (key === Symbol.iterator) return FileList.prototype[Symbol.iterator];
      if (fileListIndex(key as unknown as string)) {
        var at = Number(key);
        return at < items.length ? items[at] : undefined;
      }
      return Reflect.get(object, key, receiver);
    },
    has: function (object, key) {
      if (key === 'length' || key === 'item' || key === Symbol.iterator) return true;
      if (fileListIndex(key as unknown as string)) return Number(key) < items.length;
      return Reflect.has(object, key);
    },
    ownKeys: function (object: object): (string | symbol)[] {
      var keys: (string | symbol)[] = [];
      for (var index = 0; index < items.length; index += 1) keys.push(String(index));
      var extra = Reflect.ownKeys(object);
      for (var at = 0; at < extra.length; at += 1) {
        if (keys.indexOf(extra[at]!) === -1) keys.push(extra[at]!);
      }
      return keys;
    },
    getOwnPropertyDescriptor: function (object, key) {
      if (fileListIndex(key as unknown as string)) {
        var at = Number(key);
        if (at >= items.length) return undefined;
        return { value: items[at], writable: false, enumerable: true, configurable: true };
      }
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
  });
  FILE_LISTS.set(proxy, items);
  return proxy;
} as unknown as (...args: unknown[]) => unknown;

(globalThis as unknown as { FileList: unknown }).FileList = FileList;

getter(Element.prototype, 'value', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (isTextControl(this)) return controlValue(this);
  if (this.localName === 'select') return selectValue(this);
  if (this.localName === 'option') return optionValue(this);
  if (this.localName === 'output') return outputText(this);
  return undefined;
});

setter(Element.prototype, 'value', function (value) {
  if (this === null || typeof this !== 'object') return;
  var text = value === null ? '' : String(value);
  if (isTextControl(this)) {
    var valueKind = isInput(this) ? inputType(this) : '';
    if (valueKind === 'radio' || valueKind === 'checkbox') {
      this.setAttribute('value', text);
      VALUES.delete(this);
    } else {
      storeValue(this, text);
    }
  } else if (this.localName === 'select') setSelectValue(this, text);
  else if (this.localName === 'option') this.setAttribute('value', text);
  else if (this.localName === 'output') outputValueSet(this, text);
});

zipHost.__zipSelectIndexedGet = function (select: El, key: string) {
  return selectHook(select, key, false, false);
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipSelectHasIndexed = function (select: El, key: string) {
  return selectHook(select, key, false, true);
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipSelectIndexedDescriptor = function (select: El, key: string) {
  if (selectHook(select, key, false, true) !== true) return undefined;
  return {
    value: selectHook(select, key, false, false),
    writable: true,
    enumerable: true,
    configurable: true,
  };
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipSelectSetIndexed = function (select: El, key: string, value: unknown) {
  try {
    var collection = optionsCollection(select);
    (collection as unknown as Record<string, unknown>)[key] = value;
    return true;
  } catch (error) {
    return false;
  }
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipSelectIndexedKeys = function (select: El) {
  var options = optionElements(select);
  var keys = [];
  for (var index = 0; index < options.length; index++) {
    keys.push(index);
  }
  return keys;
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipSelectNamedGet = function (select: El, key: string) {
  return selectHook(select, key, true, false);
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipSelectHasNamed = function (select: El, key: string) {
  return selectHook(select, key, true, true);
} as unknown as (...args: unknown[]) => unknown;

getter(Element.prototype, 'options', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (this.localName === 'select') return optionsCollection(this);
  if (this.localName === 'datalist' && typeof zipHost.__zipDatalistOptions === 'function') {
    return zipHost.__zipDatalistOptions(this);
  }
  return undefined;
});

getter(Element.prototype, 'length', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (this.localName === 'select') return optionElements(this).length;
  if (this.localName === 'form') {
    return typeof zipHost.__zipFormLength === 'function' ? zipHost.__zipFormLength(this) : 0;
  }
  return undefined;
});

setter(Element.prototype, 'length', function (value) {
  if (this === null || typeof this !== 'object' || this.localName !== 'select') return;
  setSelectLength(this, value as unknown as number);
});

getter(Element.prototype, 'selectedOptions', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'select') {
    return undefined;
  }
  var select = this;
  var cached = SELECTED_OPTIONS.get(select);
  if (cached !== undefined) return cached;
  var collection =
    typeof zipHost.__zipLiveCollection === 'function'
      ? zipHost.__zipLiveCollection(function () {
          return selectedOptionsFor(select);
        })
      : selectedOptionsFor(select);
  if (typeof zipHost.__zipLiveCollection === 'function') {
    SELECTED_OPTIONS.set(select, collection);
  }
  return collection;
});

getter(Element.prototype, 'complete', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'img') {
    return undefined;
  }
  var imageComplete = windowState(globalThis)['imageComplete'];
  return typeof imageComplete === 'function'
    ? (imageComplete as (image: unknown) => unknown)(this)
    : true;
});

getter(Element.prototype, 'currentSrc', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'img') {
    return undefined;
  }
  return typeof zipHost.__zipImageCurrentSrc === 'function'
    ? zipHost.__zipImageCurrentSrc(this)
    : '';
});

// Reads the intrinsic size of an image element. The reader belongs to the lazy
// canvas domain, so install it on the first read.
function imageNaturalDimension(element: unknown): { width?: unknown; height?: unknown } | null {
  var size = imageNaturalSize(element) as { width?: unknown; height?: unknown } | null;
  if (size === null) {
    var trigger = (zipHost as unknown as { __zipCanvasLazy?: () => void }).__zipCanvasLazy;
    if (typeof trigger === 'function') {
      trigger();
      size = imageNaturalSize(element) as { width?: unknown; height?: unknown } | null;
    }
  }
  return size;
}

getter(Element.prototype, 'naturalWidth', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'img') {
    return undefined;
  }
  var size = imageNaturalDimension(this);
  return size !== null && size !== undefined && typeof size.width === 'number' ? size.width : 0;
});

getter(Element.prototype, 'naturalHeight', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'img') {
    return undefined;
  }
  var size = imageNaturalDimension(this);
  return size !== null && size !== undefined && typeof size.height === 'number' ? size.height : 0;
});

// Waits for an `img` element to finish loading and decoding. A loaded image
// resolves at once; a broken one rejects.
define(Element.prototype, 'decode', function decode(this: unknown) {
  var element = this as {
    localName?: string;
    addEventListener?: unknown;
    removeEventListener?: unknown;
  } | null;
  if (element === null || typeof element !== 'object' || element.localName !== 'img') {
    return Promise.reject(
      new TypeError("Failed to execute 'decode' on 'HTMLImageElement': Illegal invocation"),
    );
  }
  var imageComplete = windowState(globalThis)['imageComplete'];
  var complete =
    typeof imageComplete === 'function'
      ? (imageComplete as (image: unknown) => unknown)(element)
      : true;
  if (complete === true) {
    var size = imageNaturalDimension(element);
    if (size !== null && size !== undefined && typeof size.width === 'number' && size.width > 0) {
      return Promise.resolve(undefined);
    }
    return Promise.reject(new Error('The source image could not be decoded.'));
  }
  return new Promise(function (resolve, reject) {
    var target = element as {
      addEventListener: (type: string, handler: () => void) => void;
      removeEventListener: (type: string, handler: () => void) => void;
    };
    function cleanup(): void {
      target.removeEventListener('load', onLoad);
      target.removeEventListener('error', onError);
    }
    function onLoad(): void {
      cleanup();
      resolve(undefined);
    }
    function onError(): void {
      cleanup();
      reject(new Error('The source image could not be decoded.'));
    }
    target.addEventListener('load', onLoad);
    target.addEventListener('error', onError);
  });
});
