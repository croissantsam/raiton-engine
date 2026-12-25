import { WIDE, splitGridTokens, splitTopLevel, stripComments } from './grid-tokens';
import { impliedEnd, isSingleIdent, parseGridLine } from './grid-lines';
import { isQuotedToken, parseTrackList, parseTrackSize, parseTrackTemplate } from './grid-tracks';
import {
  gridAllShorthandValue,
  gridTemplateShorthandValue,
  parseTemplateAreasForm,
} from './grid-template-areas';

interface AutoFlowSide {
  hasAutoFlow: boolean;
  hasDense: boolean;
  rest: string[];
}

function readAutoFlowSide(text: string): AutoFlowSide | null {
  var tokens = splitGridTokens(text);
  var side: AutoFlowSide = { hasAutoFlow: false, hasDense: false, rest: [] };
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    var lower = token.toLowerCase();
    if (token.charAt(0) === '[' || isQuotedToken(token)) {
      side.rest.push(token);
      continue;
    }
    if (lower === 'auto-flow') {
      if (side.hasAutoFlow) return null;
      side.hasAutoFlow = true;
      continue;
    }
    if (lower === 'dense') {
      if (side.hasDense) return null;
      side.hasDense = true;
      continue;
    }
    side.rest.push(token);
  }
  return side;
}

var GRID_INITIAL_AUTO: Array<[string, string]> = [
  ['grid-auto-rows', 'auto'],
  ['grid-auto-columns', 'auto'],
  ['grid-auto-flow', 'row'],
];

export function expandGrid(text: string, lower: string): Array<[string, string]> | null {
  var parts = splitTopLevel(text, '/');
  if (parts.length < 1 || parts.length > 2) return null;
  for (var emptyIndex = 0; emptyIndex < parts.length; emptyIndex++) {
    if (parts[emptyIndex] === '') return null;
  }
  if (parts.length === 1) {
    if (lower !== 'none' && splitGridTokens(text).length > 0) {
      for (var onlyIndex = 0; onlyIndex < parts.length; onlyIndex++) {
        var onlyInfo = readAutoFlowSide(parts[onlyIndex]!);
        if (onlyInfo === null || onlyInfo.hasAutoFlow || onlyInfo.hasDense) return null;
      }
    }
    var onlyTemplate = expandGridShorthand('grid-template', text);
    if (onlyTemplate === null) return null;
    return onlyTemplate.concat(GRID_INITIAL_AUTO);
  }
  var left = readAutoFlowSide(parts[0]!);
  var right = readAutoFlowSide(parts[1]!);
  if (left === null || right === null) return null;
  if (left.hasDense && !left.hasAutoFlow) return null;
  if (right.hasDense && !right.hasAutoFlow) return null;
  if (left.hasAutoFlow && (right.hasAutoFlow || right.hasDense)) return null;
  if (right.hasAutoFlow && (left.hasAutoFlow || left.hasDense)) return null;
  if (right.hasAutoFlow) {
    var rowTemplate = parseTrackTemplate(parts[0]!, 'specified', null);
    if (rowTemplate === null) return null;
    var autoColumns = 'auto';
    if (right.rest.length > 0) {
      var parsedAutoColumns = parseTrackList(right.rest.join(' '), 'specified', null);
      if (parsedAutoColumns === null) return null;
      autoColumns = parsedAutoColumns;
    }
    return [
      ['grid-template-rows', rowTemplate],
      ['grid-template-columns', 'none'],
      ['grid-template-areas', 'none'],
      ['grid-auto-rows', 'auto'],
      ['grid-auto-columns', autoColumns],
      ['grid-auto-flow', right.hasDense ? 'column dense' : 'column'],
    ];
  }
  if (left.hasAutoFlow) {
    var columnTemplate = parseTrackTemplate(parts[1]!, 'specified', null);
    if (columnTemplate === null) return null;
    var autoRows = 'auto';
    if (left.rest.length > 0) {
      var parsedAutoRows = parseTrackList(left.rest.join(' '), 'specified', null);
      if (parsedAutoRows === null) return null;
      autoRows = parsedAutoRows;
    }
    return [
      ['grid-template-rows', 'none'],
      ['grid-template-columns', columnTemplate],
      ['grid-template-areas', 'none'],
      ['grid-auto-rows', autoRows],
      ['grid-auto-columns', 'auto'],
      ['grid-auto-flow', left.hasDense ? 'dense' : 'row'],
    ];
  }
  var template = expandGridShorthand('grid-template', text);
  if (template === null) return null;
  return template.concat(GRID_INITIAL_AUTO);
}

