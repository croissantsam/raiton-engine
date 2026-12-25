import type { ShadowRecord, ShadowElement } from './state';
import { OPEN, CLOSED, rootRecord, hostRecord } from './state';

export function templateLower(text: unknown): string {
  return String(text).replace(/[A-Z]/g, function (character) {
    return String.fromCharCode(character.charCodeAt(0) + 32);
  });
}
export function templateMode(value: unknown): string {
  if (value === null) return '';
  var lower = templateLower(value);
  return lower === OPEN || lower === CLOSED ? lower : '';
}
export function templateReflect(prototype: object): void {
  if (prototype === null || typeof prototype !== 'object') return;
  Object.defineProperty(prototype, 'shadowRootMode', {
    get: function (this: ShadowElement) {
      if (!isTemplateHost(this)) return undefined;
      return templateMode(this.getAttribute('shadowrootmode'));
    },
    set: function (this: ShadowElement, value: unknown) {
      if (!isTemplateHost(this)) return;
      this.setAttribute('shadowrootmode', String(value));
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(prototype, 'shadowRootSlotAssignment', {
    get: function (this: ShadowElement) {
      if (!isTemplateHost(this)) return undefined;
      var value = this.getAttribute('shadowrootslotassignment');
      return value !== null && templateLower(value) === 'manual' ? 'manual' : 'named';
    },
    set: function (this: ShadowElement, value: unknown) {
      if (!isTemplateHost(this)) return;
      this.setAttribute('shadowrootslotassignment', String(value));
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(prototype, 'shadowRootReferenceTarget', {
    get: function (this: ShadowElement) {
      if (!isTemplateHost(this)) return undefined;
      var value = this.getAttribute('shadowrootreferencetarget');
      return value === null || value === undefined ? null : value;
    },
    set: function (this: ShadowElement, value: unknown) {
      if (!isTemplateHost(this)) return;
      if (value === null || value === undefined) this.removeAttribute('shadowrootreferencetarget');
      else this.setAttribute('shadowrootreferencetarget', String(value));
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(prototype, 'shadowRootAdoptedStyleSheets', {
    get: function (this: ShadowElement) {
      if (!isTemplateHost(this)) return undefined;
      var value = this.getAttribute('shadowrootadoptedstylesheets');
      return value === null || value === undefined ? '' : String(value);
    },
    set: function (this: ShadowElement, value: unknown) {
      if (!isTemplateHost(this)) return;
      this.setAttribute('shadowrootadoptedstylesheets', String(value));
    },
    enumerable: true,
    configurable: true,
  });
  (
    [
      ['shadowRootDelegatesFocus', 'shadowrootdelegatesfocus'],
      ['shadowRootClonable', 'shadowrootclonable'],
      ['shadowRootSerializable', 'shadowrootserializable'],
    ] as Array<[string, string]>
  ).forEach(function (pair) {
    var idl = pair[0];
    var attr = pair[1];
    Object.defineProperty(prototype, idl, {
      get: function (this: ShadowElement) {
        if (!isTemplateHost(this)) return undefined;
        return this.hasAttribute(attr);
      },
      set: function (this: ShadowElement, value: unknown) {
        if (!isTemplateHost(this)) return;
        if (value) this.setAttribute(attr, '');
        else this.removeAttribute(attr);
      },
      enumerable: true,
      configurable: true,
    });
  });
}
export function isTemplateHost(element: unknown): boolean {
  var el = element as ShadowElement;
  return (
    element !== null &&
    typeof element === 'object' &&
    el.nodeType === 1 &&
    el.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
    el.localName === 'template'
  );
}
templateReflect(Element.prototype);
if (typeof globalThis.HTMLTemplateElement === 'function') {
  templateReflect(globalThis.HTMLTemplateElement.prototype);
}

export function getHTMLOptions(options: unknown): {
  serializableShadowRoots: boolean;
  shadowRoots: Set<unknown>;
} {
  var view = { serializableShadowRoots: false, shadowRoots: new Set<unknown>() };
  if (options === null || options === undefined || typeof options !== 'object') {
    return view;
  }
  var opts = options as { serializableShadowRoots?: unknown; shadowRoots?: unknown };
  view.serializableShadowRoots = opts.serializableShadowRoots === true;
  var roots = opts.shadowRoots as ArrayLike<unknown> | null | undefined;
  if (roots !== null && roots !== undefined && typeof roots.length === 'number') {
    for (var index = 0; index < roots.length; index++) {
      view.shadowRoots.add(roots[index]);
    }
  }
  return view;
}
function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/\u00a0/g, '&nbsp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
export function serializeShadowTemplate(
  root: ShadowElement,
  view: { serializableShadowRoots: boolean; shadowRoots: Set<unknown> },
): string {
  var record = rootRecord(root);
  if (record === undefined) return '';
  var tag = '<template shadowrootmode="' + (record.mode === CLOSED ? CLOSED : OPEN) + '"';
  if (record.delegatesFocus === true) tag += ' shadowrootdelegatesfocus=""';
  if (record.serializable === true) tag += ' shadowrootserializable=""';
  if (record.slotAssignment === 'manual') tag += ' shadowrootslotassignment="manual"';
  if (record.clonable === true) tag += ' shadowrootclonable=""';
  if (record.referenceTarget !== null && record.referenceTarget !== undefined) {
    tag += ' shadowrootreferencetarget="' + escapeAttribute(record.referenceTarget) + '"';
  }
  if (record.customElementRegistry === true) tag += ' shadowrootcustomelementregistry=""';
  return tag + '>' + serializeShadowChildren(root, view) + '</template>';
}
export function openingTagEnd(markup: string): number {
  var quote = '';
  for (var index = 0; index < markup.length; index++) {
    var character = markup.charAt(index);
    if (quote !== '') {
      if (character === quote) quote = '';
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '>') {
      return index;
    }
  }
  return -1;
}
export function serializeTextNode(node: ShadowElement): string {
  var scratch = document.createElement('div');
  scratch.appendChild(node.cloneNode(true) as unknown as Node);
  return scratch.innerHTML;
}
export function rootIncluded(
  record: ShadowRecord | undefined,
  view: { serializableShadowRoots: boolean; shadowRoots: Set<unknown> },
): boolean {
  if (record === undefined) return false;
  return (
    view.shadowRoots.has(record.root) ||
    (view.serializableShadowRoots === true && record.serializable === true)
  );
}
export function serializeShadowNode(
  node: ShadowElement,
  view: { serializableShadowRoots: boolean; shadowRoots: Set<unknown> },
): string {
  if (node.nodeType === 1) {
    var record = hostRecord(node);
    var includeRoot = rootIncluded(record, view);
    if (record === undefined || includeRoot === false) {
      var rawName = typeof node.localName === 'string' ? node.localName : '';
      if (
        rawName === 'script' ||
        rawName === 'style' ||
        rawName === 'textarea' ||
        rawName === 'title' ||
        rawName === 'xmp' ||
        rawName === 'iframe' ||
        rawName === 'noembed' ||
        rawName === 'noframes' ||
        rawName === 'plaintext' ||
        rawName === 'noscript'
      ) {
        return (node as unknown as HTMLElement).outerHTML;
      }
      var hasNestedHost = false;
      var all = node.querySelectorAll('*');
      for (var at = 0; at < all.length; at++) {
        var nestedRecord = hostRecord(all[at]!);
        if (
          nestedRecord !== undefined &&
          (view.shadowRoots.has(nestedRecord.root) ||
            (view.serializableShadowRoots === true && nestedRecord.serializable === true))
        ) {
          hasNestedHost = true;
          break;
        }
      }
      if (hasNestedHost === false) {
        return (node as unknown as HTMLElement).outerHTML;
      }
    }
    var outer = (node as unknown as HTMLElement).outerHTML;
    var openEnd = openingTagEnd(outer);
    if (openEnd < 0) return outer;
    var opening = outer.slice(0, openEnd + 1);
    var closeAt = outer.lastIndexOf('</');
    var closing = closeAt > openEnd ? outer.slice(closeAt) : '';
    if (closing === '') return outer;
    var shadowMarkup = includeRoot ? serializeShadowTemplate(record!.root!, view) : '';
    return opening + shadowMarkup + serializeShadowChildren(node, view) + closing;
  }
  if (node.nodeType === 3 || node.nodeType === 8) {
    return serializeTextNode(node);
  }
  if (node.nodeType === 7) {
    var pi = node as unknown as { target: string; data: string };
    return '<?' + pi.target + ' ' + pi.data + '>';
  }
  return '';
}
export function serializeShadowChildren(
  parent: ShadowElement,
  view: { serializableShadowRoots: boolean; shadowRoots: Set<unknown> },
): string {
  var markup = '';
  var children = parent.childNodes;
  for (var index = 0; index < children.length; index++) {
    markup += serializeShadowNode(children[index]!, view);
  }
  return markup;
}
