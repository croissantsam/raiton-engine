// Grid navigation for focusgroups on HTML and CSS tables.
import type { El } from './focus-inert';
import { plainGet } from './core-types';
import { elementChildren, composedParent } from './focusgroup-model';
import type { GridAxisMode } from './focusgroup-model';
import { isFocusgroupItem } from './focusgroup-items';
import type { GroupSpec } from './focusgroup-items';
import { directionOf, physicalKey } from './focusgroup-direction';

interface GridCell {
  element: El;
  item: El | null;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

interface Grid {
  cells: GridCell[];
  byItem: Map<El, GridCell>;
  byElement: Map<El, GridCell>;
  occupy: Map<number, GridCell>;
  maxRow: number;
  maxCol: number;
}

var GRID_WIDTH = 4096;

function gridKey(row: number, col: number): number {
  return row * GRID_WIDTH + col;
}

function displayOf(element: El): string {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return '';
    var style = globalThis.getComputedStyle(element as unknown as Element);
    if (style === null || style === undefined) return '';
    var value = '';
    if (typeof style.getPropertyValue === 'function') {
      value = String(style.getPropertyValue('display') || '').trim();
    }
    if (value === '' && typeof (style as unknown as { display?: string }).display === 'string') {
      value = String((style as unknown as { display?: string }).display).trim();
    }
    return value;
  } catch (error) {
    return '';
  }
}

function spanAttribute(element: El, name: string): number {
  var raw = element.getAttribute === undefined ? null : element.getAttribute(name);
  if (raw === null || raw === undefined) return 1;
  var value = parseInt(String(raw), 10);
  if (isNaN(value) || value < 1) return 1;
  if (value > 1000) return 1000;
  return value;
}

function isHtmlTable(element: El): boolean {
  return element.localName === 'table';
}

function isCssTable(element: El): boolean {
  var display = displayOf(element);
  return display === 'table' || display === 'inline-table';
}

function nearestTableAncestor(element: El): El | null {
  var current = composedParent(element);
  var guard = 0;
  while (current !== null && guard < 512) {
    if (isHtmlTable(current) || isCssTable(current)) return current;
    current = composedParent(current);
    guard++;
  }
  return null;
}

// A fast check for a grid cell that names a non-negative tabindex. A
// `getComputedStyle` call per cell is slow on a large table; the attribute
// checks cover the state the grid cases use, and anything else falls back to
// the full focusability test.
function quickFocusable(element: El): El | null {
  if (element['disabled'] === true) return null;
  if (plainGet(element, 'hidden') !== null || plainGet(element, 'inert') !== null) {
    return null;
  }
  var raw = plainGet(element, 'tabindex');
  if (raw !== null && raw !== undefined) {
    var text = String(raw).trim();
    var match = /^([+-]?\d+)/.exec(text);
    if (match !== null) {
      var value = parseInt(match[1]!, 10);
      if (!isNaN(value) && value >= 0) return element;
    }
  }
  return null;
}

function firstFocusableItem(element: El, fast: boolean): El | null {
  if (fast) {
    var quick = quickFocusable(element);
    if (quick !== null) return quick;
  } else if (isFocusgroupItem(element)) {
    return element;
  }
  var children = elementChildren(element);
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    var item = firstFocusableItem(child, fast);
    if (item !== null) return item;
  }
  return null;
}

function gridRowsHtml(root: El): El[][] {
  var rows: El[] = [];
  var collectRects = function (node: El, depth: number): void {
    if (depth > 64) return;
    var children = elementChildren(node);
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.localName === 'tr') {
        rows.push(child);
        continue;
      }
      if (child.localName === 'table') continue;
      collectRects(child, depth + 1);
    }
  };
  collectRects(root, 0);
  var gridRows: El[][] = [];
  for (var ri = 0; ri < rows.length; ri++) {
    var cells: El[] = [];
    var rowChildren = elementChildren(rows[ri]!);
    for (var ci = 0; ci < rowChildren.length; ci++) {
      var cell = rowChildren[ci]!;
      if (cell.localName === 'td' || cell.localName === 'th') cells.push(cell);
    }
    gridRows.push(cells);
  }
  return gridRows;
}

