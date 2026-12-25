// forms-submit module of the DOM interface helpers.
import { host as zipHost } from 'zip:host';
import { asciiLower, baseURL, currentHash, sendPings, setHash } from './tables-data';
import { trustedEvent } from './form-state';
import type { El } from './focus-inert';
import { inputType } from './focus-inert';
import { resolvedReferenceTarget } from './focus-helpers';
import { PROTOTYPES } from './interfaces-core';
import {
  checkable,
  followsLink,
  labeledControl,
  linkHref,
  pickerInput,
  resetButton,
  submitButton,
  toggles,
  useLinkAnchor,
} from './links-activation';
import { isMenuCheckable, menuItemSubmenu } from './menu-items';
import { windowState } from '../../../shared/window-state';

// The activation of a link: a `javascript:` URL runs as a script, and any
// other URL sends a navigate event to the window that owns the link or to
// the frame its `target` names.
export function followLink(element: El) {
  var linkElement = element;
  if (element.namespaceURI === 'http://www.w3.org/2000/svg' && element.localName === 'use') {
    var anchor = useLinkAnchor(element);
    if (anchor === null) return;
    linkElement = anchor as unknown as El;
  }
  var href = linkHref(linkElement);
  if (href === null) return;
  var text = String(href).replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
  var earlyTarget = '';
  if (typeof linkElement.getAttribute === 'function') {
    var earlyTargetValue = linkElement.getAttribute('target');
    if (earlyTargetValue !== null) earlyTarget = String(earlyTargetValue);
  }
  if (text.slice(0, 11).toLowerCase() === 'javascript:') {
    var source = text.slice(11);
    try {
      source = decodeURIComponent(source);
    } catch (error) {}
    var cspDocument = linkElement.ownerDocument || globalThis.document;
    if (
      cspDocument &&
      typeof zipHost.__zipCSPAllowInline === 'function' &&
      zipHost.__zipCSPAllowInline(cspDocument, 'javascript', linkElement, text, {
        element: linkElement,
        sample: text,
      }) === false
    ) {
      return;
    }
    var trusted = windowState(globalThis)['evalTrusted'];
    if (earlyTarget === '_blank') {
      if (typeof trusted === 'function') {
        var openerFunction = trusted('(function(opener){' + source + '\n})');
        if (typeof openerFunction === 'function') {
          openerFunction.call(globalThis, globalThis);
        }
      } else {
        var fallbackFunction = new Function('opener', source);
        fallbackFunction.call(globalThis, globalThis);
      }
    } else if (typeof trusted === 'function') {
      trusted(source);
    } else {
      (0, eval)(source);
    }
    return;
  }
  var resolved = null;
  try {
    resolved = new URL(text, baseURL());
  } catch (error) {
    return;
  }
  var target = resolved.href;
  if (
    target.indexOf('#') < 0 &&
    text.length > 0 &&
    text.charAt(text.length - 1) === '#' &&
    text.indexOf('#') >= 0
  ) {
    target = target + '#';
  }
  var hereDocument = baseURL() + currentHash();
  var sameFragmentNavigation =
    text.indexOf('#') >= 0 && target.split('#')[0] === hereDocument.split('#')[0];
  var download = null;
  var targetName = '';
  if (typeof linkElement.getAttribute === 'function') {
    var downloadValue = linkElement.getAttribute('download');
    if (downloadValue !== null) download = String(downloadValue);
    var targetValue = linkElement.getAttribute('target');
    if (targetValue !== null) targetName = String(targetValue);
  }
  var pingValue = null;
  if (typeof linkElement.getAttribute === 'function') {
    pingValue = linkElement.getAttribute('ping');
  }
  if (pingValue !== null && pingValue !== undefined && String(pingValue).trim() !== '') {
    sendPings(String(pingValue), target);
  }
  var sourceElement: El | null = element;
  try {
    var root = (typeof element.getRootNode === 'function'
      ? element.getRootNode()
      : null) as unknown as El;
    if (root !== null && root !== undefined && root.host !== undefined && root.host !== null) {
      sourceElement = root.host;
    }
  } catch (error) {}
  if (
    windowState(globalThis)['opaqueOrigin'] === true ||
    globalThis.origin === 'null' ||
    (globalThis.location && globalThis.location.origin === 'null')
  ) {
    sourceElement = null;
  }
  try {
    var frameElement = globalThis.frameElement;
    if (
      frameElement !== null &&
      frameElement !== undefined &&
      typeof frameElement.getAttribute === 'function'
    ) {
      var sandbox = frameElement.getAttribute('sandbox');
      var documentUrl = globalThis.document && globalThis.document.URL;
      if (
        (sandbox !== null && String(sandbox).toLowerCase().indexOf('allow-same-origin') < 0) ||
        frameElement.getAttribute('srcdoc') !== null ||
        documentUrl === 'about:blank'
      ) {
        sourceElement = null;
      }
    }
  } catch (error) {}
  var userInitiated = windowState(globalThis)['userInitiatedClick'] === true;
  if (targetName === '_blank') {
    if (typeof globalThis.open === 'function') {
      var relValue = '';
      if (typeof linkElement.getAttribute === 'function') {
        var relAttribute = linkElement.getAttribute('rel');
        if (relAttribute !== null) relValue = String(relAttribute);
      }
      (
        globalThis.open as unknown as (
          url?: string,
          targetName?: string,
          features?: string,
          rel?: string,
        ) => unknown
      )(target, '_blank', undefined, relValue);
    }
    return;
  }
  var navigationWindow: typeof globalThis | Window = globalThis;
  if (targetName === '_top' && globalThis.top) {
    navigationWindow = globalThis.top;
  } else if (targetName === '_parent' && globalThis.parent) {
    navigationWindow = globalThis.parent;
  } else if (targetName !== '' && targetName !== '_self') {
    var document_ = globalThis.document;
    if (
      document_ !== null &&
      document_ !== undefined &&
      typeof document_.querySelectorAll === 'function'
    ) {
      var frames = document_.querySelectorAll('iframe,frame');
      for (var index = 0; index < frames.length; index++) {
        var frame = frames[index];
        var name = typeof frame!.getAttribute === 'function' ? frame!.getAttribute('name') : null;
        if (
          name !== null &&
          String(name) === targetName &&
          (frame as Element & { contentWindow?: unknown }).contentWindow !== null &&
          (frame as Element & { contentWindow?: unknown }).contentWindow !== undefined
        ) {
          navigationWindow = (frame as Element & { contentWindow?: unknown })
            .contentWindow as Window;
          break;
        }
      }
    }
  }
  if (
    navigationWindow !== globalThis &&
    typeof windowState(navigationWindow)['navigationNavigate'] === 'function'
  ) {
    (
      windowState(navigationWindow)['navigationNavigate'] as (
        this: unknown,
        ...args: unknown[]
      ) => unknown
    ).call(navigationWindow, target, {
      type: 'push',
      forcePush: true,
      carryState: true,
      userInitiated: userInitiated,
      sourceElement: sourceElement,
      downloadRequest: download,
      crossDocument: !sameFragmentNavigation,
    });
    return;
  }
  var navigationNavigate = windowState(globalThis)['navigationNavigate'];
  if (typeof navigationNavigate === 'function') {
    (navigationNavigate as (...args: unknown[]) => unknown)(target, {
      type: 'push',
      forcePush: true,
      carryState: true,
      userInitiated: userInitiated,
      sourceElement: sourceElement,
      downloadRequest: download,
      crossDocument: !sameFragmentNavigation,
    });
    return;
  }
  var hashIndex = text.indexOf('#');
  if (hashIndex >= 0) {
    setHash(text.slice(hashIndex));
  }
}

