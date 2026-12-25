// The WebVTT file parser. A track's `.vtt` resource goes through this parser to
// a list of cue records and regions. The block collection follows the WebVTT
// parsing algorithm, including header blocks, STYLE, REGION and NOTE blocks,
// cue identifiers and the recovery rules for bad timings.

import { parseCueTimingsAndSettings, parseRegionSettings } from './parser-settings';

export interface ParsedCue {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
  region: string | null;
  vertical: string;
  snapToLines: boolean;
  line: number | 'auto';
  lineAlign: string;
  position: number | 'auto';
  positionAlign: string;
  size: number;
  align: string;
  pauseOnExit: boolean;
}

export interface ParsedRegion {
  id: string;
  width: number;
  lines: number;
  regionAnchorX: number;
  regionAnchorY: number;
  viewportAnchorX: number;
  viewportAnchorY: number;
  scroll: string;
}

export interface ParsedFile {
  valid: boolean;
  cues: ParsedCue[];
  regions: ParsedRegion[];
  styles: string[];
}

// Normalizes the line endings, strips the byte order mark and replaces NUL.
export function normalizeVtt(text: string): string {
  let result = text;
  if (result.charCodeAt(0) === 0xfeff) {
    result = result.slice(1);
  }
  result = result.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return result.replace(/\0/g, '\uFFFD');
}

function emptyFile(valid: boolean): ParsedFile {
  return { valid: valid, cues: [], regions: [], styles: [] };
}

function makeCue(id: string): ParsedCue {
  return {
    id: id,
    startTime: 0,
    endTime: 0,
    text: '',
    region: null,
    vertical: '',
    snapToLines: true,
    line: 'auto',
    lineAlign: 'start',
    position: 'auto',
    positionAlign: 'auto',
    size: 100,
    align: 'center',
    pauseOnExit: false,
  };
}

function makeRegion(): ParsedRegion {
  return {
    id: '',
    width: 100,
    lines: 3,
    regionAnchorX: 0,
    regionAnchorY: 100,
    viewportAnchorX: 0,
    viewportAnchorY: 100,
    scroll: '',
  };
}

type BlockResult =
  | { kind: 'cue'; cue: ParsedCue }
  | { kind: 'region'; region: ParsedRegion }
  | { kind: 'style'; text: string }
  | null;

interface ParseState {
  input: string;
  position: number;
  seenCue: boolean;
  regions: ParsedRegion[];
}

function collectBlock(state: ParseState, inHeader: boolean): BlockResult {
  let lineCount = 0;
  let previousPosition = state.position;
  let buffer = '';
  let seenArrow = false;
  let cue: ParsedCue | null = null;
  let region: ParsedRegion | null = null;
  let stylesheet = false;
  while (true) {
    const start = state.position;
    while (state.position < state.input.length && state.input.charAt(state.position) !== '\n') {
      state.position += 1;
    }
    const line = state.input.slice(start, state.position);
    lineCount += 1;
    let seenEof = false;
    if (state.position >= state.input.length) {
      seenEof = true;
    } else {
      state.position += 1;
    }
    if (line.includes('-->')) {
      if (!inHeader && (lineCount === 1 || (lineCount === 2 && !seenArrow))) {
        seenArrow = true;
        previousPosition = state.position;
        const candidate = makeCue(buffer);
        if (parseCueTimingsAndSettings(line, candidate, state.regions)) {
          cue = candidate;
          buffer = '';
          state.seenCue = true;
        } else {
          cue = null;
        }
      } else {
        state.position = previousPosition;
        break;
      }
    } else if (line === '') {
      break;
    } else {
      if (!inHeader && lineCount === 2) {
        if (!state.seenCue && /^STYLE[ \t\f\r]*$/.test(buffer)) {
          stylesheet = true;
          buffer = '';
        } else if (!state.seenCue && /^REGION[ \t\f\r]*$/.test(buffer)) {
          region = makeRegion();
          buffer = '';
        }
      }
      if (buffer !== '') {
        buffer += '\n';
      }
      buffer += line;
      previousPosition = state.position;
    }
    if (seenEof) {
      break;
    }
  }
  if (cue !== null) {
    cue.text = buffer;
    return { kind: 'cue', cue: cue };
  }
  if (stylesheet) {
    return { kind: 'style', text: buffer };
  }
  if (region !== null) {
    parseRegionSettings(region, buffer);
    return { kind: 'region', region: region };
  }
  return null;
}

export function parseWebVTT(text: string): ParsedFile {
  const input = normalizeVtt(text);
  if (input.length < 6) {
    return emptyFile(false);
  }
  const signature = input.slice(0, 6);
  if (signature !== 'WEBVTT') {
    return emptyFile(false);
  }
  if (input.length > 6) {
    const after = input.charAt(6);
    if (after !== ' ' && after !== '\t' && after !== '\n') {
      return emptyFile(false);
    }
  }
  const state: ParseState = { input: input, position: 6, seenCue: false, regions: [] };
  while (state.position < input.length && input.charAt(state.position) !== '\n') {
    state.position += 1;
  }
  if (state.position >= input.length) {
    return emptyFile(true);
  }
  state.position += 1;
  if (state.position >= input.length) {
    return emptyFile(true);
  }
  if (input.charAt(state.position) !== '\n') {
    collectBlock(state, true);
  } else {
    state.position += 1;
  }
  while (state.position < input.length && input.charAt(state.position) === '\n') {
    state.position += 1;
  }
  const cues: ParsedCue[] = [];
  const regions: ParsedRegion[] = state.regions;
  const styles: string[] = [];
  while (state.position < input.length) {
    const block = collectBlock(state, false);
    if (block !== null) {
      if (block.kind === 'cue') {
        cues.push(block.cue);
      } else if (block.kind === 'region') {
        regions.push(block.region);
      } else if (block.kind === 'style') {
        styles.push(block.text);
      }
    }
    while (state.position < input.length && input.charAt(state.position) === '\n') {
      state.position += 1;
    }
  }
  return { valid: true, cues: cues, regions: regions, styles: styles };
}
