// Synthetic keyboard input used by the WPT test_driver bridge: `send_keys`
// and the key-down/key-up actions of an action sequence. The page-side event
// contract (trusted events, activation, input events and focus navigation)
// stays here, next to the bindings that implement it. `index.ts` publishes the
// `sendKeys` and `keyboardAction` hooks on the window state.

import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';
import type { El, ElList } from './shared/dom-types';

interface KeyboardHost {
  Event?: new (type: string, init?: unknown) => unknown;
  KeyboardEvent?: new (type: string, init?: unknown) => unknown;
  window?: unknown;
  document?: El;
  top?: unknown;
}

function hostWindow(value: unknown): KeyboardHost {
  return value as KeyboardHost;
}

function pageEvent(type: string, init?: unknown): unknown {
  var ctor = (globalThis as unknown as KeyboardHost).Event;
  return new (ctor as new (type: string, init?: unknown) => unknown)(type, init);
}

function pageState(): Record<string, unknown> {
  return windowState(globalThis);
}

// The activation tree of a window: the page and its ordinary frames share
// one tree, and each fenced frame has its own.
function activationTreeOf(window_: unknown): { isActive?: boolean; hasBeenActive?: boolean } {
  var state = windowState(window_);
  var tree = state['activationTree'] as { isActive?: boolean; hasBeenActive?: boolean } | undefined;
  if (tree && typeof tree === 'object') return tree;
  var top: unknown = globalThis;
  try {
    var windowHost = hostWindow(window_);
    if (windowHost.top && typeof windowHost.top === 'object') top = windowHost.top;
  } catch (error) {}
  var topState = windowState(top);
  if (!topState['activationTree'] || typeof topState['activationTree'] !== 'object') {
    topState['activationTree'] = { isActive: false, hasBeenActive: false };
  }
  return topState['activationTree'] as { isActive?: boolean; hasBeenActive?: boolean };
}

function activateTransientlyIn(target: unknown): void {
  var window_ = target === null || target === undefined ? globalThis : target;
  var tree = activationTreeOf(window_);
  tree.isActive = true;
  tree.hasBeenActive = true;
  windowState(window_)['userActivationActive'] = true;
}

function trusted(event: unknown, capabilities?: unknown): unknown {
  var state = pageState();
  if (typeof state['trustEvent'] === 'function') {
    var record = capabilities === undefined ? state['currentInputCapabilities'] : capabilities;
    try {
      (state['trustEvent'] as (event: unknown, record: unknown) => unknown)(event, record);
    } catch (error) {}
  }
  return event;
}

function inputCapabilitiesRecord(
  firesTouchEvents: boolean,
  pointerMovementScrolls: boolean,
): unknown {
  var make = pageState()['inputCapabilitiesRecord'];
  if (typeof make !== 'function') return null;
  try {
    return (make as (touch: boolean, scroll: boolean) => unknown)(
      firesTouchEvents,
      pointerMovementScrolls,
    );
  } catch (error) {
    return null;
  }
}

// Fires one synthetic event that carries the key or the inserted text.
function fireEdit(element: El, type: string, data: unknown): Record<string, unknown> {
  var event = pageEvent(type, { bubbles: true, cancelable: true }) as Record<string, unknown>;
  try {
    Object.defineProperty(event, 'key', { value: data });
  } catch (error) {}
  try {
    Object.defineProperty(event, 'data', { value: data });
  } catch (error) {}
  try {
    Object.defineProperty(event, 'inputType', { value: 'insertText' });
  } catch (error) {}
  trusted(event);
  element.dispatchEvent(event);
  return event;
}

