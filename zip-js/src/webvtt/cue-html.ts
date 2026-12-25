// The WebVTT cue text parser behind `VTTCue.getCueAsHTML`. It tokenizes the
// cue payload and builds a `DocumentFragment` with HTML elements, timestamp
// processing instructions and text nodes.

import { consumeCharacterReference } from './cue-entities';
import { parseTimestampText } from './parser-settings';

type CueToken =
  | { type: 'string'; value: string }
  | { type: 'start'; name: string; classes: string[]; annotation: string | null }
  | { type: 'end'; name: string }
  | { type: 'timestamp'; value: string };

interface TokenizerState {
  input: string;
  position: number;
  scratchElement: unknown;
}

function isAsciiDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function normalizeAnnotation(text: string): string {
  return text.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '').replace(/[\t\n\f\r ]+/g, ' ');
}

function parseAnnotationTag(
  state: TokenizerState,
  name: string,
  classes: string[],
  initial: string,
): CueToken {
  let buffer = initial;
  while (true) {
    if (state.position >= state.input.length) {
      return {
        type: 'start',
        name: name,
        classes: classes,
        annotation: normalizeAnnotation(buffer),
      };
    }
    const ch = state.input.charAt(state.position);
    if (ch === '&') {
      const reference = consumeCharacterReference(
        state.input,
        state.position + 1,
        '>',
        state.scratchElement,
      );
      if (reference === null) {
        buffer += '&';
        state.position += 1;
      } else {
        buffer += reference.value;
        state.position += 1 + reference.consumed;
      }
      continue;
    }
    if (ch === '>') {
      state.position += 1;
      return {
        type: 'start',
        name: name,
        classes: classes,
        annotation: normalizeAnnotation(buffer),
      };
    }
    buffer += ch;
    state.position += 1;
  }
}

function parseClassTag(state: TokenizerState, name: string, classes: string[]): CueToken {
  let buffer = '';
  while (true) {
    if (state.position >= state.input.length) {
      classes.push(buffer);
      return { type: 'start', name: name, classes: classes, annotation: null };
    }
    const ch = state.input.charAt(state.position);
    if (ch === '.') {
      classes.push(buffer);
      buffer = '';
      state.position += 1;
      continue;
    }
    if (ch === '\t' || ch === '\f' || ch === ' ') {
      classes.push(buffer);
      state.position += 1;
      return parseAnnotationTag(state, name, classes, '');
    }
    if (ch === '\n') {
      classes.push(buffer);
      state.position += 1;
      return parseAnnotationTag(state, name, classes, '\n');
    }
    if (ch === '>') {
      classes.push(buffer);
      state.position += 1;
      return { type: 'start', name: name, classes: classes, annotation: null };
    }
    buffer += ch;
    state.position += 1;
  }
}

function parseStartTag(state: TokenizerState, name: string): CueToken {
  while (true) {
    if (state.position >= state.input.length) {
      return { type: 'start', name: name, classes: [], annotation: null };
    }
    const ch = state.input.charAt(state.position);
    if (ch === '.') {
      state.position += 1;
      return parseClassTag(state, name, []);
    }
    if (ch === '>') {
      state.position += 1;
      return { type: 'start', name: name, classes: [], annotation: null };
    }
    if (ch === '\t' || ch === '\f' || ch === ' ') {
      state.position += 1;
      return parseAnnotationTag(state, name, [], '');
    }
    if (ch === '\n') {
      state.position += 1;
      return parseAnnotationTag(state, name, [], '\n');
    }
    name += ch;
    state.position += 1;
  }
}

function parseEndTag(state: TokenizerState): CueToken {
  let name = '';
  while (true) {
    if (state.position >= state.input.length) {
      return { type: 'end', name: name };
    }
    const ch = state.input.charAt(state.position);
    state.position += 1;
    if (ch === '>') {
      return { type: 'end', name: name };
    }
    name += ch;
  }
}

function parseTimestampTag(state: TokenizerState, first: string): CueToken {
  let value = first;
  while (true) {
    if (state.position >= state.input.length) {
      return { type: 'timestamp', value: value };
    }
    const ch = state.input.charAt(state.position);
    state.position += 1;
    if (ch === '>') {
      return { type: 'timestamp', value: value };
    }
    value += ch;
  }
}

function parseTag(state: TokenizerState): CueToken {
  state.position += 1;
  if (state.position >= state.input.length) {
    return { type: 'start', name: '', classes: [], annotation: null };
  }
  const ch = state.input.charAt(state.position);
  if (ch === '\t' || ch === '\f' || ch === ' ') {
    state.position += 1;
    return parseAnnotationTag(state, '', [], '');
  }
  if (ch === '\n') {
    state.position += 1;
    return parseAnnotationTag(state, '', [], '\n');
  }
  if (ch === '.') {
    state.position += 1;
    return parseClassTag(state, '', []);
  }
  if (ch === '/') {
    state.position += 1;
    return parseEndTag(state);
  }
  if (isAsciiDigit(ch)) {
    state.position += 1;
    return parseTimestampTag(state, ch);
  }
  if (ch === '>') {
    state.position += 1;
    return { type: 'start', name: '', classes: [], annotation: null };
  }
  state.position += 1;
  return parseStartTag(state, ch);
}

