import {
  isQuotedToken,
  parseTrackSize,
  parseTrackTemplate,
  lineNamesFromToken,
} from './grid-tracks';
import { WIDE, isCustomIdent, splitGridTokens, splitTopLevel } from './grid-tokens';
import { parseAreaCells, parseGridAreas } from './grid-lines';

export function parseTemplateAreasForm(text: string): Array<[string, string]> | null {
  var parts = splitTopLevel(text, '/');
  if (parts.length < 1 || parts.length > 2) return null;
  if (parts[0] === '') return null;
  var cols = 'none';
  if (parts.length === 2) {
    if (parts[1] === '') return null;
    if (parts[1]!.trim().toLowerCase() === 'none') return null;
    var parsedCols = parseTrackTemplate(parts[1]!, 'specified', null);
    if (parsedCols === null) return null;
    cols = parsedCols;
  }
  var tokens = splitGridTokens(parts[0]!);
  if (tokens.length === 0) return null;
  var index = 0;
  function readLineNames(): string[] | null {
    var names = lineNamesFromToken(tokens[index]!);
    if (names === null) return null;
    index++;
    return names;
  }
  var initialNames: string[] = [];
  if (index < tokens.length && tokens[index]!.charAt(0) === '[') {
    var leading = readLineNames();
    if (leading === null) return null;
    initialNames = leading;
  }
  var rows: Array<{ size: string; before: string[] }> = [];
  var areaRows: string[] = [];
  var trailingNames: string[] = [];
  var nextRowNames: string[] | null = null;
  while (index < tokens.length) {
    var token = tokens[index]!;
    if (!isQuotedToken(token)) return null;
    index++;
    var cells = parseAreaCells(token.slice(1, -1));
    if (cells === null) return null;
    if (areaRows.length > 0) {
      var previousCells = splitGridTokens(areaRows[areaRows.length - 1]!.slice(1, -1));
      if (previousCells.length !== cells.length) return null;
    }
    areaRows.push('"' + cells.join(' ') + '"');
    var before = rows.length === 0 ? initialNames : nextRowNames === null ? [] : nextRowNames;
    nextRowNames = null;
    var rowSize = 'auto';
    if (index < tokens.length) {
      var nextToken = tokens[index]!;
      if (nextToken.charAt(0) !== '[' && !isQuotedToken(nextToken)) {
        var parsedSize = parseTrackSize(nextToken, 'specified', null);
        if (parsedSize === null) return null;
        rowSize = parsedSize;
        index++;
      }
    }
    trailingNames = [];
    if (index < tokens.length && tokens[index]!.charAt(0) === '[') {
      var tail = readLineNames();
      if (tail === null) return null;
      trailingNames = tail;
    }
    if (index < tokens.length) {
      if (tokens[index]!.charAt(0) === '[') {
        var nextNames = readLineNames();
        if (nextNames === null) return null;
        nextRowNames = trailingNames.concat(nextNames);
        trailingNames = [];
        if (index >= tokens.length || !isQuotedToken(tokens[index]!)) return null;
      } else if (!isQuotedToken(tokens[index]!)) {
        return null;
      } else {
        nextRowNames = trailingNames;
        trailingNames = [];
      }
    }
    rows.push({ size: rowSize, before: before });
  }
  if (rows.length === 0) return null;
  var rowParts: string[] = [];
  for (var rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    var row = rows[rowIndex]!;
    if (row.before.length > 0) rowParts.push('[' + row.before.join(' ') + ']');
    rowParts.push(row.size);
  }
  if (trailingNames.length > 0) rowParts.push('[' + trailingNames.join(' ') + ']');
  return [
    ['grid-template-rows', rowParts.join(' ')],
    ['grid-template-columns', cols],
    ['grid-template-areas', areaRows.join(' ')],
  ];
}

