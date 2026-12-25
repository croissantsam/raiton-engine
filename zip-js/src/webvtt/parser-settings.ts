// WebVTT timestamp, cue setting and region setting parsers. The file parser in
// `parser.ts` calls these while it collects blocks.

import type { ParsedCue, ParsedRegion } from './parser';

const VTT_SPACE = /[ \t\f\r\n]/;
const SPACE_SPLIT = /[ \t\f\r\n]+/;
const DIGITS = /^\d+$/;

export function isVttSpace(ch: string): boolean {
  return VTT_SPACE.test(ch);
}

interface Cursor {
  input: string;
  position: number;
}

function collectDigits(cursor: Cursor): string {
  const start = cursor.position;
  while (cursor.position < cursor.input.length) {
    const code = cursor.input.charCodeAt(cursor.position);
    if (code < 0x30 || code > 0x39) {
      break;
    }
    cursor.position += 1;
  }
  return cursor.input.slice(start, cursor.position);
}

function skipSpaces(cursor: Cursor): void {
  while (cursor.position < cursor.input.length) {
    const ch = cursor.input.charAt(cursor.position);
    if (!isVttSpace(ch)) {
      break;
    }
    cursor.position += 1;
  }
}

function collectTimestamp(cursor: Cursor): number | null {
  if (cursor.position >= cursor.input.length) {
    return null;
  }
  if (!DIGITS.test(cursor.input.charAt(cursor.position))) {
    return null;
  }
  let mostSignificantIsHours = false;
  let first = collectDigits(cursor);
  let value1 = Number(first);
  if (first.length !== 2 || value1 > 59) {
    mostSignificantIsHours = true;
  }
  if (cursor.position >= cursor.input.length || cursor.input.charAt(cursor.position) !== ':') {
    return null;
  }
  cursor.position += 1;
  first = collectDigits(cursor);
  if (first.length !== 2) {
    return null;
  }
  let value2 = Number(first);
  let value3: number;
  if (
    mostSignificantIsHours ||
    (cursor.position < cursor.input.length && cursor.input.charAt(cursor.position) === ':')
  ) {
    if (cursor.position >= cursor.input.length || cursor.input.charAt(cursor.position) !== ':') {
      return null;
    }
    cursor.position += 1;
    const secondsText = collectDigits(cursor);
    if (secondsText.length !== 2) {
      return null;
    }
    value3 = Number(secondsText);
  } else {
    value3 = value2;
    value2 = value1;
    value1 = 0;
  }
  if (cursor.position >= cursor.input.length || cursor.input.charAt(cursor.position) !== '.') {
    return null;
  }
  cursor.position += 1;
  const millisText = collectDigits(cursor);
  if (millisText.length !== 3) {
    return null;
  }
  const millis = Number(millisText);
  if (value2 > 59 || value3 > 59) {
    return null;
  }
  return value1 * 3600 + value2 * 60 + value3 + millis / 1000;
}

export function parseTimestampText(text: string): number | null {
  const cursor: Cursor = { input: text, position: 0 };
  const seconds = collectTimestamp(cursor);
  if (seconds === null || cursor.position !== text.length) {
    return null;
  }
  return seconds;
}

