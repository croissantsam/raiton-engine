import type { MathToken, MathNode } from './math-canonical-types';

export function tokenize(source: string): MathToken[] | null {
  var tokens: MathToken[] = [];
  var index = 0;
  while (index < source.length) {
    var ch = source.charAt(index);
    if (/\s/.test(ch)) {
      index++;
      continue;
    }
    if ('()+-*/, '.indexOf(ch) !== -1 && ch !== ' ') {
      tokens.push({ type: 'op', op: ch });
      index++;
      continue;
    }
    var numberMatch = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(source.slice(index));
    if (numberMatch !== null) {
      index += numberMatch[0].length;
      var unitMatch = /^[a-z%]*/i.exec(source.slice(index));
      var unit = unitMatch === null ? '' : unitMatch[0].toLowerCase();
      index += unit.length;
      tokens.push({ type: 'number', number: Number(numberMatch[0]), unit: unit });
      continue;
    }
    var wordMatch = /^[a-z][a-z0-9-]*/i.exec(source.slice(index));
    if (wordMatch !== null) {
      tokens.push({ type: 'word', word: wordMatch[0].toLowerCase() });
      index += wordMatch[0].length;
      continue;
    }
    return null;
  }
  return tokens;
}

export function parseNode(tokens: MathToken[]): MathNode | null {
  var position = 0;
  function peek(): MathToken | undefined {
    return tokens[position];
  }
  function isOp(token: MathToken | undefined, op: string): boolean {
    return token !== undefined && token.type === 'op' && token.op === op;
  }
  function sum(): MathNode | null {
    var left = product();
    if (left === null) return null;
    while (isOp(peek(), '+') || isOp(peek(), '-')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = product();
      if (right === null) return null;
      left = { kind: 'op', op: op, left: left, right: right };
    }
    return left;
  }
  function product(): MathNode | null {
    var left = unary();
    if (left === null) return null;
    while (isOp(peek(), '*') || isOp(peek(), '/')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = unary();
      if (right === null) return null;
      left = { kind: 'op', op: op, left: left, right: right };
    }
    return left;
  }
  function unary(): MathNode | null {
    var token = peek();
    if (isOp(token, '-') || isOp(token, '+')) {
      position++;
      var operand = unary();
      if (operand === null) return null;
      return token !== undefined && (token as { op: string }).op === '-'
        ? { kind: 'neg', operand: operand }
        : operand;
    }
    return primary();
  }
  function primary(): MathNode | null {
    var token = peek();
    if (token === undefined) return null;
    if (token.type === 'number') {
      position++;
      return { kind: 'num', value: token.number, unit: token.unit };
    }
    if (token.type === 'word') {
      position++;
      if (!isOp(peek(), '(')) {
        if (
          token.word === 'infinity' ||
          token.word === 'nan' ||
          token.word === 'pi' ||
          token.word === 'e' ||
          token.word === 'none' ||
          token.word === 'no-clamp'
        ) {
          return { kind: 'word', word: token.word };
        }
        return null;
      }
      position++;
      var callName = token.word;
      if (callName === 'progress') {
        var noClampToken = peek();
        if (
          noClampToken !== undefined &&
          noClampToken.type === 'word' &&
          noClampToken.word === 'no-clamp'
        ) {
          position++;
          callName = 'progress-no-clamp';
        }
      }
      var args: MathNode[] = [];
      if (!isOp(peek(), ')')) {
        for (;;) {
          var arg = sum();
          if (arg === null) return null;
          args.push(arg);
          if (isOp(peek(), ',')) {
            position++;
            continue;
          }
          break;
        }
      }
      if (!isOp(peek(), ')')) return null;
      position++;
      return { kind: 'call', name: callName, args: args };
    }
    if (isOp(token, '(')) {
      position++;
      var inner = sum();
      if (inner === null || !isOp(peek(), ')')) return null;
      position++;
      return { kind: 'group', node: inner };
    }
    return null;
  }
  var node = sum();
  if (node === null || position !== tokens.length) return null;
  return node;
}