// The command keywords a button can name. Any other value must start with
// `--` to be a custom command; the rest reads back as an empty string.
export var COMMAND_KEYWORDS: Record<string, boolean> = {
  'show-modal': true,
  close: true,
  'request-close': true,
  'toggle-open': true,
  'show-popover': true,
  'hide-popover': true,
  'toggle-popover': true,
  toggle: true,
  open: true,
  play: true,
  pause: true,
  'play-pause': true,
  'toggle-muted': true,
  'step-up': true,
  'step-down': true,
  'page-up': true,
  'page-down': true,
  'page-left': true,
  'page-right': true,
  'page-inline-start': true,
  'page-inline-end': true,
  'page-block-start': true,
  'page-block-end': true,
  'toggle-fullscreen': true,
  'request-fullscreen': true,
  'exit-fullscreen': true,
};

export function commandKeywordOf(element: El) {
  if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
    return '';
  }
  var raw = element.getAttribute('command');
  if (raw === null || raw === undefined) return '';
  var text = String(raw).trim();
  if (text === '') return '';
  if (text.indexOf('--') === 0) return text;
  var lower = asciiLower(text);
  return COMMAND_KEYWORDS[lower] === true ? lower : '';
}

export function isCommandButton(element: El) {
  if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
    return false;
  }
  if (element.localName !== 'button' && element.localName !== 'menuitem') return false;
  var commandFor = element.getAttribute('commandfor');
  var command = element.getAttribute('command');
  // `commandForElement` can hold an element with no id. The attribute then
  // reads as an empty string, but the button still names its target.
  var hasTarget = commandFor !== null && commandFor !== '';
  if (!hasTarget) {
    hasTarget = COMMAND_FOR_CHOSEN.get(element) !== undefined;
  }
  return hasTarget && command !== null && command !== '';
}

