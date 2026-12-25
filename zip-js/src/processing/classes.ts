import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  type ZipPrototypes = { node?: object; processingInstruction?: object };
  interface PiNode {
    nodeType?: number;
    nodeName?: string;
    nodeValue?: unknown;
    data?: unknown;
    target?: string;
    __zipOwner?: unknown;
  }
  type PseudoAttributes = Array<[string, string]>;
  interface PiSheetRecord {
    href: string;
    sheet: { href: string };
  }
  var prototypes = zipHost.__zipPrototypes as unknown as ZipPrototypes | undefined;
  var nodeProto = prototypes && prototypes.node;
  if (!nodeProto) {
    throw new Error('cannot find the Node prototype');
  }

  function instruction(node: unknown): PiNode {
    var value = node as PiNode;
    if (node === null || typeof node !== 'object' || value.nodeType !== 7) {
      throw new TypeError('Illegal invocation');
    }
    return value;
  }

  function dataOf(node: PiNode): string {
    var data = node.nodeValue;
    return data === null || data === undefined ? '' : String(data);
  }

  function isSpace(code: number): boolean {
    return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
  }

  // XML's Char production.
  function isChar(code: number): boolean {
    return (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff)
    );
  }

  // XML's NameStartChar production.
  function isNameStart(code: number): boolean {
    return (
      code === 0x3a ||
      code === 0x5f ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      (code >= 0xc0 && code <= 0xd6) ||
      (code >= 0xd8 && code <= 0xf6) ||
      (code >= 0xf8 && code <= 0x2ff) ||
      (code >= 0x370 && code <= 0x37d) ||
      (code >= 0x37f && code <= 0x1fff) ||
      (code >= 0x200c && code <= 0x200d) ||
      (code >= 0x2070 && code <= 0x218f) ||
      (code >= 0x2c00 && code <= 0x2fef) ||
      (code >= 0x3001 && code <= 0xd7ff) ||
      (code >= 0xf900 && code <= 0xfdcf) ||
      (code >= 0xfdf0 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0xeffff)
    );
  }

  // XML's NameChar production.
  function isNameChar(code: number): boolean {
    return (
      isNameStart(code) ||
      code === 0x2d ||
      code === 0x2e ||
      (code >= 0x30 && code <= 0x39) ||
      code === 0xb7 ||
      (code >= 0x300 && code <= 0x36f) ||
      (code >= 0x203f && code <= 0x2040)
    );
  }

  function width(code: number): number {
    return code > 0xffff ? 2 : 1;
  }

  function isName(text: string): boolean {
    if (text.length === 0) {
      return false;
    }
    var first = text.codePointAt(0)!;
    if (!isNameStart(first)) {
      return false;
    }
    var index = width(first);
    while (index < text.length) {
      var code = text.codePointAt(index)!;
      if (!isNameChar(code)) {
        return false;
      }
      index += width(code);
    }
    return true;
  }

  function isAllChar(text: string): boolean {
    var index = 0;
    while (index < text.length) {
      var code = text.codePointAt(index)!;
      if (!isChar(code)) {
        return false;
      }
      index += width(code);
    }
    return true;
  }

  var ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

  // Reads one Reference at `start` and returns its text and the index after it.
  function referenceAt(text: string, start: number): { value: string; end: number } | null {
    var end = text.indexOf(';', start + 1);
    if (end < 0) {
      return null;
    }
    var body = text.slice(start + 1, end);
    var value: string;
    if (body.charAt(0) === '#') {
      var hexadecimal = body.charAt(1) === 'x';
      var digits = body.slice(hexadecimal ? 2 : 1);
      var pattern = hexadecimal ? /^[0-9a-fA-F]+$/ : /^[0-9]+$/;
      if (!pattern.test(digits)) {
        return null;
      }
      var code = parseInt(digits, hexadecimal ? 16 : 10);
      if (!isChar(code)) {
        return null;
      }
      value = String.fromCodePoint(code);
    } else {
      if (!Object.prototype.hasOwnProperty.call(ENTITIES, body)) {
        return null;
      }
      value = ENTITIES[body]!;
    }
    return { value: value, end: end + 1 };
  }

  // Parses the whole data as PseudoAtts. Returns null on any violation.
  function parseData(data: string): PseudoAttributes | null {
    var attributes: PseudoAttributes = [];
    var seen = Object.create(null) as Record<string, boolean>;
    var index = 0;
    var length = data.length;
    for (;;) {
      while (index < length && isSpace(data.charCodeAt(index))) {
        index += 1;
      }
      if (index >= length) {
        return attributes;
      }
      var start = index;
      var first = data.codePointAt(index)!;
      if (!isNameStart(first)) {
        return null;
      }
      index += width(first);
      while (index < length) {
        var next = data.codePointAt(index)!;
        if (!isNameChar(next)) {
          break;
        }
        index += width(next);
      }
      var name = data.slice(start, index);
      if (seen[name]) {
        return null;
      }
      while (index < length && isSpace(data.charCodeAt(index))) {
        index += 1;
      }
      if (index >= length || data.charAt(index) !== '=') {
        return null;
      }
      index += 1;
      while (index < length && isSpace(data.charCodeAt(index))) {
        index += 1;
      }
      var quote = data.charAt(index);
      if (index >= length || (quote !== '"' && quote !== "'")) {
        return null;
      }
      index += 1;
      var value = '';
      for (;;) {
        if (index >= length) {
          return null;
        }
        var character = data.charAt(index);
        if (character === quote) {
          index += 1;
          break;
        }
        if (character === '<') {
          return null;
        }
        if (character === '&') {
          var reference = referenceAt(data, index);
          if (reference === null) {
            return null;
          }
          value += reference.value;
          index = reference.end;
          continue;
        }
        var code = data.codePointAt(index)!;
        if (!isChar(code)) {
          return null;
        }
        value += data.slice(index, index + width(code));
        index += width(code);
      }
      seen[name] = true;
      attributes.push([name, value]);
      if (index < length && !isSpace(data.charCodeAt(index))) {
        return null;
      }
    }
  }

  function attributesOf(node: PiNode): PseudoAttributes {
    var attributes = parseData(dataOf(node));
    return attributes === null ? [] : attributes;
  }

  function invalidCharacter() {
    return new DOMException(
      'The qualified name or the value of the attribute is not allowed.',
      'InvalidCharacterError',
    );
  }

  function escapeValue(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // Writes the whole data as PseudoAtts.
  //
  // A processing instruction wrapper carries its own `data` accessor, which
  // hides the one of `CharacterData.prototype`. The range module wraps that
  // prototype accessor and records a replacement of the whole data there, so
  // a write goes through it: a live range inside the data then collapses to
  // offset 0, as the standard says. The descriptor is read at call time
  // because the range module wraps the accessor after this module installs.
  function write(node: PiNode, attributes: PseudoAttributes): void {
    var parts: string[] = [];
    for (var index = 0; index < attributes.length; index += 1) {
      var attribute = attributes[index]!;
      parts.push(attribute[0] + '="' + escapeValue(attribute[1]) + '"');
    }
    var text = parts.join(' ');
    var data =
      globalThis.CharacterData &&
      Object.getOwnPropertyDescriptor(globalThis.CharacterData.prototype, 'data');
    if (data && typeof data.set === 'function') {
      data.set.call(node, text);
      return;
    }
    node.data = text;
  }

  function indexOf(attributes: PseudoAttributes, name: string): number {
    for (var index = 0; index < attributes.length; index += 1) {
      if (attributes[index]![0] === name) {
        return index;
      }
    }
    return -1;
  }

  // Collected first, then copied onto the ProcessingInstruction prototype
  // once that prototype exists below.
  var attributeMethods = Object.create(null) as Record<string, unknown>;

  function define(name: string, value: unknown): void {
    attributeMethods[name] = value;
  }

  define('getAttribute', function (this: PiNode, name: unknown) {
    instruction(this);
    var attributes = attributesOf(this);
    var position = indexOf(attributes, String(name));
    return position < 0 ? null : attributes[position]![1];
  });

  define('hasAttribute', function (this: PiNode, name: unknown) {
    instruction(this);
    return indexOf(attributesOf(this), String(name)) >= 0;
  });

  define('getAttributeNames', function (this: PiNode) {
    instruction(this);
    return attributesOf(this).map(function (attribute: [string, string]) {
      return attribute[0];
    });
  });

  define('setAttribute', function (this: PiNode, name: unknown, value: unknown) {
    instruction(this);
    var qualified = String(name);
    var text = String(value);
    if (!isName(qualified) || !isAllChar(text)) {
      throw invalidCharacter();
    }
    var attributes = attributesOf(this);
    var position = indexOf(attributes, qualified);
    if (position < 0) {
      attributes.push([qualified, text]);
    } else {
      attributes[position]![1] = text;
    }
    write(this, attributes);
  });

  define('removeAttribute', function (this: PiNode, name: unknown) {
    instruction(this);
    var qualified = String(name);
    var attributes = attributesOf(this);
    var position = indexOf(attributes, qualified);
    if (position < 0) {
      return;
    }
    attributes.splice(position, 1);
    write(this, attributes);
  });

  define('toggleAttribute', function (this: PiNode, name: unknown, force: unknown) {
    instruction(this);
    var qualified = String(name);
    if (!isName(qualified)) {
      throw invalidCharacter();
    }
    var attributes = attributesOf(this);
    var position = indexOf(attributes, qualified);
    if (position >= 0) {
      if (force !== undefined && force) {
        return true;
      }
      attributes.splice(position, 1);
      write(this, attributes);
      return false;
    }
    if (force !== undefined && !force) {
      return false;
    }
    attributes.push([qualified, '']);
    write(this, attributes);
    return true;
  });

  // A processing instruction is character data, so its prototype sits on
  // `CharacterData.prototype` and it inherits `deleteData`, `substringData`
  // and the other data methods, as the standard says. The class also answers
  // `instanceof` through the node type of the value.
  function ProcessingInstruction() {
    throw new TypeError('Illegal constructor');
  }
  var CHARACTER_DATA =
    globalThis.CharacterData !== undefined && globalThis.CharacterData.prototype !== undefined
      ? globalThis.CharacterData.prototype
      : nodeProto;
  ProcessingInstruction.prototype = Object.create(CHARACTER_DATA);
  for (var methodName in attributeMethods) {
    Object.defineProperty(ProcessingInstruction.prototype, methodName, {
      value: attributeMethods[methodName]!,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  Object.defineProperty(ProcessingInstruction.prototype, 'constructor', {
    value: ProcessingInstruction,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(ProcessingInstruction.prototype, 'target', {
    get: function (this: PiNode) {
      return instruction(this).nodeName;
    },
    enumerable: true,
    configurable: true,
  });
  // The wrapper builder reads this table, so a node of type 7 now takes this
  // prototype and inherits the character-data methods.
  if (prototypes) {
    prototypes.processingInstruction = ProcessingInstruction.prototype;
  }
  // A stylesheet processing instruction exposes a sheet whose href is the
  // decoded pseudo-attribute value. The object is stable while the data stays.
  var SHEETS = new WeakMap<object, PiSheetRecord>();
  Object.defineProperty(ProcessingInstruction.prototype, 'sheet', {
    get: function (this: PiNode) {
      var node = instruction(this);
      if (node.target !== 'xml-stylesheet') {
        return null;
      }
      var attributes = attributesOf(node);
      var position = indexOf(attributes, 'href');
      if (position < 0) {
        return null;
      }
      var href = attributes[position]![1];
      var cached = SHEETS.get(node);
      if (cached !== undefined && cached.href === href) {
        return cached.sheet;
      }
      var sheet = { href: href };
      SHEETS.set(node, { href: href, sheet: sheet });
      return sheet;
    },
    enumerable: true,
    configurable: true,
  });
  // `hasAttributes` is not a member of `Node` (the historical-features case
  // checks that), but a processing instruction reads its pseudo-attributes
  // with it, as its sibling attribute methods do.
  Object.defineProperty(ProcessingInstruction.prototype, 'hasAttributes', {
    value: function (this: PiNode) {
      instruction(this);
      return attributesOf(this).length > 0;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(ProcessingInstruction.prototype, Symbol.toStringTag, {
    value: 'ProcessingInstruction',
    configurable: true,
  });
  Object.defineProperty(ProcessingInstruction, Symbol.hasInstance, {
    value: function (value: unknown) {
      return value !== null && typeof value === 'object' && (value as PiNode).nodeType === 7;
    },
    configurable: true,
  });

  (globalThis as unknown as { ProcessingInstruction: unknown }).ProcessingInstruction =
    ProcessingInstruction;
  (
    zipHost as unknown as { __zipValidateProcessingInstruction: unknown }
  ).__zipValidateProcessingInstruction = function (
    target: unknown,
    data: unknown,
  ): [string, string] {
    var name = String(target);
    var text = String(data);
    if (!isName(name) || text.indexOf('?>') >= 0) {
      throw invalidCharacter();
    }
    return [name, text];
  };
})();
