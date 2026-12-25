import type { XToken } from './types';
import { typeError } from './tree';

export function tokenize(source: string): XToken[] {
  var tokens: XToken[] = [];
  var index = 0;
  while (index < source.length) {
    var character = source[index]!;
    if (character === ' ' || character === '\t' || character === '\n' || character === '\r') {
      index += 1;
      continue;
    }
    if (character === '"' || character === "'") {
      var quote = character;
      var start = index + 1;
      index += 1;
      while (index < source.length && source[index] !== quote) {
        index += 1;
      }
      if (index >= source.length) {
        throw typeError('unterminated string');
      }
      tokens.push({ t: 'str', v: source.slice(start, index) });
      index += 1;
      continue;
    }
    if (
      character === '(' ||
      character === ')' ||
      character === '[' ||
      character === ']' ||
      character === '|' ||
      character === '@' ||
      character === ',' ||
      character === '=' ||
      character === '+' ||
      character === '-' ||
      character === '*'
    ) {
      tokens.push({ t: character });
      index += 1;
      continue;
    }
    if (character === '!') {
      if (source[index + 1] === '=') {
        tokens.push({ t: '!=' });
        index += 2;
        continue;
      }
      throw typeError('unexpected "!"');
    }
    if (character === '<' || character === '>') {
      if (source[index + 1] === '=') {
        tokens.push({ t: character + '=' });
        index += 2;
      } else {
        tokens.push({ t: character });
        index += 1;
      }
      continue;
    }
    if (character === '/') {
      if (source[index + 1] === '/') {
        tokens.push({ t: '//' });
        index += 2;
      } else {
        tokens.push({ t: '/' });
        index += 1;
      }
      continue;
    }
    if (character === ':') {
      if (source[index + 1] === ':') {
        tokens.push({ t: '::' });
        index += 2;
        continue;
      }
      throw typeError('unexpected ":"');
    }
    if (character === '.') {
      if (source[index + 1] === '.') {
        tokens.push({ t: '..' });
        index += 2;
      } else if (source[index + 1]! >= '0' && source[index + 1]! <= '9') {
        var numberStart = index;
        index += 1;
        while (index < source.length && source[index]! >= '0' && source[index]! <= '9') {
          index += 1;
        }
        tokens.push({ t: 'num', v: Number(source.slice(numberStart, index)) });
      } else {
        tokens.push({ t: '.' });
        index += 1;
      }
      continue;
    }
    if (character >= '0' && character <= '9') {
      var digits = index;
      while (index < source.length && source[index]! >= '0' && source[index]! <= '9') {
        index += 1;
      }
      if (source[index] === '.') {
        index += 1;
        while (index < source.length && source[index]! >= '0' && source[index]! <= '9') {
          index += 1;
        }
      }
      tokens.push({ t: 'num', v: Number(source.slice(digits, index)) });
      continue;
    }
    if (/[A-Za-z_]/.test(character)) {
      var nameStart = index;
      while (index < source.length && /[A-Za-z0-9_.\-]/.test(source[index]!)) {
        index += 1;
      }
      tokens.push({ t: 'name', v: source.slice(nameStart, index) });
      continue;
    }
    throw typeError('unexpected character "' + character + '"');
  }
  return tokens;
}
