import { host as zipHost } from 'zip:host';
import { windowState } from '../../../../shared/window-state';
import { NODE_KEYS, S } from './state';
import { stylesheetKey } from './trees';
import { textOf } from './properties';
import { metaColorSchemeValue } from './computed-values';
import { registeredPropertyEpoch } from './registered-properties';

var INITIAL_ANIMATED_VALUES: Record<string, string> = {
  left: 'auto',
  right: 'auto',
  top: 'auto',
  bottom: 'auto',
  margin: '0px',
  'margin-top': '0px',
  'margin-right': '0px',
  'margin-bottom': '0px',
  'margin-left': '0px',
  'padding-top': '0px',
  'padding-right': '0px',
  'padding-bottom': '0px',
  'padding-left': '0px',
  opacity: '1',
  transform: 'none',
  'z-index': 'auto',
};

export function initialAnimatedValue(name: string): string | null {
  var value = INITIAL_ANIMATED_VALUES[name];
  return value === undefined ? null : value;
}

export function nodeKey(node: Node | null | undefined): number {
  if (node === null || node === undefined) return 0;
  var key = NODE_KEYS.get(node);
  if (key === undefined) {
    key = S.NEXT_NODE_KEY++;
    NODE_KEYS.set(node, key);
  }
  return key;
}

export function attributesKey(element: Element): string {
  var attrs = element.attributes;
  if (attrs === null || attrs === undefined) return '';
  var parts: string[] = [];
  for (var index = 0; index < attrs.length; index++) {
    var attr = attrs[index];
    parts.push(attr!.name + '=' + attr!.value);
  }
  return parts.join('\u0001');
}

function elementStateKey(node: Element | null | undefined): string {
  if (node === null || node === undefined || node.nodeType !== 1) return '';
  var parts: string[] = [String(nodeKey(node)), node.localName || '', attributesKey(node)];
  var names = ['value', 'checked', 'selected', 'indeterminate', 'disabled', 'readOnly', 'multiple'];
  for (var index = 0; index < names.length; index++) {
    var name = names[index]!;
    try {
      var value = (node as unknown as Record<string, unknown>)[name];
      if (value !== undefined && value !== null) parts.push(name + '=' + String(value));
    } catch (error) {}
  }
  return parts.join('|');
}

function descendantStateKey(element: Element): string {
  var name = element.localName;
  if (name !== 'form' && name !== 'fieldset') return '';
  var stack: Element[] = [];
  var parts: string[] = [];
  var children = element.childNodes;
  for (var index = children.length - 1; index >= 0; index--) {
    var child = children[index];
    if (child !== undefined && child.nodeType === 1) stack.push(child as Element);
  }
  var count = 0;
  while (stack.length > 0 && count < 128) {
    var current = stack.pop()!;
    count += 1;
    parts.push(elementStateKey(current));
    var nested = current.childNodes;
    for (var at = nested.length - 1; at >= 0; at--) {
      var next = nested[at];
      if (next !== undefined && next.nodeType === 1) stack.push(next as Element);
    }
  }
  return parts.join('|');
}

export function computedCacheKey(element: Element): string {
  var document_ = element.ownerDocument || globalThis.document;
  var dialogState = '';
  if (element.localName === 'dialog' && typeof element.matches === 'function') {
    try {
      dialogState = element.matches(':modal') ? 'modal' : 'dialog';
    } catch (error) {}
  }
  var popoverState = '';
  if (
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('popover') &&
    typeof element.matches === 'function'
  ) {
    try {
      popoverState = element.matches(':popover-open') ? 'open' : 'closed';
    } catch (error) {}
  }
  var focusState = '';
  if (typeof zipHost.__zipFocusGeneration === 'function') {
    try {
      focusState = String(zipHost.__zipFocusGeneration());
    } catch (error) {}
  }
  var directionState = '';
  if (typeof zipHost.__zipDirectionality === 'function') {
    try {
      directionState = zipHost.__zipDirectionality(element) as string;
    } catch (error) {}
  }
  var hoverState = '';
  try {
    var hoverRoot: object = globalThis;
    var hoverTop = (globalThis as unknown as { top?: object }).top;
    if (hoverTop !== null && hoverTop !== undefined && typeof hoverTop === 'object') {
      hoverRoot = hoverTop;
    }
    hoverState = String(windowState(hoverRoot)['hoverGeneration'] || 0);
  } catch (error) {}
  var designMode = '';
  try {
    designMode = String((document_ as unknown as { designMode?: unknown }).designMode || '');
  } catch (error) {}
  var hostState = zipHost as unknown as {
    __zipSkipCssAnimationLookup?: boolean;
    __zipSkipAllAnimationLookup?: boolean;
  };
  var styleText = textOf(element) as string;
  var mayAnimate =
    hostState.__zipSkipAllAnimationLookup === true ||
    (styleText !== '' && /animation|transition/i.test(styleText)) ||
    element.namespaceURI === 'http://www.w3.org/2000/svg';
  var parts: string[] = [
    stylesheetKey(document_),
    styleText,
    element.localName || '',
    element.namespaceURI || '',
    dialogState,
    popoverState,
    focusState,
    directionState,
    hoverState,
    designMode,
    metaColorSchemeValue(element),
    elementStateKey(element),
    elementStateKey(element.previousElementSibling),
    elementStateKey(element.nextElementSibling),
    descendantStateKey(element),
    String(registeredPropertyEpoch()),
    String(nodeKey(element.parentNode)),
    String(nodeKey(element.previousElementSibling)),
    String(nodeKey(element.nextElementSibling)),
    String(
      element.parentNode && element.parentNode.childNodes
        ? element.parentNode.childNodes.length
        : 0,
    ),
    // `:empty` and `:has()` read the children of the element itself, so its
    // own child count and its edge children are part of the key.
    String(element.childNodes ? element.childNodes.length : 0),
    String(nodeKey(element.firstChild)),
    String(nodeKey(element.lastChild)),
  ];
  if (typeof zipHost.__zipSmilCacheKey === 'function') {
    try {
      var smilKey = zipHost.__zipSmilCacheKey(element);
      if (smilKey !== '') {
        mayAnimate = true;
        parts.push(smilKey as string);
      }
    } catch (error) {}
  }
  if (
    typeof (zipHost as unknown as { __zipAnimationCacheKey?: unknown }).__zipAnimationCacheKey ===
    'function'
  ) {
    try {
      var animationKey = (
        zipHost as unknown as { __zipAnimationCacheKey: (target: Element) => string }
      ).__zipAnimationCacheKey(element);
      if (animationKey !== '') {
        mayAnimate = true;
        parts.push(animationKey as string);
      }
    } catch (error) {}
  }
  if (mayAnimate) {
    parts.push(
      'skip=' +
        String(hostState.__zipSkipCssAnimationLookup === true) +
        ':' +
        String(hostState.__zipSkipAllAnimationLookup === true),
    );
  }
  var node: Node | null = element.parentNode;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    parts.push(
      String(nodeKey(node)) +
        ':' +
        ((node as Element).localName || '') +
        ':' +
        attributesKey(node as Element),
    );
    node = node.parentNode;
    depth++;
  }
  return parts.join('\u0002');
}
