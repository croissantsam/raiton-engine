import { host as zipHost } from 'zip:host';
import type { InnerNode } from './helpers';
import { cssSupports } from '../../../../shared/css-supports';
import { supportsCondition } from '../../../../shared/supports-condition';
import {
  HTML,
  isHtml,
  inlineDeclaration,
  inheritedInline,
  BLOCK_TAGS,
  NO_DISPLAY_TAGS,
  TABLE_TAGS,
  SVG_NO_DISPLAY,
  PRE_TAGS,
  defaultDisplay,
  displayOf,
  visibilityOf,
  whiteSpaceOf,
  textTransformOf,
  langOf,
  stylesheetDeclaration,
  pseudoTextTransform,
  transformText,
} from './helpers';

(function () {
  'use strict';

  var HTML = 'http://www.w3.org/1999/xhtml';

  if (
    (zipHost as unknown as { __zipInnerTextInstalled?: boolean }).__zipInnerTextInstalled === true
  ) {
    return;
  }
  (zipHost as unknown as { __zipInnerTextInstalled?: boolean }).__zipInnerTextInstalled = true;

  // The one CSS interface question the suite asks: whether `display` takes a
  // value of this engine. The values the collection steps handle are listed.
  if (globalThis.CSS === undefined || globalThis.CSS === null) {
    var DISPLAY_VALUES: Record<string, boolean> = {
      none: true,
      block: true,
      inline: true,
      'inline-block': true,
      flex: true,
      'inline-flex': true,
      grid: true,
      'inline-grid': true,
      contents: true,
      table: true,
      'inline-table': true,
      'table-row': true,
      'table-row-group': true,
      'table-cell': true,
      'table-caption': true,
      'flow-root': true,
      'list-item': true,
    };
    function declarationSupported(name: string, value: unknown): boolean {
      var lower = name.toLowerCase();
      if (lower === 'display') {
        return DISPLAY_VALUES[String(value).trim().toLowerCase()] === true;
      }
      return cssSupports(lower, value);
    }
    globalThis.CSS = {
      supports: function (property: unknown, value?: unknown) {
        if (arguments.length < 2) {
          return supportsCondition(String(property), declarationSupported);
        }
        return declarationSupported(String(property), value);
      },
    } as unknown as typeof CSS;
  }

  if (
    globalThis.CSS !== undefined &&
    globalThis.CSS !== null &&
    typeof globalThis.CSS.escape !== 'function'
  ) {
    globalThis.CSS.escape = function escape(value: unknown) {
      var string = String(value);
      var length = string.length;
      var result = '';
      for (var index = 0; index < length; index++) {
        var code = string.charCodeAt(index);
        if (code === 0) {
          result += '\uFFFD';
          continue;
        }
        if (
          (code >= 0x0001 && code <= 0x001f) ||
          code === 0x007f ||
          (index === 0 && code >= 0x0030 && code <= 0x0039) ||
          (index === 1 && code >= 0x0030 && code <= 0x0039 && string.charCodeAt(0) === 0x002d)
        ) {
          result += '\\' + code.toString(16) + ' ';
          continue;
        }
        if (index === 0 && length === 1 && code === 0x002d) {
          result += '\\' + string.charAt(index);
          continue;
        }
        if (
          code >= 0x0080 ||
          code === 0x002d ||
          code === 0x005f ||
          (code >= 0x0030 && code <= 0x0039) ||
          (code >= 0x0041 && code <= 0x005a) ||
          (code >= 0x0061 && code <= 0x007a)
        ) {
          result += string.charAt(index);
          continue;
        }
        result += '\\' + string.charAt(index);
      }
      return result;
    };
  }

  interface BuilderState {
    text: string;
    space: boolean;
    breaks: number;
    repeat: boolean;
    anchor: boolean;
    firstLineTransform: string;
    firstLineWidthZero: boolean;
    firstLineDone: boolean;
    firstLetterTransform: string;
    firstLetterDone: boolean;
    flushSpace(): void;
    flushBreaks(): void;
    softBreak(count: number): void;
    hardBreak(): void;
    character(character: string): void;
    raw(text: string): void;
    atomic(text: string): void;
  }

  // The builder of one rendered text: it keeps a pending collapsible space and
  // a pending block break, so whitespace collapses across element boundaries
  // and blank lines merge with the break of the next block.
  function Builder(this: BuilderState) {
    this.text = '';
    this.space = false;
    this.breaks = 0;
    this.repeat = false;
    this.anchor = false;
    this.firstLineTransform = '';
    this.firstLineWidthZero = false;
    this.firstLineDone = false;
    this.firstLetterTransform = '';
    this.firstLetterDone = false;
  }

  Builder.prototype.flushSpace = function (this: BuilderState) {
    if (!this.space) return;
    this.space = false;
    if (this.breaks > 0) return;
    if (this.text === '') {
      if (this.anchor) {
        this.text += ' ';
        this.anchor = false;
      }
      return;
    }
    var last = this.text.charAt(this.text.length - 1);
    if (last === '\n') return;
    if (last === ' ' && !this.repeat) return;
    this.text += ' ';
    this.repeat = false;
  };

  Builder.prototype.flushBreaks = function (this: BuilderState) {
    if (this.breaks > 0) {
      var count = this.breaks;
      this.breaks = 0;
      if (this.text !== '') {
        for (var index = 0; index < count; index++) this.text += '\n';
      }
      this.space = false;
    }
    this.repeat = false;
  };

  Builder.prototype.softBreak = function (this: BuilderState, count: number) {
    this.space = false;
    this.anchor = false;
    if (this.text === '') return;
    if (count > this.breaks) this.breaks = count;
  };

  Builder.prototype.hardBreak = function (this: BuilderState) {
    this.space = false;
    this.flushBreaks();
    this.text += '\n';
    this.repeat = false;
    this.anchor = false;
  };

  Builder.prototype.character = function (this: BuilderState, character: string) {
    this.flushSpace();
    this.flushBreaks();
    this.text += character;
    this.repeat = false;
    this.anchor = false;
  };

  Builder.prototype.raw = function (this: BuilderState, text: string) {
    this.space = false;
    this.flushBreaks();
    this.text += text;
    this.repeat = false;
    this.anchor = text === '';
  };

  Builder.prototype.atomic = function (this: BuilderState, text: string) {
    this.flushSpace();
    this.flushBreaks();
    if (text !== '') {
      this.text += text;
      this.anchor = false;
    } else {
      this.anchor = true;
    }
    this.space = false;
    this.repeat = true;
  };

  function addText(
    builder: BuilderState,
    raw: unknown,
    mode: string,
    transform: string,
    element: InnerNode,
  ) {
    var text = String(raw);
    if (builder.firstLetterTransform !== '' && !builder.firstLetterDone && text !== '') {
      var letterMatch = /^(\s*)([\s\S])/.exec(text);
      if (letterMatch !== null) {
        var firstLetter = letterMatch[2]!;
        text =
          letterMatch[1] +
          transformText(firstLetter, builder.firstLetterTransform, element) +
          text.slice(letterMatch[0].length);
        builder.firstLetterDone = true;
      }
    }
    if (builder.firstLineTransform !== '' && !builder.firstLineDone && text !== '') {
      if (builder.firstLineWidthZero) {
        var breakIndex = text.search(/[ \t\n\r\f]/);
        if (breakIndex < 0) {
          text = transformText(text, builder.firstLineTransform, element);
        } else {
          text =
            transformText(text.slice(0, breakIndex), builder.firstLineTransform, element) +
            text.slice(breakIndex);
        }
        builder.firstLineDone = true;
      } else {
        var newlineIndex = text.indexOf('\n');
        if (newlineIndex < 0) {
          text = transformText(text, builder.firstLineTransform, element);
        } else {
          text =
            transformText(text.slice(0, newlineIndex), builder.firstLineTransform, element) +
            text.slice(newlineIndex);
          builder.firstLineDone = true;
        }
      }
    }
    text = transformText(text, transform, element);
    var index;
    if (mode === 'pre' || mode === 'pre-wrap' || mode === 'break-spaces') {
      for (index = 0; index < text.length; index++) {
        var character = text.charAt(index);
        if (character === '\n') {
          builder.space = false;
          builder.flushBreaks();
          builder.text += '\n';
          builder.repeat = false;
          builder.anchor = false;
        } else {
          builder.character(character);
        }
      }
      return;
    }
    var collapseLines = mode === 'normal' || mode === 'nowrap';
    for (index = 0; index < text.length; index++) {
      var current = text.charAt(index);
      if (
        current === ' ' ||
        current === '\t' ||
        current === '\f' ||
        current === '\r' ||
        (current === '\n' && collapseLines)
      ) {
        if (!builder.space) builder.space = true;
      } else if (current === '\n') {
        builder.space = false;
        builder.flushBreaks();
        builder.text += '\n';
        builder.repeat = false;
        builder.anchor = false;
      } else {
        builder.character(current);
      }
    }
  }

  function trimEnds(text: string) {
    return text.replace(/^[ \t\n]+/, '').replace(/[ \t\n]+$/, '');
  }

  function isAtomicDisplay(display: string) {
    return display === 'inline-block' || display === 'inline-flex' || display === 'inline-grid';
  }

  function isBlockDisplay(display: string) {
    return (
      display === 'block' ||
      display === 'list-item' ||
      display === 'flow-root' ||
      display === 'table-row' ||
      display === 'table-row-group' ||
      display === 'table-cell' ||
      display === 'table-caption' ||
      display === 'table-column-group' ||
      display === 'table-column' ||
      display === 'table'
    );
  }

  function isTableDisplay(display: string) {
    return display === 'table' || display === 'inline-table';
  }

  function isFlexDisplay(display: string) {
    return display === 'flex' || display === 'grid';
  }

  var IGNORED_CONTENT: Record<string, boolean> = {
    input: true,
    textarea: true,
    iframe: true,
    audio: true,
    video: true,
    canvas: true,
    object: true,
    img: true,
    embed: true,
    applet: true,
    noscript: true,
    template: true,
    param: true,
    track: true,
    source: true,
    frame: true,
    frameset: true,
    applet2: true,
  };

  function collectChildren(builder: BuilderState, element: InnerNode) {
    var children = element.childNodes;
    for (var index = 0; index < children.length; index++) {
      collectNode(builder, children[index]!);
    }
  }

  function collectNode(builder: BuilderState, node: InnerNode) {
    if (node.nodeType === 3) {
      var parent = node.parentNode;
      if (parent === null || parent === undefined || parent.nodeType !== 1) return;
      if (visibilityOf(parent) !== 'visible') return;
      addText(
        builder,
        node.data === undefined || node.data === null ? '' : String(node.data),
        whiteSpaceOf(parent),
        textTransformOf(parent),
        parent,
      );
      return;
    }
    if (node.nodeType === 1) {
      collectElement(builder, node);
    }
  }

  function isCaption(tag: string, display: string) {
    return tag === 'caption' || display === 'table-caption';
  }

  function isRow(tag: string, display: string) {
    return tag === 'tr' || display === 'table-row';
  }

  function isRowGroup(tag: string, display: string) {
    return tag === 'thead' || tag === 'tbody' || tag === 'tfoot' || display === 'table-row-group';
  }

  function isCell(tag: string, display: string) {
    return tag === 'td' || tag === 'th' || display === 'table-cell';
  }

  function cellText(cell: InnerNode) {
    var builder = new (Builder as unknown as new () => BuilderState)();
    collectChildren(builder, cell);
    return trimEnds(builder.text);
  }

  function rowText(row: InnerNode) {
    var cells: string[] = [];
    var children = row.childNodes;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.nodeType !== 1 || child.namespaceURI !== HTML) continue;
      var tag = String(child.localName || '').toLowerCase();
      var display = displayOf(child);
      if (display === 'none') continue;
      if (isCell(tag, display)) cells.push(cellText(child));
    }
    return cells.join('\t');
  }

  function collectTableRows(element: InnerNode, rows: string[]) {
    var children = element.childNodes;
    var anonymousCells: string[] = [];
    function flushAnonymousCells() {
      if (anonymousCells.length > 0) {
        rows.push(anonymousCells.join('\t'));
        anonymousCells = [];
      }
    }
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.nodeType !== 1 || child.namespaceURI !== HTML) continue;
      var tag = String(child.localName || '').toLowerCase();
      var display = displayOf(child);
      if (display === 'none') continue;
      if (isCaption(tag, display)) {
        flushAnonymousCells();
        rows.push(cellText(child));
        continue;
      }
      if (isRow(tag, display)) {
        flushAnonymousCells();
        rows.push(rowText(child));
        continue;
      }
      if (isRowGroup(tag, display) || isTableDisplay(display)) {
        flushAnonymousCells();
        collectTableRows(child, rows);
        continue;
      }
      if (isCell(tag, display)) {
        anonymousCells.push(cellText(child));
      }
    }
    flushAnonymousCells();
  }

  function tableContent(table: InnerNode) {
    var rows: string[] = [];
    collectTableRows(table, rows);
    return rows.join('\n');
  }

  function collectSelectChildren(builder: BuilderState, parent: InnerNode) {
    var children = parent.childNodes;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.nodeType !== 1 || child.namespaceURI !== HTML) continue;
      var tag = String(child.localName || '').toLowerCase();
      if (tag === 'option') {
        builder.softBreak(1);
        collectElement(builder, child);
        builder.softBreak(1);
      } else if (tag === 'optgroup') {
        builder.softBreak(1);
        collectSelectChildren(builder, child);
        builder.softBreak(1);
      } else {
        collectSelectChildren(builder, child);
      }
    }
  }

  function collectSelect(builder: BuilderState, element: InnerNode) {
    collectSelectChildren(builder, element);
  }

  function collectDetails(builder: BuilderState, element: InnerNode) {
    var open = element.hasAttribute && element.hasAttribute('open');
    var summary: InnerNode | null = null;
    if (!open) {
      var children = element.childNodes;
      for (var index = 0; index < children.length; index++) {
        var child = children[index]!;
        if (
          child.nodeType === 1 &&
          child.namespaceURI === HTML &&
          String(child.localName || '').toLowerCase() === 'summary'
        ) {
          summary = child;
          break;
        }
      }
    }
    builder.softBreak(1);
    if (open) {
      collectChildren(builder, element);
    } else if (summary !== null && displayOf(summary) !== 'none') {
      collectChildren(builder, summary);
    }
    builder.softBreak(1);
  }

  function collectElement(builder: BuilderState, element: InnerNode) {
    if (element.namespaceURI !== HTML) {
      var svgTag = String(element.localName || '');
      if (SVG_NO_DISPLAY[svgTag] === true) return;
      collectChildren(builder, element);
      return;
    }
    var tag = String(element.localName || '').toLowerCase();
    var display = displayOf(element);
    if (display === 'none') return;

    if (tag === 'br') {
      if (visibilityOf(element) === 'visible') builder.hardBreak();
      return;
    }
    if (IGNORED_CONTENT[tag] === true) {
      if (visibilityOf(element) !== 'visible') return;
      if (isBlockDisplay(display)) {
        builder.softBreak(1);
        builder.softBreak(1);
      } else {
        builder.atomic('');
      }
      return;
    }
    if (tag === 'select') {
      collectSelect(builder, element);
      return;
    }
    if (tag === 'details') {
      collectDetails(builder, element);
      return;
    }
    if (tag === 'hr') {
      builder.softBreak(1);
      collectChildren(builder, element);
      builder.softBreak(1);
      return;
    }
    if (tag === 'svg') {
      collectChildren(builder, element);
      return;
    }

    var visible = visibilityOf(element) === 'visible';

    if (display === 'contents') {
      collectChildren(builder, element);
      return;
    }

    if (isTableDisplay(display)) {
      var content = tableContent(element);
      if (display === 'inline-table') {
        builder.atomic(trimEnds(content));
      } else {
        if (visible) builder.softBreak(1);
        if (content !== '') builder.raw(content);
        if (visible) builder.softBreak(1);
      }
      return;
    }

    if (isFlexDisplay(display)) {
      if (visible) builder.softBreak(1);
      var items = element.childNodes;
      for (var at = 0; at < items.length; at++) {
        var item = items[at]!;
        if (item.nodeType !== 1) continue;
        if (visible) builder.softBreak(1);
        collectElement(builder, item);
        if (visible) builder.softBreak(1);
      }
      if (visible) builder.softBreak(1);
      return;
    }

    if (tag === 'p' && display !== 'none') {
      if (visible) builder.softBreak(2);
      collectChildren(builder, element);
      if (visible) builder.softBreak(2);
      return;
    }

    if (isAtomicDisplay(display)) {
      var inner = new (Builder as unknown as new () => BuilderState)();
      collectChildren(inner, element);
      builder.atomic(trimEnds(inner.text));
      return;
    }

    var float = inlineDeclaration(element, 'float');
    var position = inlineDeclaration(element, 'position');
    var block =
      isBlockDisplay(display) ||
      (display === 'inline' &&
        ((float !== '' && float !== 'none') || position === 'absolute' || position === 'fixed'));

    if (block) {
      if (visible) builder.softBreak(1);
      collectChildren(builder, element);
      if (visible) builder.softBreak(1);
      return;
    }

    collectChildren(builder, element);
  }

  function rawText(element: InnerNode) {
    var text = element.textContent;
    return text === null || text === undefined ? '' : String(text);
  }

  function renderedText(element: InnerNode) {
    if (!isHtml(element)) return undefined;
    var display = displayOf(element);
    if (display === 'none') return rawText(element);
    var tag = String(element.localName || '').toLowerCase();
    if (tag === 'source') return rawText(element);
    if (tag === 'br') return '';
    if (isRow(tag, display)) return rowText(element);
    var builder = new (Builder as unknown as new () => BuilderState)();
    builder.firstLetterTransform = pseudoTextTransform(element, 'first-letter');
    builder.firstLineTransform = pseudoTextTransform(element, 'first-line');
    var width = inlineDeclaration(element, 'width');
    builder.firstLineWidthZero = width === '0' || width === '0px';
    collectElement(builder, element);
    return builder.text;
  }

  function lineNodes(doc: Document, text: string, emptyTextNode: boolean) {
    var nodes: Node[] = [];
    if (text === '') {
      if (emptyTextNode) nodes.push(doc.createTextNode(''));
      return nodes;
    }
    var lines = String(text).split(/\r\n|\r|\n/);
    for (var index = 0; index < lines.length; index++) {
      if (index > 0) nodes.push(doc.createElement('br'));
      if (lines[index] !== '') nodes.push(doc.createTextNode(lines[index]!));
    }
    return nodes;
  }

  function stringValue(value: unknown) {
    return value === null ? '' : String(value);
  }

  Object.defineProperty(Element.prototype, 'innerText', {
    get: function () {
      return renderedText(this);
    },
    set: function (value) {
      if (!isHtml(this)) return;
      var doc = this.ownerDocument;
      var text = stringValue(value);
      while (this.firstChild !== null) this.removeChild(this.firstChild);
      if (text === '') return;
      var nodes = lineNodes(doc, text, false);
      for (var index = 0; index < nodes.length; index++) {
        this.appendChild(nodes[index]);
      }
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(Element.prototype, 'outerText', {
    get: function () {
      return renderedText(this);
    },
    set: function (value) {
      if (!isHtml(this)) return;
      var parent = this.parentNode;
      if (parent === null || parent === undefined || parent.nodeType === 9) {
        throw new DOMException(
          'The element has no parent that can replace it.',
          'NoModificationAllowedError',
        );
      }
      var doc = this.ownerDocument;
      var text = stringValue(value);
      var nodes = lineNodes(doc, text, true);
      var prev = this.previousSibling;
      var next = this.nextSibling;
      var start = null;
      var end = null;
      if (
        prev !== null &&
        prev !== undefined &&
        prev.nodeType === 3 &&
        nodes.length > 0 &&
        nodes[0]!.nodeType === 3
      ) {
        (prev as Text).data = String((prev as Text).data) + String((nodes[0] as Text).data);
        start = prev;
        nodes.shift();
      }
      for (var index = 0; index < nodes.length; index++) {
        var inserted = nodes[index];
        parent.insertBefore(inserted, this);
        if (start === null) start = inserted;
        end = inserted;
      }
      if (end === null) end = start;
      if (
        next !== null &&
        next !== undefined &&
        next.nodeType === 3 &&
        end !== null &&
        end.nodeType === 3
      ) {
        end.data = String(end.data) + String(next.data);
        parent.removeChild(next);
      }
      parent.removeChild(this);
    },
    enumerable: true,
    configurable: true,
  });
})();