export function expandGridShorthand(name: string, text: string): Array<[string, string]> | null {
  var trimmed = stripComments(text).trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (name === 'grid') {
    if (WIDE.test(lower)) {
      return [
        ['grid-template-rows', lower],
        ['grid-template-columns', lower],
        ['grid-template-areas', lower],
        ['grid-auto-rows', lower],
        ['grid-auto-columns', lower],
        ['grid-auto-flow', lower],
      ];
    }
    if (/var\(|env\(|attr\(/i.test(lower)) return null;
    return expandGrid(trimmed, lower);
  }
  var names =
    name === 'grid-row'
      ? ['grid-row-start', 'grid-row-end']
      : name === 'grid-column'
        ? ['grid-column-start', 'grid-column-end']
        : name === 'grid-area'
          ? ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end']
          : name === 'grid-template'
            ? ['grid-template-rows', 'grid-template-columns', 'grid-template-areas']
            : null;
  if (names === null) return null;
  if (WIDE.test(lower)) {
    return names.map(function (longhand: string): [string, string] {
      return [longhand, lower];
    });
  }
  if (/var\(|env\(|attr\(/i.test(lower)) return null;
  if (name === 'grid-template') {
    if (lower === 'none') {
      return [
        ['grid-template-rows', 'none'],
        ['grid-template-columns', 'none'],
        ['grid-template-areas', 'none'],
      ];
    }
    var templateParts = splitTopLevel(trimmed, '/');
    if (templateParts.length > 2) return null;
    var firstTokens = splitGridTokens(templateParts[0]!);
    var hasString = false;
    for (var quoteIndex = 0; quoteIndex < firstTokens.length; quoteIndex++) {
      if (isQuotedToken(firstTokens[quoteIndex]!)) {
        hasString = true;
        break;
      }
    }
    if (hasString) return parseTemplateAreasForm(trimmed);
    if (templateParts.length !== 2) return null;
    if (templateParts[0] === '' || templateParts[1] === '') return null;
    var templateRows = parseTrackTemplate(templateParts[0]!, 'specified', null);
    var templateColumns = parseTrackTemplate(templateParts[1]!, 'specified', null);
    if (templateRows === null || templateColumns === null) return null;
    return [
      ['grid-template-rows', templateRows],
      ['grid-template-columns', templateColumns],
      ['grid-template-areas', 'none'],
    ];
  }
  var parts = splitTopLevel(trimmed, '/');
  if (name === 'grid-area') {
    if (parts.length < 1 || parts.length > 4) return null;
  } else if (parts.length < 1 || parts.length > 2) return null;
  var lines: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    if (parts[index] === '') return null;
    var line = parseGridLine(parts[index]!);
    if (line === null) return null;
    lines.push(line);
  }
  if (name === 'grid-row' || name === 'grid-column') {
    var start = lines[0]!;
    var end = lines.length === 2 ? lines[1]! : impliedEnd(start);
    return [
      [names[0]!, start],
      [names[1]!, end],
    ];
  }
  var rowStart = lines[0]!;
  var columnStart = lines.length >= 2 ? lines[1]! : isSingleIdent(rowStart) ? rowStart : 'auto';
  var rowEnd = lines.length >= 3 ? lines[2]! : impliedEnd(rowStart);
  var columnEnd = lines.length >= 4 ? lines[3]! : impliedEnd(columnStart);
  return [
    [names[0]!, rowStart],
    [names[1]!, columnStart],
    [names[2]!, rowEnd],
    [names[3]!, columnEnd],
  ];
}

export function gridShorthandValue(name: string, get: (longhand: string) => string): string {
  if (name === 'grid') return gridAllShorthandValue(get);
  if (name === 'grid-template') return gridTemplateShorthandValue(get);
  var names =
    name === 'grid-row'
      ? ['grid-row-start', 'grid-row-end']
      : name === 'grid-column'
        ? ['grid-column-start', 'grid-column-end']
        : name === 'grid-area'
          ? ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end']
          : null;
  if (names === null) return '';
  var values: string[] = [];
  for (var index = 0; index < names.length; index++) {
    var value = get(names[index]!);
    if (value === '') return '';
    values.push(value);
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
      if (values[sameIndex] !== values[0]) return '';
    }
    return values[0]!;
  }
  for (var mixIndex = 0; mixIndex < values.length; mixIndex++) {
    if (WIDE.test(values[mixIndex]!.toLowerCase())) return '';
  }
  if (name === 'grid-row' || name === 'grid-column') {
    var start = values[0]!;
    var end = values[1]!;
    if (end === impliedEnd(start)) return start;
    return start + ' / ' + end;
  }
  var rowStart = values[0]!;
  var columnStart = values[1]!;
  var rowEnd = values[2]!;
  var columnEnd = values[3]!;
  var impliedColumnStart = isSingleIdent(rowStart) ? rowStart : 'auto';
  var impliedRowEnd = impliedColumnStart;
  var impliedColumnEnd = isSingleIdent(columnStart) ? columnStart : 'auto';
  var components = [rowStart];
  if (!(
    columnStart === impliedColumnStart &&
    rowEnd === impliedRowEnd &&
    columnEnd === impliedColumnEnd
  )) {
    components.push(columnStart);
    if (!(rowEnd === impliedRowEnd && columnEnd === impliedColumnEnd)) {
      components.push(rowEnd);
      if (columnEnd !== impliedColumnEnd) components.push(columnEnd);
    }
  }
  return components.join(' / ');
}