// Inserts one character at the caret of a text control, as typing does.
// Backspace deletes the selection or the character before the caret. A
// control that does not support selection (email, number, date) takes the
// text through its value instead.
function insertText(element: El | null | undefined, text: unknown): void {
  if (element === null || element === undefined) return;
  if (element.disabled === true || element.readOnly === true) return;
  // An email or number field keeps its raw editing text and its own caret
  // inside the engine: the DOM exposes no selection for it, so the key goes
  // to the engine hook that owns the caret.
  var rawKind = element.localName === 'input' ? String(element.type || '').toLowerCase() : '';
  if (
    (rawKind === 'email' || rawKind === 'number') &&
    typeof pageState()['userInputKey'] === 'function'
  ) {
    (pageState()['userInputKey'] as (element: El, text: unknown) => unknown)(element, text);
    return;
  }
  var value = element.value === null || element.value === undefined ? '' : String(element.value);
  var start =
    typeof element['selectionStart'] === 'number' ? element['selectionStart'] : value.length;
  var end = typeof element['selectionEnd'] === 'number' ? element['selectionEnd'] : start;
  if (text === '\uE003') {
    if (start === end && start > 0) start -= 1;
    if (typeof element.setRangeText === 'function') {
      try {
        element.setRangeText('', start, end, 'end');
        return;
      } catch (error) {}
    }
    element.value = value.slice(0, start) + value.slice(end);
    return;
  }
  if (typeof text === 'string' && text.length === 1) {
    var code = text.charCodeAt(0);
    if (code >= 0xe000 && code <= 0xf8ff) return;
  }
  if (typeof element.setRangeText === 'function') {
    try {
      element.setRangeText(String(text), start, end, 'end');
      return;
    } catch (error) {}
  }
  var next = value.slice(0, start) + String(text) + value.slice(end);
  if (typeof pageState()['userInputValue'] === 'function') {
    (pageState()['userInputValue'] as (element: El, next: string) => unknown)(element, next);
    return;
  }
  element.value = next;
}

// The active element of the deepest focused frame, with the realm and
// document that own it. A focused iframe holds its child document's active
// element, so a key event goes there, as a browser sends it.
function deepActiveTarget(): { realm: unknown; document: El | null; target: El | null } {
  var realm: unknown = globalThis;
  var doc = (globalThis as unknown as { document?: El }).document || null;
  var active =
    doc === null || doc === undefined
      ? null
      : (doc as unknown as { activeElement?: El | null }).activeElement || null;
  var guard = 0;
  while (active !== null && active !== undefined && active.localName === 'iframe' && guard < 16) {
    guard += 1;
    var view: unknown = null;
    try {
      view = (active as unknown as { contentWindow?: unknown }).contentWindow;
    } catch (error) {}
    if (view === null || view === undefined || typeof view !== 'object') break;
    var childDocument: El | null = null;
    try {
      childDocument = hostWindow(view).document || null;
    } catch (error) {}
    if (childDocument === null || childDocument === undefined) break;
    var childActive =
      (childDocument as unknown as { activeElement?: El | null }).activeElement || null;
    if (
      childActive === null ||
      childActive === undefined ||
      childActive === (childDocument as unknown as { body?: El }).body ||
      childActive === (childDocument as unknown as { documentElement?: El }).documentElement
    )
      break;
    realm = view;
    doc = childDocument;
    active = childActive;
  }
  return { realm: realm, document: doc, target: active };
}

// A keyboard event of the realm that owns the focused document. It carries
// `view` of that realm and the keyboard input source.
function keyboardEventFor(
  realm: unknown,
  type: string,
  key: unknown,
  capabilities: unknown,
): unknown {
  var init: Record<string, unknown> = { bubbles: true, cancelable: true, composed: true, key: key };
  var host = realm === null || realm === undefined ? null : hostWindow(realm);
  if (host !== null && host.window === realm) {
    init['view'] = realm;
  }
  if (host !== null && typeof host.KeyboardEvent === 'function') {
    try {
      return trusted(new host.KeyboardEvent(type, init), capabilities);
    } catch (error) {}
  }
  var event = trusted(
    pageEvent(type, { bubbles: true, cancelable: true, composed: true }),
    capabilities,
  ) as Record<string, unknown>;
  try {
    Object.defineProperty(event, 'key', { value: key });
  } catch (error) {}
  return event;
}

function dispatch(target: El | null | undefined, event: unknown): boolean {
  if (target === null || target === undefined) return true;
  if (typeof target.dispatchEvent !== 'function') return true;
  try {
    return target.dispatchEvent(event);
  } catch (error) {
    return true;
  }
}

// The elements with an `accesskey` attribute reachable from the document,
// including the elements of open and closed shadow trees.
function accessKeyCandidates(document_: El | null | undefined): El[] {
  var out: El[] = [];
  if (document_ === null || document_ === undefined) return out;
  var pending: El[] = [document_ as unknown as El];
  var guard = 0;
  while (pending.length > 0 && guard < 2048) {
    guard += 1;
    var root = pending.shift() as El;
    if (typeof root.querySelectorAll !== 'function') continue;
    var all: ElList | null = null;
    try {
      all = root.querySelectorAll('*') as ElList;
    } catch (error) {
      all = null;
    }
    if (all === null || all === undefined) continue;
    for (var index = 0; index < all.length; index += 1) {
      var element = all[index] as El;
      out.push(element);
      var record = (element as unknown as { __zipHostShadowRecord?: { root?: El } })
        .__zipHostShadowRecord;
      if (record !== null && record !== undefined && record.root) {
        pending.push(record.root);
      }
    }
  }
  return out;
}