export function commandTarget(element: El) {
  if (typeof element.getAttribute !== 'function') return null;
  var id = element.getAttribute('commandfor');
  if (id === null || id === undefined || id === '') return null;
  var root = (typeof element.getRootNode === 'function'
    ? element.getRootNode()
    : null) as unknown as El;
  if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
    var found = root.getElementById(String(id));
    if (found !== null && found !== undefined) return found;
  }
  var document_ = element.ownerDocument;
  if (
    document_ !== null &&
    document_ !== undefined &&
    typeof document_.getElementById === 'function'
  ) {
    var fromDocument = document_.getElementById(String(id));
    if (fromDocument !== null && fromDocument !== undefined) return fromDocument;
  }
  return null;
}

// The element set through `commandForElement`. A value with an empty id keeps
// the element here, because the empty id resolves no element by itself.
export var COMMAND_FOR_CHOSEN = new WeakMap();

function treeRootOf(node: El) {
  return (typeof node.getRootNode === 'function'
    ? node.getRootNode()
    : node.ownerDocument) as unknown as El | null;
}

function shadowIncludingContains(ancestor: El, node: El) {
  var current: El | null = node;
  for (var guard = 0; guard < 256 && current !== null && current !== undefined; guard += 1) {
    if (current === ancestor) return true;
    if (current.parentNode !== null && current.parentNode !== undefined) {
      current = current.parentNode as unknown as El;
      continue;
    }
    var host = current['host'] as El | null | undefined;
    if (host === null || host === undefined) return false;
    current = host;
  }
  return false;
}

function commandForAllowed(button: El, value: El) {
  var buttonRoot = treeRootOf(button);
  var valueRoot = treeRootOf(value);
  if (buttonRoot === null || buttonRoot === undefined) return false;
  if (buttonRoot === valueRoot) return true;
  return (
    valueRoot !== null && valueRoot !== undefined && shadowIncludingContains(valueRoot, button)
  );
}

export function setCommandForElement(button: El, value: unknown) {
  if (value === null) {
    COMMAND_FOR_CHOSEN.delete(button);
    button.removeAttribute('commandfor');
    return;
  }
  if (
    value === undefined ||
    typeof value !== 'object' ||
    (value as { nodeType?: unknown }).nodeType !== 1
  ) {
    throw new TypeError('The commandForElement attribute must be an Element');
  }
  var element = value as El;
  if (commandForAllowed(button, element)) COMMAND_FOR_CHOSEN.set(button, element);
  else COMMAND_FOR_CHOSEN.delete(button);
  var id = typeof element.getAttribute === 'function' ? element.getAttribute('id') : null;
  button.setAttribute('commandfor', id === null || id === undefined ? '' : String(id));
}

// The target of a command action: the reflected element, followed through
// shadow root reference targets.
export function commandActivationTarget(button: El) {
  var target = commandForElementOf(button) as unknown as El | null;
  var resolved = resolvedReferenceTarget(target);
  return resolved === null || resolved === undefined ? null : (resolved as El);
}

export function commandForElementOf(button: El) {
  var raw = typeof button.getAttribute === 'function' ? button.getAttribute('commandfor') : null;
  var id = raw === null || raw === undefined ? '' : String(raw);
  var chosen = COMMAND_FOR_CHOSEN.get(button) as El | undefined;
  if (chosen !== undefined) {
    var chosenId = typeof chosen.getAttribute === 'function' ? chosen.getAttribute('id') : null;
    if ((chosenId === null ? '' : String(chosenId)) === id && commandForAllowed(button, chosen)) {
      return chosen;
    }
    COMMAND_FOR_CHOSEN.delete(button);
  }
  if (id === '') return null;
  return commandTarget(button) as unknown as El | null;
}

export interface ClickToken {
  target: El & { disabled?: boolean };
  kind?: string;
  before?: unknown;
  beforeIndeterminate?: unknown;
  previousChecked?: El | null;
}

export function hasActivation(element: El) {
  return (
    checkable(element) ||
    isMenuCheckable(element) ||
    (element.localName === 'menuitem' && menuItemSubmenu(element) !== null) ||
    submitButton(element) ||
    resetButton(element) ||
    toggles(element) ||
    forwardsToControl(element) ||
    followsLink(element) ||
    isCommandButton(element) ||
    hasPopoverTarget(element) ||
    pickerInput(element)
  );
}