function nextToken(state: TokenizerState): CueToken | null {
  let result = '';
  while (true) {
    if (state.position >= state.input.length) {
      return result === '' ? null : { type: 'string', value: result };
    }
    const ch = state.input.charAt(state.position);
    if (ch === '&') {
      const reference = consumeCharacterReference(
        state.input,
        state.position + 1,
        null,
        state.scratchElement,
      );
      if (reference === null) {
        result += '&';
        state.position += 1;
      } else {
        result += reference.value;
        state.position += 1 + reference.consumed;
      }
      continue;
    }
    if (ch === '<') {
      if (result !== '') {
        return { type: 'string', value: result };
      }
      return parseTag(state);
    }
    result += ch;
    state.position += 1;
  }
}

type CueNodeKind =
  | 'fragment'
  | 'class'
  | 'italic'
  | 'bold'
  | 'underline'
  | 'ruby'
  | 'rt'
  | 'voice'
  | 'lang';

interface CueNodeInfo {
  kind: CueNodeKind;
  parent: Node | null;
}

const NODE_INFO = new WeakMap<Node, CueNodeInfo>();

function infoOf(node: Node): CueNodeInfo {
  return NODE_INFO.get(node) ?? { kind: 'fragment', parent: null };
}

function appendNode(parent: Node, node: Node, kind: CueNodeKind): void {
  parent.appendChild(node);
  NODE_INFO.set(node, { kind: kind, parent: parent });
}

function elementTagAndKind(name: string): { tagName: string; kind: CueNodeKind } | null {
  switch (name) {
    case 'c':
      return { tagName: 'span', kind: 'class' };
    case 'i':
      return { tagName: 'i', kind: 'italic' };
    case 'b':
      return { tagName: 'b', kind: 'bold' };
    case 'u':
      return { tagName: 'u', kind: 'underline' };
    case 'ruby':
      return { tagName: 'ruby', kind: 'ruby' };
    case 'rt':
      return { tagName: 'rt', kind: 'rt' };
    case 'v':
      return { tagName: 'span', kind: 'voice' };
    case 'lang':
      return { tagName: 'span', kind: 'lang' };
    default:
      return null;
  }
}

function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor((total % 3600000) / 60000);
  const secs = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return (
    String(hours).padStart(2, '0') +
    ':' +
    String(minutes).padStart(2, '0') +
    ':' +
    String(secs).padStart(2, '0') +
    '.' +
    String(millis).padStart(3, '0')
  );
}

function applyClasses(element: Element, classes: string[]): void {
  const applicable = classes.filter(function (name) {
    return name !== '';
  });
  if (applicable.length > 0) {
    element.setAttribute('class', applicable.join(' '));
  }
}

export function cueTextToFragment(text: string): DocumentFragment {
  const doc = globalThis.document;
  const fragment = doc.createDocumentFragment();
  if (text === '') {
    return fragment;
  }
  const state: TokenizerState = {
    input: text,
    position: 0,
    scratchElement: doc.createElement('textarea'),
  };
  const languageStack: string[] = [];
  let current: Node = fragment;
  while (true) {
    const token = nextToken(state);
    if (token === null) {
      break;
    }
    if (token.type === 'string') {
      appendNode(current, doc.createTextNode(token.value), 'fragment');
      continue;
    }
    if (token.type === 'start') {
      if (token.name === 'rt' && infoOf(current).kind !== 'ruby') {
        continue;
      }
      const mapped = elementTagAndKind(token.name);
      if (mapped === null) {
        continue;
      }
      const element = doc.createElement(mapped.tagName);
      applyClasses(element, token.classes);
      if (mapped.kind === 'voice') {
        element.setAttribute('title', token.annotation ?? '');
      } else if (mapped.kind === 'lang') {
        const language = token.annotation ?? '';
        languageStack.push(language);
        element.setAttribute('lang', language);
      }
      appendNode(current, element, mapped.kind);
      current = element;
      continue;
    }
    if (token.type === 'timestamp') {
      const seconds = parseTimestampText(token.value);
      if (seconds !== null) {
        const instruction = doc.createProcessingInstruction('timestamp', formatTimestamp(seconds));
        appendNode(current, instruction, 'fragment');
      }
      continue;
    }
    const currentInfo = infoOf(current);
    const kind = currentInfo.kind;
    if (
      (token.name === 'c' && kind === 'class') ||
      (token.name === 'i' && kind === 'italic') ||
      (token.name === 'b' && kind === 'bold') ||
      (token.name === 'u' && kind === 'underline') ||
      (token.name === 'ruby' && kind === 'ruby') ||
      (token.name === 'rt' && kind === 'rt') ||
      (token.name === 'v' && kind === 'voice')
    ) {
      current = currentInfo.parent ?? fragment;
    } else if (token.name === 'lang' && kind === 'lang') {
      current = currentInfo.parent ?? fragment;
      if (languageStack.length > 0) {
        languageStack.pop();
      }
    } else if (token.name === 'ruby' && kind === 'rt') {
      const ruby = currentInfo.parent;
      const outer = ruby === null ? null : infoOf(ruby).parent;
      current = outer ?? fragment;
    }
  }
  return fragment;
}