// Runs the accesskey default action of a keydown: focus and activate the first
// element whose accesskey label matches the key.
function runAccessKey(document_: El | null | undefined, key: string): boolean {
  if (key === '' || key.charCodeAt(0) >= 0xe000) return false;
  var state = pageState();
  var userAgent = '';
  try {
    var navigator_ = (globalThis as unknown as { navigator?: { userAgent?: unknown } }).navigator;
    if (navigator_ && typeof navigator_.userAgent === 'string') userAgent = navigator_.userAgent;
  } catch (error) {}
  var mac = userAgent.indexOf('Mac') !== -1;
  var modifiersOk = mac
    ? state['controlPressed'] === true && state['altPressed'] === true
    : state['altPressed'] === true && state['shiftPressed'] === true;
  if (!modifiersOk) return false;
  var wanted = key.toLowerCase();
  var candidates = accessKeyCandidates(document_);
  for (var index = 0; index < candidates.length; index += 1) {
    var element = candidates[index] as El;
    if (element.nodeType !== 1 || element['disabled'] === true) continue;
    var raw = element.getAttribute ? element.getAttribute('accesskey') : null;
    if (raw === null || raw === undefined || String(raw).trim() === '') continue;
    var labels = String(raw).split(/[\t\n\f\r ]+/);
    var matches = false;
    for (var li = 0; li < labels.length; li += 1) {
      if (labels[li]!.toLowerCase() === wanted) {
        matches = true;
        break;
      }
    }
    if (!matches) continue;
    try {
      if (typeof element.focus === 'function') element.focus();
    } catch (error) {}
    var tag = String(element.localName || '').toLowerCase();
    var activatable =
      tag === 'button' ||
      tag === 'summary' ||
      (tag === 'a' && typeof element.hasAttribute === 'function' && element.hasAttribute('href')) ||
      (tag === 'area' && typeof element.hasAttribute === 'function' && element.hasAttribute('href')) ||
      (tag === 'input' && String(element['type'] || '').toLowerCase() !== 'hidden');
    if (activatable) {
      try {
        if (typeof element.click === 'function') element.click();
      } catch (error) {}
    }
    return true;
  }
  return false;
}