export function forwardsToControl(element: El) {
  return element.localName === 'label' && labeledControl(element) !== null;
}

// The target itself, and its ancestors only when the event bubbles.
export function hasPopoverTarget(element: El) {
  if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
    return false;
  }
  if (element.localName !== 'button' && element.localName !== 'input') return false;
  var value = element.getAttribute('popovertarget');
  return value !== null && value !== '';
}

export function popoverTargetResolved(element: El) {
  if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
    return null;
  }
  var chosen = POPOVER_TARGET_CHOSEN.get(element) as El | undefined;
  var id = element.getAttribute('popovertarget');
  if (chosen !== undefined) {
    var chosenId = typeof chosen.getAttribute === 'function' ? chosen.getAttribute('id') : null;
    if ((chosenId === null ? '' : String(chosenId)) === (id === null ? '' : String(id)) && id !== null && id !== '') {
      var chosenResolved = resolvedReferenceTarget(chosen);
      return chosenResolved === null || chosenResolved === undefined ? null : (chosenResolved as El);
    }
    POPOVER_TARGET_CHOSEN.delete(element);
  }
  if (id === null || id === '') return null;
  var raw = commandTargetById(element, String(id));
  var resolved = resolvedReferenceTarget(raw);
  return resolved === null || resolved === undefined ? null : (resolved as El);
}

export var POPOVER_TARGET_CHOSEN = new WeakMap<object, El>();
export var INTEREST_TARGET_CHOSEN = new WeakMap<object, El>();
export var ANCHOR_TARGET_CHOSEN = new WeakMap<object, El>();

export function commandTargetById(element: El, id: string) {
  var root = (typeof element.getRootNode === 'function'
    ? element.getRootNode()
    : null) as unknown as El | null;
  if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
    var found = root.getElementById(id);
    if (found !== null && found !== undefined) return found as unknown as El;
  }
  var document_ = element.ownerDocument;
  if (
    document_ !== null &&
    document_ !== undefined &&
    typeof document_.getElementById === 'function'
  ) {
    var fromDocument = document_.getElementById(id);
    if (fromDocument !== null && fromDocument !== undefined) {
      return fromDocument as unknown as El;
    }
  }
  return null;
}

export function activationTarget(path: El[], bubbles: boolean) {
  for (var index = 0; index < path.length; index += 1) {
    if (index > 0 && bubbles !== true) break;
    var node = path[index];
    if (node === null || typeof node !== 'object') continue;
    if (typeof node.localName !== 'string') continue;
    if (hasActivation(node)) return node;
  }
  return null;
}

export function fire(target: El, type: string, bubbles: boolean, cancelable: boolean) {
  target.dispatchEvent(
    trustedEvent(type, {
      bubbles: bubbles,
      cancelable: cancelable,
    }),
  );
}

export var selectPrototype = PROTOTYPES.select;

export function formValidates(form: El, submitter: El | null) {
  if (form['noValidate'] === true) return false;
  if (submitter !== null && submitter !== undefined && submitter['formNoValidate'] === true)
    return false;
  return true;
}

// The form attributes a submission reads: `target`, `action`, `method`,
// `enctype` and its `encoding` alias, and `name`. A parsed form keeps
// `Element.prototype`, so the accessors live there and check the tag.
//
// `action` resolves against the base URL of the document, `method` and
// `enctype` fold an unknown value onto their default, and the others reflect
// the attribute as it is.
export function formAttribute(form: El, name: string) {
  var value = form.getAttribute(name);
  return value === null ? null : String(value);
}

export function formBase(form: El) {
  var base = form.baseURI;
  if (typeof base === 'string' && base.length > 0) return base;
  var document = form.ownerDocument;
  if (document) {
    var own = document.baseURI;
    if (typeof own === 'string' && own.length > 0) return own;
    if (typeof document.URL === 'string' && document.URL.length > 0) return document.URL;
  }
  var location = globalThis.location;
  if (location && typeof location.href === 'string') return location.href;
  return '';
}

export function formDocumentUrl(form: El) {
  var document = form.ownerDocument;
  if (document) {
    if (typeof document.URL === 'string' && document.URL.length > 0) return document.URL;
  }
  return formBase(form);
}

export function formAbsolute(form: El, value: unknown) {
  var base = formBase(form);
  if (base.length === 0) return value;
  try {
    if (typeof URL === 'function') return new URL(value as unknown as string | URL, base).href;
  } catch (error) {}
  return value;
}