function gridRowsCss(root: El): El[][] {
  var canBeRow = function (element: El): boolean {
    var name = element.localName;
    if (name === 'table' || name === 'tr' || name === 'td' || name === 'th') return false;
    return displayOf(element) === 'table-row';
  };
  var canBeCell = function (element: El): boolean {
    var name = element.localName;
    if (name === 'table' || name === 'tr' || name === 'td' || name === 'th') return false;
    return displayOf(element) === 'table-cell';
  };
  var rows: El[] = [];
  var collectRows = function (node: El, depth: number): void {
    if (depth > 64) return;
    var children = elementChildren(node);
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (isHtmlTable(child) || (isCssTable(child) && child !== root)) continue;
      if (canBeRow(child)) {
        rows.push(child);
        continue;
      }
      collectRows(child, depth + 1);
    }
  };
  collectRows(root, 0);
  var out: El[][] = [];
  for (var ri = 0; ri < rows.length; ri++) {
    var cells: El[] = [];
    var rowChildren = elementChildren(rows[ri]!);
    for (var ci = 0; ci < rowChildren.length; ci++) {
      if (canBeCell(rowChildren[ci]!)) cells.push(rowChildren[ci]!);
    }
    out.push(cells);
  }
  return out;
}

function buildGrid(root: El): Grid | null {
  var rows: El[][] | null = null;
  var useSpan = false;
  if (isHtmlTable(root)) {
    rows = gridRowsHtml(root);
    useSpan = true;
  } else if (isCssTable(root)) {
    rows = gridRowsCss(root);
  }
  if (rows === null || rows.length === 0) return null;
  var grid: Grid = {
    cells: [],
    byItem: new Map<El, GridCell>(),
    byElement: new Map<El, GridCell>(),
    occupy: new Map<number, GridCell>(),
    maxRow: -1,
    maxCol: -1,
  };
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r]!;
    var col = 0;
    for (var i = 0; i < row.length; i++) {
      var element = row[i]!;
      while (grid.occupy.has(gridKey(r, col))) col++;
      var rowSpan = useSpan ? spanAttribute(element, 'rowspan') : 1;
      var colSpan = useSpan ? spanAttribute(element, 'colspan') : 1;
      if (col + colSpan > GRID_WIDTH) colSpan = Math.max(1, GRID_WIDTH - col);
      var cell: GridCell = {
        element: element,
        item: firstFocusableItem(element, true),
        row: r,
        col: col,
        rowSpan: rowSpan,
        colSpan: colSpan,
      };
      grid.cells.push(cell);
      grid.byElement.set(element, cell);
      if (cell.item !== null) grid.byItem.set(cell.item, cell);
      for (var rr = r; rr < Math.min(r + rowSpan, rows.length); rr++) {
        for (var cc = col; cc < col + colSpan; cc++) {
          grid.occupy.set(gridKey(rr, cc), cell);
          if (rr > grid.maxRow) grid.maxRow = rr;
          if (cc > grid.maxCol) grid.maxCol = cc;
        }
      }
      col += colSpan;
    }
  }
  if (grid.cells.length < 2 || grid.maxRow < 0 || grid.maxCol < 0) return null;
  return grid;
}

function cellOfActive(grid: Grid, active: El, root: El): GridCell | null {
  var direct = grid.byItem.get(active);
  if (direct !== undefined) return direct;
  var current = composedParent(active);
  var guard = 0;
  while (current !== null && current !== root && guard < 512) {
    var byElement = grid.byElement.get(current);
    if (byElement !== undefined) return byElement;
    current = composedParent(current);
    guard++;
  }
  return null;
}

function targetInCell(cell: GridCell | undefined, active: El): El | null {
  if (cell === undefined) return null;
  if (cell.item === null) return null;
  if (cell.item === active) return null;
  return cell.item;
}