// One key-down or key-up action of a WebDriver action sequence.
function keyboardAction(type: string, value: unknown): void {
  var eventType = type === 'keyDown' ? 'keydown' : 'keyup';
  var activeInfo = deepActiveTarget();
  var keyRealm = activeInfo.realm;
  var keyDocument = activeInfo.document;
  var keyTarget = activeInfo.target;
  if (keyTarget === null || keyTarget === undefined) {
    keyTarget =
      keyDocument === null || keyDocument === undefined
        ? ((globalThis as unknown as { document?: El }).document?.['body'] as El | null) || null
        : (keyDocument['body'] as El | null) || null;
  }
  var keyCapabilities = inputCapabilitiesRecord(false, false);
  var event = keyboardEventFor(keyRealm, eventType, value, keyCapabilities) as Record<
    string,
    unknown
  >;
  var keyText = value === null || value === undefined ? '' : String(value);
  var keyState = pageState();
  if (type === 'keyDown') {
    if (keyText === '\uE008') keyState['shiftPressed'] = true;
    if (keyText === '\uE009') keyState['controlPressed'] = true;
    if (keyText === '\uE00A') keyState['altPressed'] = true;
    if (keyText === '\uE03D') keyState['metaPressed'] = true;
    if (keyText === '\uE004') {
      // Moving the focus with Tab clears the active state.
      keyState['activePointerTarget'] = null;
      keyState['activeKeyTarget'] = null;
    } else if (
      (keyText === ' ' || keyText === '\uE00D') &&
      keyTarget !== null &&
      keyTarget !== undefined &&
      keyTarget.nodeType === 1
    ) {
      keyState['activeKeyTarget'] = null;
    }
  } else {
    if (keyText === '\uE008') keyState['shiftPressed'] = false;
    if (keyText === '\uE009') keyState['controlPressed'] = false;
    if (keyText === '\uE00A') keyState['altPressed'] = false;
    if (keyText === '\uE03D') keyState['metaPressed'] = false;
    if (keyText === ' ' || keyText === '\uE00D') {
      if (keyState['activeKeyTarget'] === keyTarget) keyState['activeKeyTarget'] = null;
    }
  }
  if (type === 'keyDown' && value !== '\uE00C') {
    activateTransientlyIn(keyRealm);
  }
  dispatch(keyTarget, event);
  if (type === 'keyDown' && event['defaultPrevented'] !== true) {
    var accessDocument: El | null =
      keyDocument !== null && keyDocument !== undefined
        ? keyDocument
        : ((globalThis as unknown as { document?: El }).document ?? null);
    if (runAccessKey(accessDocument, keyText)) {
      try {
        (event as { preventDefault?: () => void }).preventDefault?.();
      } catch (error) {}
    }
  }
  if (
    type === 'keyDown' &&
    (keyText === ' ' || keyText === '\uE00D') &&
    event['defaultPrevented'] !== true &&
    keyTarget !== null &&
    keyTarget !== undefined &&
    keyTarget.nodeType === 1 &&
    keyTarget['disabled'] !== true
  ) {
    var activeKeyTag = String(keyTarget.localName || '').toLowerCase();
    var activeKeyActivates =
      activeKeyTag === 'button' ||
      activeKeyTag === 'summary' ||
      (activeKeyTag === 'a' && keyTarget.hasAttribute && keyTarget.hasAttribute('href')) ||
      (activeKeyTag === 'input' &&
        /^(?:submit|reset|button|image|checkbox|radio)$/i.test(String(keyTarget.type || '')));
    keyState['activeKeyTarget'] = activeKeyActivates ? keyTarget : null;
  }
  if (type === 'keyDown' && keyText === '\uE004' && event['defaultPrevented'] !== true) {
    var tabNavigate = windowState(keyRealm)['sequentialFocusNavigation'];
    if (typeof tabNavigate === 'function' && keyDocument !== null && keyDocument !== undefined) {
      (tabNavigate as (doc: unknown, backward: boolean) => void)(
        keyDocument,
        keyState['shiftPressed'] === true,
      );
    }
  }
  if (
    type === 'keyDown' &&
    event['defaultPrevented'] !== true &&
    keyTarget !== null &&
    keyTarget !== undefined &&
    keyTarget.nodeType === 1
  ) {
    var textValue = value === null || value === undefined ? '' : String(value);
    var editableTarget =
      keyTarget.localName === 'input' ||
      keyTarget.localName === 'textarea' ||
      (keyTarget.hasAttribute && keyTarget.hasAttribute('contenteditable'));
    if (editableTarget && textValue !== '') {
      var before = pageEvent('beforeinput', { bubbles: true, cancelable: true }) as Record<
        string,
        unknown
      >;
      try {
        Object.defineProperty(before, 'data', { value: textValue });
      } catch (error) {}
      dispatch(keyTarget, before);
      if (before['defaultPrevented'] !== true) {
        if (keyTarget.localName === 'input' || keyTarget.localName === 'textarea') {
          insertText(keyTarget, textValue);
        } else {
          keyTarget.textContent = String(keyTarget.textContent || '') + textValue;
        }
        var inputEvent = pageEvent('input', { bubbles: true, cancelable: false }) as Record<
          string,
          unknown
        >;
        try {
          Object.defineProperty(inputEvent, 'data', { value: textValue });
        } catch (error) {}
        dispatch(keyTarget, inputEvent);
      }
    }
  }
}