export function parsePercentageString(value: string): number | null {
  if (!/^\d+(?:\.\d+)?%$/.test(value)) {
    return null;
  }
  const number = Number(value.slice(0, -1));
  if (!isFinite(number) || number < 0 || number > 100) {
    return null;
  }
  return number === 0 ? 0 : number;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function parseLineNumber(text: string): number | null {
  if (text === '' || !/^[-.\d]*$/.test(text)) {
    return null;
  }
  if (text.slice(1).includes('-')) {
    return null;
  }
  if ((text.match(/\./g)?.length ?? 0) > 1) {
    return null;
  }
  if (text.includes('.') && !/\d\.\d/.test(text)) {
    return null;
  }
  const number = Number(text);
  if (!isFinite(number)) {
    return null;
  }
  return normalizeZero(number);
}

function parseCueSetting(
  cue: ParsedCue,
  name: string,
  value: string,
  regions: ParsedRegion[],
): void {
  switch (name) {
    case 'region': {
      let found: string | null = null;
      for (let index = regions.length - 1; index >= 0; index -= 1) {
        if (regions[index]?.id === value) {
          found = value;
          break;
        }
      }
      cue.region = found;
      break;
    }
    case 'vertical':
      if (value === 'rl' || value === 'lr') {
        cue.vertical = value;
      }
      break;
    case 'line': {
      const comma = value.indexOf(',');
      const linepos = comma < 0 ? value : value.slice(0, comma);
      const linealign = comma < 0 ? null : value.slice(comma + 1);
      if (!/\d/.test(linepos)) {
        return;
      }
      let number: number | null;
      const percent = linepos.endsWith('%');
      if (percent) {
        number = parsePercentageString(linepos);
      } else {
        number = parseLineNumber(linepos);
      }
      if (number === null) {
        return;
      }
      let alignment: string | null = null;
      if (linealign === 'start' || linealign === 'center' || linealign === 'end') {
        alignment = linealign;
      } else if (linealign !== null) {
        return;
      }
      if (alignment !== null) {
        cue.lineAlign = alignment;
      }
      cue.line = number;
      cue.snapToLines = !percent;
      break;
    }
    case 'position': {
      const comma = value.indexOf(',');
      const colpos = comma < 0 ? value : value.slice(0, comma);
      const colalign = comma < 0 ? null : value.slice(comma + 1);
      const number = parsePercentageString(colpos);
      if (number === null) {
        return;
      }
      let alignment: string | null = null;
      if (colalign === 'line-left' || colalign === 'center' || colalign === 'line-right') {
        alignment = colalign;
      } else if (colalign !== null) {
        return;
      }
      if (alignment !== null) {
        cue.positionAlign = alignment;
      }
      cue.position = number;
      break;
    }
    case 'size': {
      const number = parsePercentageString(value);
      if (number !== null) {
        cue.size = number;
      }
      break;
    }
    case 'align':
      if (
        value === 'start' ||
        value === 'center' ||
        value === 'end' ||
        value === 'left' ||
        value === 'right'
      ) {
        cue.align = value;
      }
      break;
    default:
      break;
  }
}

function parseSettings(cue: ParsedCue, remainder: string, regions: ParsedRegion[]): void {
  for (const setting of remainder.split(SPACE_SPLIT)) {
    const colon = setting.indexOf(':');
    if (colon <= 0 || colon === setting.length - 1) {
      continue;
    }
    parseCueSetting(cue, setting.slice(0, colon), setting.slice(colon + 1), regions);
  }
}

export function parseCueTimingsAndSettings(
  line: string,
  cue: ParsedCue,
  regions: ParsedRegion[],
): boolean {
  const cursor: Cursor = { input: line, position: 0 };
  skipSpaces(cursor);
  const start = collectTimestamp(cursor);
  if (start === null) {
    return false;
  }
  cue.startTime = start;
  skipSpaces(cursor);
  if (cursor.input.slice(cursor.position, cursor.position + 3) !== '-->') {
    return false;
  }
  cursor.position += 3;
  skipSpaces(cursor);
  const end = collectTimestamp(cursor);
  if (end === null) {
    return false;
  }
  cue.endTime = end;
  parseSettings(cue, cursor.input.slice(cursor.position), regions);
  return true;
}

export function applyRegionSetting(region: ParsedRegion, name: string, value: string): void {
  switch (name) {
    case 'id':
      region.id = value;
      break;
    case 'width': {
      const number = parsePercentageString(value);
      if (number !== null) {
        region.width = number;
      }
      break;
    }
    case 'lines': {
      if (DIGITS.test(value)) {
        region.lines = Number(value) >>> 0;
      }
      break;
    }
    case 'regionanchor':
    case 'viewportanchor': {
      const comma = value.indexOf(',');
      if (comma < 0) {
        return;
      }
      const x = parsePercentageString(value.slice(0, comma));
      const y = parsePercentageString(value.slice(comma + 1));
      if (x === null || y === null) {
        return;
      }
      if (name === 'regionanchor') {
        region.regionAnchorX = x;
        region.regionAnchorY = y;
      } else {
        region.viewportAnchorX = x;
        region.viewportAnchorY = y;
      }
      break;
    }
    case 'scroll':
      if (value === 'up') {
        region.scroll = 'up';
      }
      break;
    default:
      break;
  }
}

export function parseRegionSettings(region: ParsedRegion, input: string): void {
  for (const setting of input.split(SPACE_SPLIT)) {
    const colon = setting.indexOf(':');
    if (colon <= 0 || colon === setting.length - 1) {
      continue;
    }
    applyRegionSetting(region, setting.slice(0, colon), setting.slice(colon + 1));
  }
}
