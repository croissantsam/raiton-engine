// Side-effect installation of the DOM interface helpers, part 4.
// index.ts imports the parts in order, so each patch runs in source order.
import { plainGet, plainHas } from './core-types';
import {
  OPTION_SELECTED,
  OPTION_SELECTED_DIRTY,
  SELECT_DEFAULTS,
  SELECT_NONE_STATE,
  htmlLong,
  indexError,
} from './form-state';
import type { El } from './focus-inert';
import { define, htmlInterface } from './interfaces-core';
import { getter, setter } from './focus-helpers';
import { optionTextOf } from './form-controls';
import {
  childElementsOf,
  isHtmlTag,
  optionListOf,
  optionSelected,
  syncSelectedContent,
  tableCollection,
} from './select-tables';
import {
  insertSectionAtTop,
  isTableSection,
  optionPrototype,
  rowCellsOf,
  sectionRowsOf,
  tableBodies,
  tableCaption,
  tableFoot,
  tableHead,
  tableRowsOf,
} from './select-output';

// `HTMLTitleElement.text` is the text of the direct text children only, so
// a comment or an element child does not add to it. It lives on the HTML
// title prototype, not on `Element.prototype`, so SVG elements do not get a
// `text` member.
var titlePrototype = htmlInterface('HTMLTitleElement').prototype;
getter(titlePrototype, 'text', function () {
  if (!isHtmlTag(this, 'title')) return undefined;
  var text = '';
  var children = this.childNodes;
  for (var index = 0; index < children.length; index++) {
    var child = children[index];
    if (child!.nodeType === 3 || child!.nodeType === 4) {
      text += String((child as unknown as El)!['data']);
    }
  }
  return text;
});

setter(titlePrototype, 'text', function (value) {
  if (!isHtmlTag(this, 'title')) return;
  while (this.firstChild !== null && this.firstChild !== undefined) {
    this.removeChild(this.firstChild);
  }
  var text = value === null || value === undefined ? '' : String(value);
  if (text !== '') {
    var document_ = this.ownerDocument;
    if (
      document_ !== null &&
      document_ !== undefined &&
      typeof document_.createTextNode === 'function'
    ) {
      this.appendChild(document_.createTextNode(text));
    }
  }
});

getter(Element.prototype, 'caption', function () {
  if (!isHtmlTag(this, 'table')) return undefined;
  return tableCaption(this);
});

setter(Element.prototype, 'caption', function (value) {
  if (!isHtmlTag(this, 'table')) return;
  var table = this;
  var existing = tableCaption(table);
  if (value === null || value === undefined) {
    if (existing !== null) existing!.parentNode!.removeChild(existing!);
    return;
  }
  if (!isHtmlTag(value as unknown as El, 'caption')) {
    throw new TypeError(
      "Failed to set the 'caption' property on 'HTMLTableElement': " +
        "The provided value is not of type 'HTMLTableCaptionElement'.",
    );
  }
  if (existing !== null) existing!.parentNode!.removeChild(existing!);
  table.insertBefore(value as unknown as Node, table.firstChild);
});

define(Element.prototype, 'createCaption', function createCaption() {
  if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
  var existing = tableCaption(this);
  if (existing !== null) return existing;
  var caption = this.ownerDocument.createElement('caption');
  this.insertBefore(caption, this.firstChild);
  return caption;
});

define(Element.prototype, 'deleteCaption', function deleteCaption() {
  if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
  var existing = tableCaption(this);
  if (existing !== null) existing!.parentNode!.removeChild(existing!);
});

getter(Element.prototype, 'tHead', function () {
  if (!isHtmlTag(this, 'table')) return undefined;
  return tableHead(this);
});

setter(Element.prototype, 'tHead', function (value) {
  if (!isHtmlTag(this, 'table')) return;
  var table = this;
  var existing = tableHead(table);
  if (value === null || value === undefined) {
    if (existing !== null) existing!.parentNode!.removeChild(existing!);
    return;
  }
  if (!isTableSection(value as unknown as El)) {
    throw new TypeError(
      "Failed to set the 'tHead' property on 'HTMLTableElement': " +
        "The provided value is not of type 'HTMLTableSectionElement'.",
    );
  }
  if (!isHtmlTag(value as unknown as El, 'thead')) {
    throw new DOMException(
      "Failed to set the 'tHead' property on 'HTMLTableElement': The provided value is not a thead element.",
      'HierarchyRequestError',
    );
  }
  if (value === existing) return;
  if (existing !== null) existing!.parentNode!.removeChild(existing!);
  insertSectionAtTop(table, value as unknown as El);
});

define(Element.prototype, 'createTHead', function createTHead() {
  if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
  var existing = tableHead(this);
  if (existing !== null) return existing;
  var head = this.ownerDocument.createElement('thead');
  insertSectionAtTop(this, head as unknown as El);
  return head;
});

define(Element.prototype, 'deleteTHead', function deleteTHead() {
  if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
  var existing = tableHead(this);
  if (existing !== null) existing!.parentNode!.removeChild(existing!);
});

getter(Element.prototype, 'tFoot', function () {
  if (!isHtmlTag(this, 'table')) return undefined;
  return tableFoot(this);
});