// Types each character at the caret of a control, firing keydown, keypress,
// beforeinput, input and keyup. Tab moves the sequential focus.
function sendKeys(element: El | null | undefined, keys: unknown): Promise<void> {
  var text = keys === null || keys === undefined ? '' : String(keys);
  var document =
    (element && (element.ownerDocument as El | null)) ||
    (globalThis as unknown as { document?: El }).document ||
    null;
  if (text === '\uE004') {
    var navigate = pageState()['sequentialFocusNavigation'];
    if (typeof navigate === 'function') {
      (navigate as (doc: unknown, backward: boolean) => void)(document, false);
      return Promise.resolve();
    }
    if (document && typeof document.querySelectorAll === 'function') {
      var nodes = document.querySelectorAll(
        'a[href], area[href], button, input, select, textarea, iframe, summary, [contenteditable], [tabindex]',
      );
      var candidates: { node: El; order: number; index: number }[] = [];
      for (var ni = 0; ni < nodes.length; ni += 1) {
        var node = nodes[ni] as El;
        if (node.disabled === true) continue;
        if (node.localName === 'input' && String(node.type || '').toLowerCase() === 'hidden')
          continue;
        if (node.hasAttribute && node.hasAttribute('hidden')) continue;
        var raw = node.getAttribute('tabindex');
        var order = 0;
        if (raw !== null && raw !== undefined) {
          var parsed = /^\s*([+-]?\d+)/.exec(String(raw));
          if (parsed === null) continue;
          order = Number(parsed[1]);
          if (!Number.isFinite(order) || order < 0) continue;
        } else if (
          node.localName === 'dialog' &&
          !(node.hasAttribute && node.hasAttribute('contenteditable'))
        ) {
          continue;
        }
        var style: Record<string, unknown> | null = null;
        try {
          var getComputed = (globalThis as unknown as { getComputedStyle?: Function })
            .getComputedStyle;
          style =
            typeof getComputed === 'function'
              ? (getComputed(node) as Record<string, unknown>)
              : null;
        } catch (error) {}
        if (
          style !== null &&
          (String((style['getPropertyValue'] as Function).call(style, 'display')).trim() ===
            'none' ||
            String((style['getPropertyValue'] as Function).call(style, 'visibility')).trim() ===
              'hidden')
        ) {
          continue;
        }
        var hiddenAncestor = false;
        var parent = node.parentElement;
        while (parent !== null && parent !== undefined) {
          var pstyle: Record<string, unknown> | null = null;
          try {
            var getComputedParent = (globalThis as unknown as { getComputedStyle?: Function })
              .getComputedStyle;
            pstyle =
              typeof getComputedParent === 'function'
                ? (getComputedParent(parent) as Record<string, unknown>)
                : null;
          } catch (error) {}
          if (
            pstyle !== null &&
            (String((pstyle['getPropertyValue'] as Function).call(pstyle, 'display')).trim() ===
              'none' ||
              parent.localName === 'defs' ||
              String((pstyle['getPropertyValue'] as Function).call(pstyle, 'visibility')).trim() ===
                'hidden')
          ) {
            hiddenAncestor = true;
            break;
          }
          if (parent.hasAttribute && parent.hasAttribute('inert')) {
            hiddenAncestor = true;
            break;
          }
          if (parent.hasAttribute && parent.hasAttribute('hidden')) {
            hiddenAncestor = true;
            break;
          }
          parent = parent.parentElement;
        }
        if (hiddenAncestor) continue;
        candidates.push({ node: node, order: order, index: ni });
      }
      candidates.sort(function (left, right) {
        var leftGroup = left.order > 0 ? 0 : 1;
        var rightGroup = right.order > 0 ? 0 : 1;
        if (leftGroup !== rightGroup) return leftGroup - rightGroup;
        if (left.order !== right.order) return left.order - right.order;
        return left.index - right.index;
      });
      var activeElementHook = pageState()['activeElement'];
      var active =
        typeof activeElementHook === 'function'
          ? (activeElementHook as (doc: unknown) => El | null)(document)
          : (document as unknown as { activeElement?: El | null } | null)?.activeElement || null;
      var next: El | null = null;
      for (var ci = 0; ci < candidates.length; ci += 1) {
        var candidate = candidates[ci] as { node: El };
        if (candidate.node === active) {
          next = ci + 1 < candidates.length ? (candidates[ci + 1] as { node: El }).node : null;
          break;
        }
      }
      if (
        next === null &&
        candidates.length > 0 &&
        active !== (candidates[0] as { node: El }).node
      ) {
        next = (candidates[0] as { node: El }).node;
      }
      if (next !== null && typeof next.focus === 'function') next.focus();
    }
    return Promise.resolve();
  }
  var doc = document as unknown as { body?: El; documentElement?: El } | null;
  if (
    element &&
    element.nodeType === 1 &&
    element !== doc?.body &&
    element !== doc?.documentElement &&
    element.isConnected !== false &&
    typeof element.focus === 'function'
  ) {
    element.focus();
  }
  var target: El | null = element || null;
  if (document && (element === doc?.body || element === doc?.documentElement)) {
    var activeElementHook2 = pageState()['activeElement'];
    var activeElement =
      typeof activeElementHook2 === 'function'
        ? (activeElementHook2 as (doc: unknown) => El | null)(document)
        : (document as unknown as { activeElement?: El | null }).activeElement || null;
    if (activeElement && activeElement !== doc?.body && activeElement !== doc?.documentElement) {
      target = activeElement;
    }
  }
  var tag =
    target && typeof target.localName === 'string' ? String(target.localName).toLowerCase() : '';
  var editable =
    target && target.tagName && /^(?:input|textarea|select)$/i.test(String(target.tagName));
  var isLink =
    tag === 'a' && target!.namespaceURI !== 'http://www.w3.org/1999/xhtml'
      ? typeof target!.getAttribute === 'function' && target!.getAttribute('href') !== null
      : tag === 'a' && typeof target!.hasAttribute === 'function' && target!.hasAttribute('href');
  var activates =
    isLink ||
    tag === 'button' ||
    tag === 'summary' ||
    (tag === 'input' &&
      /^(?:submit|reset|button|image|checkbox|radio)$/i.test(String(target!.type || '')));
  for (var index = 0; index < text.length; index += 1) {
    var key = text[index] as string;
    var isEnter = key === '\uE007';
    var isSpace = key === ' ';
    if (key !== '\uE00C') activateTransientlyIn(undefined);
    var keydown = fireEdit(target!, 'keydown', key);
    var prevented =
      keydown !== undefined && keydown !== null && keydown['defaultPrevented'] === true;
    if (
      isEnter &&
      !prevented &&
      activates &&
      !editable &&
      target !== null &&
      target !== undefined &&
      typeof (target as unknown as { click?: Function }).click === 'function'
    ) {
      pageState()['userInitiatedClick'] = true;
      try {
        (target as unknown as { click: () => void }).click();
      } finally {
        pageState()['userInitiatedClick'] = false;
      }
    }
    var printable =
      (key.length === 1 && key.charCodeAt(0) >= 0x20 && key.charCodeAt(0) !== 0x7f) || isEnter;
    if (!prevented && printable) {
      var keypress = fireEdit(target!, 'keypress', key);
      if (!keypress || keypress['defaultPrevented'] !== true) {
        if (editable) {
          fireEdit(target!, 'beforeinput', key);
          insertText(target, key);
          fireEdit(target!, 'input', key);
        }
      }
    }
    if (
      isSpace &&
      !prevented &&
      activates &&
      !editable &&
      target !== null &&
      target !== undefined &&
      typeof (target as unknown as { click?: Function }).click === 'function'
    ) {
      pageState()['userInitiatedClick'] = true;
      try {
        (target as unknown as { click: () => void }).click();
      } finally {
        pageState()['userInitiatedClick'] = false;
      }
    }
    fireEdit(target!, 'keyup', key);
  }
  return Promise.resolve();
}