function scanRow(
  grid: Grid,
  row: number,
  startCol: number,
  endCol: number,
  step: number,
  active: El,
): El | null {
  var col = startCol;
  while (step > 0 ? col <= endCol : col >= endCol) {
    var target = targetInCell(grid.occupy.get(gridKey(row, col)), active);
    if (target !== null) return target;
    col += step;
  }
  return null;
}

function scanColumn(
  grid: Grid,
  col: number,
  startRow: number,
  endRow: number,
  step: number,
  active: El,
): El | null {
  var row = startRow;
  while (step > 0 ? row <= endRow : row >= endRow) {
    var target = targetInCell(grid.occupy.get(gridKey(row, col)), active);
    if (target !== null) return target;
    row += step;
  }
  return null;
}

function wrap(value: number, limit: number): number {
  return ((value % limit) + limit) % limit;
}

function moveInGrid(
  grid: Grid,
  cell: GridCell,
  horizontal: boolean,
  forward: boolean,
  mode: GridAxisMode,
  active: El,
): El | null {
  if (horizontal) {
    if (forward) {
      var right = scanRow(grid, cell.row, cell.col + cell.colSpan, grid.maxCol, 1, active);
      if (right !== null) return right;
      if (mode === 'wrap') return scanRow(grid, cell.row, 0, grid.maxCol, 1, active);
      if (mode === 'flow') {
        var nextRow = cell.row + 1 > grid.maxRow ? 0 : cell.row + 1;
        return scanRow(grid, nextRow, 0, grid.maxCol, 1, active);
      }
      return null;
    }
    var left = scanRow(grid, cell.row, cell.col - 1, 0, -1, active);
    if (left !== null) return left;
    if (mode === 'wrap') return scanRow(grid, cell.row, grid.maxCol, 0, -1, active);
    if (mode === 'flow') {
      var prevRow = cell.row - 1 < 0 ? grid.maxRow : cell.row - 1;
      return scanRow(grid, prevRow, grid.maxCol, 0, -1, active);
    }
    return null;
  }
  if (forward) {
    var down = scanColumn(grid, cell.col, cell.row + cell.rowSpan, grid.maxRow, 1, active);
    if (down !== null) return down;
    if (mode === 'wrap') return scanColumn(grid, cell.col, 0, grid.maxRow, 1, active);
    if (mode === 'flow') {
      var nextCol = cell.col + 1;
      var guard = 0;
      while (guard <= grid.maxCol) {
        if (nextCol > grid.maxCol) nextCol = 0;
        var found = scanColumn(grid, nextCol, 0, grid.maxRow, 1, active);
        if (found !== null) return found;
        nextCol++;
        guard++;
      }
    }
    return null;
  }
  var up = scanColumn(grid, cell.col, cell.row - 1, 0, -1, active);
  if (up !== null) return up;
  if (mode === 'wrap') return scanColumn(grid, cell.col, grid.maxRow, 0, -1, active);
  if (mode === 'flow') {
    var prevCol = cell.col - 1;
    var backGuard = 0;
    while (backGuard <= grid.maxCol) {
      if (prevCol < 0) prevCol = grid.maxCol;
      var seen = scanColumn(grid, prevCol, grid.maxRow, 0, -1, active);
      if (seen !== null) return seen;
      prevCol--;
      backGuard++;
    }
  }
  return null;
}

export function moveGrid(group: GroupSpec, active: El, key: string): El | null {
  var modes = group.tokens.grid;
  if (modes === undefined) return null;
  var grid = buildGrid(group.root);
  if (grid === null) return null;
  var cell = cellOfActive(grid, active, group.root);
  if (cell === null) return null;
  var physical = physicalKey(key);
  if (physical === null) return null;
  var direction = directionOf(active, physical);
  if (direction === null) return null;
  var mode = direction.inlineAxis ? modes.inline : modes.block;
  return moveInGrid(grid, cell, direction.inlineAxis, direction.forward, mode, active);
}