setter(Element.prototype, 'tFoot', function (value) {
  if (!isHtmlTag(this, 'table')) return;
  var table = this;
  var existing = tableFoot(table);
  if (value === null || value === undefined) {
    if (existing !== null) existing!.parentNode!.removeChild(existing!);
    return;
  }
  if (!isTableSection(value as unknown as El)) {
    throw new TypeError(
      "Failed to set the 'tFoot' property on 'HTMLTableElement': " +
        "The provided value is not of type 'HTMLTableSectionElement'.",
    );
  }
  if (!isHtmlTag(value as unknown as El, 'tfoot')) {
    throw new DOMException(
      "Failed to set the 'tFoot' property on 'HTMLTableElement': The provided value is not a tfoot element.",
      'HierarchyRequestError',
    );
  }
  if (value === existing) return;
  if (existing !== null) existing!.parentNode!.removeChild(existing!);
  table.appendChild(value as unknown as Node);
});

define(Element.prototype, 'createTFoot', function createTFoot() {
  if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
  var existing = tableFoot(this);
  if (existing !== null) return existing;
  var foot = this.ownerDocument.createElement('tfoot');
  this.appendChild(foot);
  return foot;
});

define(Element.prototype, 'deleteTFoot', function deleteTFoot() {
  if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
  var existing = tableFoot(this);
  if (existing !== null) existing!.parentNode!.removeChild(existing!);
});

define(Element.prototype, 'createTBody', function createTBody() {
  if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
  var body = this.ownerDocument.createElement('tbody');
  var children = this.children;
  var lastBody = null;
  for (var index = 0; index < children.length; index++) {
    if (isHtmlTag(children[index]! as unknown as El, 'tbody')) lastBody = children[index];
  }
  if (lastBody !== null) this.insertBefore(body, lastBody!.nextSibling);
  else this.appendChild(body);
  return body;
});

getter(Element.prototype, 'tBodies', function () {
  if (!isHtmlTag(this, 'table')) return undefined;
  var table = this;
  return tableCollection(table, 'tBodies', function () {
    return tableBodies(table);
  });
});

getter(Element.prototype, 'rows', function () {
  if (this === null || typeof this !== 'object') return undefined;
  var element = this;
  if (isHtmlTag(element, 'table')) {
    return tableCollection(element, 'rows', function () {
      return tableRowsOf(element);
    });
  }
  if (isTableSection(element)) {
    return tableCollection(element, 'rows', function () {
      return sectionRowsOf(element);
    });
  }
  return undefined;
});

define(Element.prototype, 'insertRow', function insertRow(index: number) {
  if (!isHtmlTag(this, 'table') && !isTableSection(this)) {
    throw new TypeError('Illegal invocation');
  }
  var element = this;
  var isTable = isHtmlTag(element, 'table');
  var rows = isTable ? tableRowsOf(element) : sectionRowsOf(element);
  var at = htmlLong(index, -1);
  if (at < -1 || at > rows.length) throw indexError(at as unknown as number, rows.length);
  var row = element.ownerDocument.createElement('tr');
  if (isTable) {
    if (at === -1 || at === rows.length) {
      var section: El | null = null;
      if (rows.length > 0) {
        section = rows[rows.length - 1]!.parentNode as unknown as El;
      } else {
        var bodies = tableBodies(element);
        if (bodies.length > 0) section = bodies[bodies.length - 1]!;
        else {
          section = element.ownerDocument.createElement('tbody') as unknown as El;
          element.appendChild(section as unknown as Node);
        }
      }
      section!.appendChild(row);
    } else {
      var reference = rows[at];
      reference!.parentNode!.insertBefore(row, reference as unknown as Node | null);
    }
  } else if (at === -1 || at === rows.length) {
    element.appendChild(row);
  } else {
    element.insertBefore(row, rows[at] as unknown as Node | null);
  }
  return row;
});

define(Element.prototype, 'deleteRow', function deleteRow(index: number) {
  if (!isHtmlTag(this, 'table') && !isTableSection(this)) {
    throw new TypeError('Illegal invocation');
  }
  var element = this;
  var rows = isHtmlTag(element, 'table') ? tableRowsOf(element) : sectionRowsOf(element);
  var at = htmlLong(index, 0);
  if (at < -1 || at >= rows.length) throw indexError(at as unknown as number, rows.length);
  if (at === -1) {
    if (rows.length === 0) return;
    at = rows.length - 1;
  }
  var row = rows[at];
  if (row!.parentNode !== null && row!.parentNode !== undefined) {
    row!.parentNode.removeChild(row as unknown as Node);
  }
});

getter(Element.prototype, 'cells', function () {
  if (!isHtmlTag(this, 'tr')) return undefined;
  var row = this;
  return tableCollection(row, 'cells', function () {
    return rowCellsOf(row);
  });
});