// Dispatches one trusted mouse event of the shell page input path at the
// element the layout hit test found. The coordinates are CSS pixels.
zipHost.__zipPagePointer = function (
  node: El | null,
  type: string,
  x: number,
  y: number,
  button: number,
) {
  var target =
    node || ((globalThis as unknown as { document?: El }).document?.['body'] as El | null) || null;
  if (target === null || typeof target.dispatchEvent !== 'function') return false;
  var state = pageState();
  var ctor = (
    globalThis as unknown as { MouseEvent?: new (type: string, init?: unknown) => unknown }
  ).MouseEvent;
  if (typeof ctor !== 'function') return false;
  var init = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: globalThis,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    button: button,
    buttons: type === 'mousedown' ? 1 : 0,
  };
  var event: Record<string, unknown>;
  try {
    event = trusted(new ctor(type, init)) as Record<string, unknown>;
  } catch (error) {
    return false;
  }
  var previous = state['userInitiatedClick'];
  if (type === 'mousedown' || type === 'click') state['userInitiatedClick'] = true;
  if (type === 'mousedown') activateTransientlyIn(undefined);
  try {
    if (type === 'mousedown') state['focusFromPointer'] = true;
    var prevented = dispatch(target, event);
    if (type === 'mousedown' && event['defaultPrevented'] !== true) {
      var focusTarget: El | null = target;
      while (focusTarget && focusTarget.nodeType === 1) {
        var tag = String(focusTarget.localName || '').toLowerCase();
        var focusable =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          tag === 'button' ||
          tag === 'summary' ||
          (tag === 'a' &&
            typeof focusTarget.hasAttribute === 'function' &&
            focusTarget.hasAttribute('href')) ||
          (typeof focusTarget.hasAttribute === 'function' &&
            focusTarget.hasAttribute('contenteditable'));
        if (focusable && typeof focusTarget.focus === 'function') {
          focusTarget.focus();
          break;
        }
        focusTarget = (focusTarget.parentElement || null) as El | null;
      }
    }
    return true;
  } finally {
    state['userInitiatedClick'] = previous;
    if (type === 'mousedown') state['focusFromPointer'] = false;
  }
} as unknown as (...args: unknown[]) => unknown;

