import { host as zipHost } from 'zip:host';
import type { ConnDocument, ConnNode } from './types';

var CURRENT_SCRIPT_VALUES = new WeakMap<object, ConnNode | null | undefined>();
var CURRENT_SCRIPT_FRAMES = new WeakMap<
  object,
  Array<{ had: boolean; value: ConnNode | null | undefined }>
>();
var CURRENT_SCRIPT_STACK: Array<ConnDocument | null> = [];
function enterCurrentScript(node: ConnNode | null | undefined): ConnDocument | null {
  var doc = (node && node.ownerDocument ? node.ownerDocument : globalThis.document) as ConnDocument;
  if (doc === null || doc === undefined) return null;
  var frames = CURRENT_SCRIPT_FRAMES.get(doc);
  if (frames === undefined) {
    frames = [];
    CURRENT_SCRIPT_FRAMES.set(doc, frames);
  }
  frames.push({ had: CURRENT_SCRIPT_VALUES.has(doc), value: CURRENT_SCRIPT_VALUES.get(doc) });
  var value: ConnNode | null = null;
  try {
    var root = typeof node?.getRootNode === 'function' ? (node as ConnNode).getRootNode!() : doc;
    // A script is the current script unless it is inside a shadow tree; a
    // script removed from the document is still the current script while it
    // runs.
    var rootIsShadow =
      root !== null &&
      root !== undefined &&
      (root as unknown as { __zipShadowRoot?: boolean }).__zipShadowRoot === true;
    value = rootIsShadow ? null : (node as ConnNode);
  } catch (error) {}
  CURRENT_SCRIPT_VALUES.set(doc, value);
  return doc;
}
function leaveCurrentScript(doc: ConnDocument | null | undefined): void {
  if (doc === null || doc === undefined) return;
  var frames = CURRENT_SCRIPT_FRAMES.get(doc);
  if (frames === undefined || frames.length === 0) return;
  var frame = frames.pop()!;
  if (frame.had) CURRENT_SCRIPT_VALUES.set(doc, frame.value);
  else CURRENT_SCRIPT_VALUES.delete(doc);
  if (frames.length === 0) CURRENT_SCRIPT_FRAMES.delete(doc);
}

export function installCurrentScript(): void {
  (
    zipHost as unknown as { __zipEnterCurrentScript: typeof enterCurrentScript }
  ).__zipEnterCurrentScript = enterCurrentScript;
  (
    zipHost as unknown as { __zipLeaveCurrentScript: typeof leaveCurrentScript }
  ).__zipLeaveCurrentScript = leaveCurrentScript;
  (
    zipHost as unknown as {
      __zipCurrentScriptOf: (doc: ConnDocument | null | undefined) => ConnNode | null;
    }
  ).__zipCurrentScriptOf = function (doc: ConnDocument | null | undefined) {
    if (doc === null || doc === undefined) return null;
    var value = CURRENT_SCRIPT_VALUES.get(doc);
    return value === undefined ? null : value;
  };
  (
    zipHost as unknown as { __zipPushCurrentScript: (node: ConnNode) => void }
  ).__zipPushCurrentScript = function (node: ConnNode) {
    CURRENT_SCRIPT_STACK.push(enterCurrentScript(node));
  };
  (zipHost as unknown as { __zipPopCurrentScript: () => void }).__zipPopCurrentScript =
    function () {
      leaveCurrentScript(CURRENT_SCRIPT_STACK.pop());
    };
}