define(Element.prototype, 'insertCell', function insertCell(index: number) {
  if (!isHtmlTag(this, 'tr')) throw new TypeError('Illegal invocation');
  var row = this;
  var cells = rowCellsOf(row);
  var at = htmlLong(index, -1);
  if (at < -1 || at > cells.length) throw indexError(at as unknown as number, cells.length);
  var cell = row.ownerDocument.createElement('td');
  if (at === -1 || at === cells.length) row.appendChild(cell);
  else row.insertBefore(cell, cells[at]!);
  return cell;
});

define(Element.prototype, 'deleteCell', function deleteCell(index: number) {
  if (!isHtmlTag(this, 'tr')) throw new TypeError('Illegal invocation');
  var row = this;
  var cells = rowCellsOf(row);
  var at = htmlLong(index, 0);
  if (at < -1 || at >= cells.length) throw indexError(at as unknown as number, cells.length);
  if (at === -1) {
    if (cells.length === 0) return;
    at = cells.length - 1;
  }
  var cell = cells[at];
  if (cell!.parentNode !== null && cell!.parentNode !== undefined) {
    cell!.parentNode.removeChild(cell!);
  }
});

getter(Element.prototype, 'rowIndex', function () {
  if (!isHtmlTag(this, 'tr')) return undefined;
  var row = this;
  var parent = row.parentNode;
  if (
    parent === null ||
    parent === undefined ||
    (!isHtmlTag(parent, 'table') && !isTableSection(parent))
  ) {
    return -1;
  }
  var table: El | null = parent;
  while (table !== null && table !== undefined && !isHtmlTag(table, 'table')) {
    table = table.parentNode as unknown as El | null;
  }
  if (table === null || table === undefined) return -1;
  var rows = tableRowsOf(table);
  for (var index = 0; index < rows.length; index++) {
    if (rows[index] === row) return index;
  }
  return -1;
});

getter(Element.prototype, 'sectionRowIndex', function () {
  if (!isHtmlTag(this, 'tr')) return undefined;
  var row = this;
  var parent = row.parentNode;
  if (parent === null || parent === undefined) return -1;
  var rows;
  if (isHtmlTag(parent, 'table')) {
    rows = childElementsOf(parent, function (child: El) {
      return isHtmlTag(child, 'tr');
    });
  } else if (isTableSection(parent)) {
    rows = sectionRowsOf(parent);
  } else {
    return -1;
  }
  for (var index = 0; index < rows.length; index++) {
    if (rows[index] === row) return index;
  }
  return -1;
});

getter(Element.prototype, 'cellIndex', function () {
  if (!isHtmlTag(this, 'td') && !isHtmlTag(this, 'th')) return undefined;
  var cell = this;
  var parent = cell.parentNode;
  if (!isHtmlTag(parent!, 'tr')) return -1;
  var cells = rowCellsOf(parent!);
  for (var index = 0; index < cells.length; index++) {
    if (cells[index] === cell) return index;
  }
  return -1;
});

getter(Element.prototype, 'selected', function () {
  if (this.localName !== 'option') return undefined;
  return optionSelected(this);
});

setter(Element.prototype, 'selected', function (value) {
  if (this.localName !== 'option') return;
  if (SELECT_DEFAULTS.has(this) === false) {
    SELECT_DEFAULTS.set(this, plainHas(this, 'selected'));
  }
  OPTION_SELECTED_DIRTY.add(this);
  OPTION_SELECTED.set(this, Boolean(value));
  if (value) {
    var parent = this.parentNode;
    while (parent !== null && parent !== undefined && parent.localName !== 'select') {
      parent = parent.parentNode;
    }
    if (parent !== null && parent !== undefined) {
      SELECT_NONE_STATE.delete(parent);
      if (plainHas(parent, 'multiple') !== true) {
        var siblings = optionListOf(parent);
        for (var index = 0; index < siblings.length; index++) {
          if ((siblings[index] as unknown) !== (this as unknown)) {
            OPTION_SELECTED.set(siblings[index]!, false);
          }
        }
      }
      syncSelectedContent(parent);
    }
  } else {
    var owner = this.parentNode;
    while (owner !== null && owner !== undefined && owner.localName !== 'select') {
      owner = owner.parentNode;
    }
    if (owner !== null && owner !== undefined) syncSelectedContent(owner);
  }
});

getter(optionPrototype, 'text', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'option') {
    return undefined;
  }
  return optionTextOf(this);
});

setter(optionPrototype, 'text', function (value) {
  if (this === null || typeof this !== 'object' || this.localName !== 'option') return;
  while (this.firstChild !== null && this.firstChild !== undefined) {
    this.removeChild(this.firstChild);
  }
  var text = value === null || value === undefined ? '' : String(value);
  if (text !== '') {
    var document_ = this.ownerDocument;
    if (
      document_ !== null &&
      document_ !== undefined &&
      typeof document_.createTextNode === 'function'
    ) {
      this.appendChild(document_.createTextNode(text));
    }
  }
});

getter(optionPrototype, 'label', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'option') {
    return undefined;
  }
  var label = plainGet(this, 'label');
  return label !== null ? String(label) : optionTextOf(this);
});

setter(optionPrototype, 'label', function (value) {
  if (this === null || typeof this !== 'object' || this.localName !== 'option') return;
  this.setAttribute('label', value === null ? '' : String(value));
});