// Dispatches one trusted keyboard event from the shell and applies its
// default action: typing into the focused control, or activating a button or
// link with Enter or Space.
zipHost.__zipPageKey = function (
  type: string,
  key: string,
  code: string,
  repeat: boolean,
): boolean {
  var activeInfo = deepActiveTarget();
  var keyRealm = activeInfo.realm || globalThis;
  var target = activeInfo.target;
  if (target === null || target === undefined) {
    var doc = (globalThis as unknown as { document?: El }).document || null;
    target = doc ? (doc['body'] as El | null) || null : null;
  }
  if (target === null || typeof target.dispatchEvent !== 'function') return false;
  var host = hostWindow(keyRealm);
  var ctor = host.KeyboardEvent;
  if (typeof ctor !== 'function') return false;
  var init = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: keyRealm,
    key: key,
    code: code,
    repeat: repeat === true,
  };
  var event: Record<string, unknown>;
  try {
    event = trusted(new ctor(type, init)) as Record<string, unknown>;
  } catch (error) {
    return false;
  }
  if (type === 'keydown' && key !== 'Unidentified') activateTransientlyIn(keyRealm);
  var state = pageState();
  var previous = state['userInitiatedClick'];
  if (type === 'keydown') state['userInitiatedClick'] = true;
  try {
    dispatch(target, event);
    if (type !== 'keydown' || event['defaultPrevented'] === true) return true;
    var tag = String(target.localName || '').toLowerCase();
    var editable =
      tag === 'input' ||
      tag === 'textarea' ||
      (typeof target.hasAttribute === 'function' && target.hasAttribute('contenteditable'));
    if (editable) {
      if (key === 'Backspace') {
        insertText(target, '\uE003');
      } else if (key.length === 1 && key.charCodeAt(0) >= 0x20 && key.charCodeAt(0) !== 0x7f) {
        var before = trusted(
          pageEvent('beforeinput', { bubbles: true, cancelable: true }),
        ) as Record<string, unknown>;
        try {
          Object.defineProperty(before, 'data', { value: key });
        } catch (error) {}
        dispatch(target, before);
        if (before['defaultPrevented'] !== true) {
          insertText(target, key);
          var input = pageEvent('input', { bubbles: true, cancelable: false }) as Record<
            string,
            unknown
          >;
          try {
            Object.defineProperty(input, 'data', { value: key });
          } catch (error) {}
          dispatch(target, input);
        }
      }
    } else if (key === 'Enter' || key === ' ') {
      var activates =
        tag === 'button' ||
        tag === 'summary' ||
        (tag === 'a' && typeof target.hasAttribute === 'function' && target.hasAttribute('href')) ||
        (tag === 'input' &&
          /^(?:submit|reset|button|image|checkbox|radio)$/i.test(String(target.type || '')));
      var click = (target as unknown as { click?: () => void })['click'];
      if (activates && typeof click === 'function') click.call(target);
    }
    if (key === 'Tab') {
      var navigate = windowState(keyRealm)['sequentialFocusNavigation'];
      var keyDoc = activeInfo.document;
      if (typeof navigate === 'function' && keyDoc !== null && keyDoc !== undefined) {
        (navigate as (doc: unknown, backward: boolean) => void)(keyDoc, false);
      }
    }
    return true;
  } finally {
    state['userInitiatedClick'] = previous;
  }
} as unknown as (...args: unknown[]) => unknown;

windowState(globalThis)['sendKeys'] = sendKeys;
windowState(globalThis)['keyboardAction'] = keyboardAction;
