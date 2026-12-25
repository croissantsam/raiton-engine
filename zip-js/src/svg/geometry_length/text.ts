import { host as zipHost } from 'zip:host';
import type { SvgNode, TextChar, TextFont } from './types';
import { API } from './math';

// ----- SVGTextContentElement ------------------------------------------
export function textElements(element: SvgNode): boolean {
  var name = element.localName;
  return (
    name === 'text' ||
    name === 'tspan' ||
    name === 'textPath' ||
    name === 'tref' ||
    name === 'altGlyph'
  );
}
export function textContentOf(element: SvgNode): string {
  var text = element.textContent;
  return text === null || text === undefined ? '' : String(text);
}
export var SKIP_TEXT_CHARS: Record<string, boolean> = { desc: true, title: true, metadata: true };
export function notRendered(element: SvgNode): boolean {
  return (
    typeof zipHost.__zipSvgNotRendered === 'function' &&
    zipHost.__zipSvgNotRendered(element) === true
  );
}
export function charLength(character: TextChar): number {
  return typeof character.length === 'number' ? character.length : (character.advance as number);
}
export function numberOfChars(element: SvgNode): number {
  if (notRendered(element)) return 0;
  var total = 0;
  function walk(node: SvgNode | null | undefined): void {
    if (node === null || node === undefined) return;
    if (node.nodeType === 3) {
      var data = node.textContent;
      if (data !== null && data !== undefined) total += String(data).length;
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.nodeType === 1 && SKIP_TEXT_CHARS[node.localName] === true) return;
    var children = node.childNodes;
    if (children !== null && children !== undefined) {
      for (var i = 0; i < children.length; i++) walk(children[i]!);
    }
  }
  walk(element);
  return total;
}
export function textFontSize(element: SvgNode): TextFont {
  if (typeof zipHost.__zipSvgTextFont === 'function') {
    var font = zipHost.__zipSvgTextFont(element) as TextFont | null | undefined;
    if (font !== null && font !== undefined) return font;
  }
  return { size: 16, advance: 9.6 };
}
export function textCharsOf(element: SvgNode): TextChar[] {
  if (typeof zipHost.__zipSvgTextChars === 'function') {
    var chars = zipHost.__zipSvgTextChars(element) as TextChar[] | null | undefined;
    if (chars !== null && chars !== undefined) return chars;
  }
  return [];
}
export function indexSizeError(message: string): Error {
  return new globalThis.DOMException(message, 'IndexSizeError');
}
export function unsignedLong(value: unknown): number {
  var number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return number >>> 0;
}
export function validateCharIndex(element: SvgNode, charnum: unknown): number {
  var index = unsignedLong(charnum);
  var count = numberOfChars(element);
  if (index >= count) {
    throw indexSizeError('The character index is out of range.');
  }
  return index;
}
export function validateSubstring(
  element: SvgNode,
  charnum: unknown,
  nchars: unknown,
): { index: number; length: number } {
  var index = validateCharIndex(element, charnum);
  var count = unsignedLong(nchars);
  var total = numberOfChars(element);
  var length = Math.min(count, total - index);
  return { index: index, length: length };
}