export function gridTemplateShorthandValue(get: (longhand: string) => string): string {
  var rows = get('grid-template-rows');
  var cols = get('grid-template-columns');
  var areas = get('grid-template-areas');
  if (rows === '' || cols === '' || areas === '') return '';
  var values = [rows, cols, areas];
  var allWide = true;
  for (var wideIndex = 0; wideIndex < values.length; wideIndex++) {
    if (!WIDE.test(values[wideIndex]!.toLowerCase())) {
      allWide = false;
      break;
    }
  }
  if (allWide) {
    for (var sameIndex = 1; sameIndex < values.length; sameIndex++) {
      if (values[sameIndex] !== rows) return '';
    }
    return rows;
  }
  for (var mixIndex = 0; mixIndex < values.length; mixIndex++) {
    if (WIDE.test(values[mixIndex]!.toLowerCase())) return '';
  }
  if (rows === 'none' && cols === 'none' && areas === 'none') return 'none';
  if (areas === 'none') return rows + ' / ' + cols;
  if (rows === 'none') return '';
  var areaRows = splitGridTokens(parseGridAreas(areas) === null ? '' : parseGridAreas(areas)!);
  if (areaRows.length === 0) return '';
  var rowTokens = splitGridTokens(rows);
  var namesPositions: string[][] = [[]];
  var sizes: string[] = [];
  for (var index = 0; index < rowTokens.length; index++) {
    var token = rowTokens[index]!;
    if (token.charAt(0) === '[') {
      var names = lineNamesFromToken(token);
      if (names === null) return '';
      var slot = namesPositions[namesPositions.length - 1]!;
      for (var nameIndex = 0; nameIndex < names.length; nameIndex++) slot.push(names[nameIndex]!);
      continue;
    }
    var size = parseTrackSize(token, 'specified', null);
    if (size === null) return '';
    sizes.push(size);
    namesPositions.push([]);
  }
  if (sizes.length !== areaRows.length) return '';
  var parts: string[] = [];
  if (namesPositions[0]!.length > 0) parts.push('[' + namesPositions[0]!.join(' ') + ']');
  for (var rowIndex = 0; rowIndex < areaRows.length; rowIndex++) {
    parts.push(areaRows[rowIndex]!);
    if (sizes[rowIndex] !== 'auto') parts.push(sizes[rowIndex]!);
    var afterNames = namesPositions[rowIndex + 1]!;
    if (afterNames.length > 0) parts.push('[' + afterNames.join(' ') + ']');
  }
  var serialized = parts.join(' ');
  if (cols !== 'none') serialized += ' / ' + cols;
  return serialized;
}

export function gridAllShorthandValue(get: (longhand: string) => string): string {
  var rows = get('grid-template-rows');
  var cols = get('grid-template-columns');
  var areas = get('grid-template-areas');
  var autoRows = get('grid-auto-rows');
  var autoCols = get('grid-auto-columns');
  var flow = get('grid-auto-flow');
  var values = [rows, cols, areas, autoRows, autoCols, flow];
  for (var emptyIndex = 0; emptyIndex < values.length; emptyIndex++) {
    if (values[emptyIndex] === '') return '';
  }
  var allWide = true;
  for (var wideIndex = 0; wideIndex < values.length; wideIndex++) {
    if (!WIDE.test(values[wideIndex]!.toLowerCase())) {
      allWide = false;
      break;
    }
  }
  if (allWide) {
    for (var sameIndex = 1; sameIndex < values.length; sameIndex++) {
      if (values[sameIndex] !== rows) return '';
    }
    return rows;
  }
  for (var mixIndex = 0; mixIndex < values.length; mixIndex++) {
    if (WIDE.test(values[mixIndex]!.toLowerCase())) return '';
  }
  if (autoRows === 'auto' && autoCols === 'auto' && flow === 'row') {
    return gridTemplateShorthandValue(get);
  }
  if (flow === 'column' || flow === 'column dense') {
    if (cols !== 'none' || areas !== 'none' || autoRows !== 'auto') return '';
    var columnResult = rows + ' / auto-flow';
    if (flow === 'column dense') columnResult += ' dense';
    if (autoCols !== 'auto') columnResult += ' ' + autoCols;
    return columnResult;
  }
  if (flow === 'row' || flow === 'dense' || flow === 'row dense') {
    if (rows !== 'none' || areas !== 'none' || autoCols !== 'auto') return '';
    var rowResult = 'auto-flow';
    if (flow === 'dense' || flow === 'row dense') rowResult += ' dense';
    if (autoRows !== 'auto') rowResult += ' ' + autoRows;
    rowResult += ' / ' + cols;
    return rowResult;
  }
  return '';
}
