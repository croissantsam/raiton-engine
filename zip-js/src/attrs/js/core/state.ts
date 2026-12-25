import { host as zipHost } from 'zip:host';
import type { AttributeRow, AttributeRows, AttrLike, AttrState } from './types';

export var INDEX_LIMIT = 4294967295;
export var XHTML_NS = 'http://www.w3.org/1999/xhtml';
export var XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

export var STATE = new WeakMap<object, AttrState>();
export var OWNED = new WeakMap<object, Map<unknown, AttrLike>>();
export var MAPS = new WeakMap<object, object>();
export var ELEMENTS = new WeakMap<object, Element>();
export var ATTR_BRAND = new WeakSet<object>();
export var MAP_BRAND = new WeakSet<object>();

export function rowsOf(element: Element): AttributeRows | null {
  var rows = zipHost.__zipAttributeList(element) as unknown as AttributeRows | null;
  return rows === null ? null : rows;
}

// An HTML document lowercases an attribute name; any other document keeps
// the case it is given.
export function inHtmlDocument(node: Node): boolean {
  var doc = node.nodeType === 9 ? (node as Document) : node.ownerDocument;
  if (doc === null || doc === undefined || doc.documentElement === null) {
    return false;
  }
  return doc.documentElement.namespaceURI === XHTML_NS;
}

// The name methods lowercase their argument only for an element of the HTML
// namespace inside an HTML document. A foreign element in an HTML document
// keeps the case of its attribute names.
export function attributeName(element: Element, qualified: string): string {
  if (element.namespaceURI !== XHTML_NS) {
    return qualified;
  }
  return inHtmlDocument(element) ? qualified.toLowerCase() : qualified;
}

export function requireElement(element: Element): AttributeRows {
  var rows = rowsOf(element);
  if (rows === null) {
    throw new TypeError('Illegal invocation');
  }
  return rows;
}

export function checkName(name: unknown): string {
  var qualified = String(name);
  if (qualified === '') {
    throw new DOMException("The qualified name provided ('') is empty.", 'InvalidCharacterError');
  }
  return qualified;
}

// `createAttribute` checks its name against the attribute rule: every
// character except a null, an ASCII whitespace, `/`, `>` and `=` is allowed.
export function checkNewAttributeName(name: unknown): string {
  var qualified = checkName(name);
  for (var index = 0; index < qualified.length; index++) {
    var code = qualified.charCodeAt(index);
    if (
      code === 0 ||
      code === 0x2f ||
      code === 0x3e ||
      code === 0x3d ||
      code === 9 ||
      code === 10 ||
      code === 12 ||
      code === 13 ||
      code === 32
    ) {
      throw new DOMException(
        "The qualified name provided ('" + qualified + "') contains an invalid character.",
        'InvalidCharacterError',
      );
    }
  }
  return qualified;
}

export function isIndex(key: unknown): key is string {
  if (typeof key !== 'string') {
    return false;
  }
  var number = Number(key);
  if (!isFinite(number) || Math.floor(number) !== number) {
    return false;
  }
  if (number < 0 || number >= INDEX_LIMIT) {
    return false;
  }
  return String(number) === key;
}

export function toUnsignedLong(value: unknown): number {
  var number = Number(value);
  if (!isFinite(number)) {
    return 0;
  }
  number = Math.trunc(number) % 4294967296;
  return number < 0 ? number + 4294967296 : number;
}
