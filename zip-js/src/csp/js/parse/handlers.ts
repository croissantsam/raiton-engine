import { host as zipHost } from 'zip:host';
import { inlineAllowedForDocument } from './checks';
import { policiesOf } from './policy';
import type { ZipCspAssign, ZipCspDoc, ZipCspExtra, ZipCspNode } from './types';
// ----- Inline event handlers -----

export function checkHandlerAttribute(
  element: ZipCspNode | null | undefined,
  name: unknown,
  explicitPosition: unknown,
  directSource?: unknown,
): boolean {
  if (element === null || element === undefined || element.nodeType !== 1) return true;
  var document_: ZipCspDoc | null | undefined = element.ownerDocument || globalThis.document;
  if (document_ === null || document_ === undefined) return true;
  if (policiesOf(document_).length === 0) return true;
  var value = null;
  try {
    value = element.getAttribute!(name as string);
  } catch (error) {
    value = null;
  }
  if ((value === null || value === undefined) && typeof directSource === 'string') {
    return inlineAllowedForDocument(document_, 'script-attr', element, directSource, {
      element: element,
    });
  }
  if (value === null || value === undefined) return true;
  var key = String(name).toLowerCase();
  var cache: Record<string, string | boolean> | null = null;
  try {
    cache = element.__zipCSPHandlers || null;
  } catch (error) {
    cache = null;
  }
  if (cache !== null && cache[key] === String(value)) {
    return cache[key + ':allowed'] !== false;
  }
  var extra: ZipCspExtra = { element: element };
  if (explicitPosition === true) {
    extra.lineNumber = 0;
    extra.columnNumber = 0;
  }
  var allowed = inlineAllowedForDocument(document_, 'script-attr', element, String(value), extra);
  if (cache === null) {
    try {
      element.__zipCSPHandlers = {};
      cache = element.__zipCSPHandlers;
    } catch (error) {
      cache = null;
    }
  }
  if (cache !== null) {
    cache[key] = String(value);
    cache[key + ':allowed'] = allowed;
  }
  return allowed;
}

export function installHandlers(): void {
  (zipHost as unknown as ZipCspAssign).__zipCSPHandlerAllowed = function (
    element: ZipCspNode | null | undefined,
    name: unknown,
    source: unknown,
  ) {
    return checkHandlerAttribute(element, name, false, source);
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPHandlerAttributeChanged = function (
    element: ZipCspNode | null | undefined,
    name: unknown,
  ) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var attribute = String(name === undefined || name === null ? '' : name).toLowerCase();
    if (attribute.slice(0, 2) !== 'on' || attribute.length <= 2) return;
    checkHandlerAttribute(element, attribute, false);
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPCheckElementHandlers = function (
    element: ZipCspNode | null | undefined,
    parserPosition: unknown,
  ) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var names: string[] | null = null;
    try {
      names = typeof element.getAttributeNames === 'function' ? element.getAttributeNames() : null;
    } catch (error) {
      names = null;
    }
    if (names === null || names === undefined) return;
    for (var index = 0; index < names.length; index++) {
      var attribute = String(names[index]).toLowerCase();
      if (attribute.slice(0, 2) === 'on' && attribute.length > 2) {
        checkHandlerAttribute(element, attribute, parserPosition === true);
      }
    }
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPCheckDocumentHandlers = function (
    document_: ZipCspDoc | null | undefined,
  ) {
    if (document_ === null || document_ === undefined) return;
    if (policiesOf(document_).length === 0) return;
    function visit(node: ZipCspNode | null | undefined): void {
      if (node === null || node === undefined) return;
      if (node.nodeType === 1) {
        zipHost.__zipCSPCheckElementHandlers(node, true);
        var shadow: ZipCspNode | null | undefined = null;
        try {
          if (typeof zipHost.__zipShadowRootOf === 'function') {
            shadow = zipHost.__zipShadowRootOf(node) as ZipCspNode | null;
          }
          if (!shadow) shadow = node.shadowRoot || null;
        } catch (error) {
          shadow = null;
        }
        if (shadow !== null && shadow !== undefined) visit(shadow);
      }
      var child: ZipCspNode | null = null;
      try {
        child = node.firstChild || null;
      } catch (error) {
        child = null;
      }
      while (child !== null) {
        visit(child);
        try {
          child = child.nextSibling || null;
        } catch (error) {
          child = null;
        }
      }
    }
    visit(document_);
  };
}