/** Installs the SVGTextContentElement methods on the shared API. */
export function installTextMethods(): void {
  API.installMethod(
    'getNumberOfChars',
    function (element) {
      return textElements(element);
    },
    function () {
      return numberOfChars(this);
    },
  );
  API.installMethod(
    'getComputedTextLength',
    function (element) {
      return textElements(element);
    },
    function () {
      if (notRendered(this)) return 0;
      var chars = textCharsOf(this);
      var total = 0;
      for (var index = 0; index < chars.length; index++) total += charLength(chars[index]!);
      return total;
    },
  );
  API.installMethod(
    'getSubStringLength',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown, nchars: unknown) {
      var span = validateSubstring(this, charnum, nchars);
      if (span.length === 0) return 0;
      var chars = textCharsOf(this);
      var total = 0;
      for (
        var index = span.index;
        index < span.index + span.length && index < chars.length;
        index++
      ) {
        total += charLength(chars[index]!);
      }
      return total;
    },
  );
  API.installMethod(
    'getStartPositionOfChar',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown) {
      var index = validateCharIndex(this, charnum);
      var chars = textCharsOf(this);
      if (index < chars.length) {
        return zipHost.__zipSvgMakePoint(chars[index]!.x, chars[index]!.y);
      }
      var font = textFontSize(this);
      return zipHost.__zipSvgMakePoint(index * font.advance, 0);
    },
  );
  API.installMethod(
    'getEndPositionOfChar',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown) {
      var index = validateCharIndex(this, charnum);
      var chars = textCharsOf(this);
      if (index < chars.length) {
        return zipHost.__zipSvgMakePoint(chars[index]!.endX, chars[index]!.endY);
      }
      var font = textFontSize(this);
      return zipHost.__zipSvgMakePoint((index + 1) * font.advance, 0);
    },
  );
  API.installMethod(
    'getExtentOfChar',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown) {
      var index = validateCharIndex(this, charnum);
      var chars = textCharsOf(this);
      if (index < chars.length) {
        var box = chars[index]!.box;
        if (typeof globalThis.DOMRect === 'function') {
          return new globalThis.DOMRect(box.x, box.y, box.width, box.height);
        }
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      }
      var font = textFontSize(this);
      var x = index * font.advance;
      var y = -font.size * 0.8;
      if (typeof globalThis.DOMRect === 'function') {
        return new globalThis.DOMRect(x, y, font.advance, font.size);
      }
      return { x: x, y: y, width: font.advance, height: font.size };
    },
  );
  API.installMethod(
    'getRotationOfChar',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown) {
      var index = validateCharIndex(this, charnum);
      var chars = textCharsOf(this);
      return index < chars.length ? chars[index]!.rotation : 0;
    },
  );
  API.installMethod(
    'selectSubString',
    function (element) {
      return textElements(element);
    },
    function (charnum: unknown, nchars: unknown) {
      var span = validateSubstring(this, charnum, nchars);
      var nodes: SvgNode[] = [];
      function collect(node: SvgNode | null | undefined): void {
        if (node === null || node === undefined) return;
        if (node.nodeType === 3) {
          nodes.push(node);
          return;
        }
        if (node.nodeType !== 1 && node.nodeType !== 11) return;
        if (
          node.nodeType === 1 &&
          (node.localName === 'desc' || node.localName === 'title' || node.localName === 'metadata')
        )
          return;
        var children = node.childNodes;
        if (children !== null && children !== undefined) {
          for (var i = 0; i < children.length; i++) collect(children[i]!);
        }
      }
      collect(this);
      function locate(index: number): { node: SvgNode; offset: number } | null {
        var seen = 0;
        for (var i = 0; i < nodes.length; i++) {
          var length = String(nodes[i]!.textContent || '').length;
          if (index <= seen + length) {
            return { node: nodes[i]!, offset: Math.max(0, index - seen) };
          }
          seen += length;
        }
        if (nodes.length > 0) {
          var last = nodes[nodes.length - 1]!;
          return { node: last, offset: String(last.textContent || '').length };
        }
        return null;
      }
      var start = locate(span.index);
      var end = locate(span.index + span.length);
      if (start === null || end === null) return;
      var view = this.ownerDocument && this.ownerDocument.defaultView;
      var selection = view && typeof view.getSelection === 'function' ? view.getSelection() : null;
      if (!selection && typeof globalThis.getSelection === 'function') {
        selection = globalThis.getSelection();
      }
      if (selection && typeof selection.setBaseAndExtent === 'function') {
        selection.setBaseAndExtent(
          start.node as unknown as Node,
          start.offset,
          end.node as unknown as Node,
          end.offset,
        );
      }
    },
  );
  API.installMethod(
    'getCharNumAtPosition',
    function (element) {
      return textElements(element);
    },
    function (point: unknown) {
      if (point === null || point === undefined) return -1;
      var x = Number((point as { x?: unknown }).x),
        y = Number((point as { y?: unknown }).y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
      var chars = textCharsOf(this);
      var fallbackFont = textFontSize(this);
      for (var index = 0; index < chars.length; index++) {
        var character = chars[index]!;
        var box = character.box;
        if (
          character.endX !== undefined &&
          character.endY !== undefined &&
          (character.rotation || 0) !== 0
        ) {
          var font = character.run && character.run.font ? character.run.font : fallbackFont;
          var ascent = font.size * 0.8;
          var descent = font.size * 0.2;
          var radians = ((character.rotation || 0) * Math.PI) / 180;
          var dirX = Math.cos(radians),
            dirY = Math.sin(radians);
          var normalX = -dirY,
            normalY = dirX;
          var relX = x - character.x,
            relY = y - character.y;
          var along = relX * dirX + relY * dirY;
          var normal = relX * normalX + relY * normalY;
          var advance = character.advance as number;
          if (!(advance > 0)) {
            var deltaX = character.endX - character.x;
            var deltaY = character.endY - character.y;
            advance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
          }
          if (
            along >= -0.001 &&
            along <= advance + 0.001 &&
            normal >= -ascent - 0.001 &&
            normal <= descent + 0.001
          ) {
            return index;
          }
          continue;
        }
        if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) {
          return index;
        }
      }
      return -1;
    },
  );
}
