import type { XAst, XStep, XTest, XToken } from './types';
import { typeError } from './tree';
import { tokenize } from './lexer';

export function parse(source: string): XAst {
  var tokens = tokenize(source);
  var at = 0;

  function peek(): XToken | null {
    return at < tokens.length ? tokens[at]! : null;
  }

  function next(): XToken | null {
    var token = peek();
    at += 1;
    return token;
  }

  function expect(type: string): XToken {
    var token = next();
    if (token === null || token.t !== type) {
      throw typeError('expected ' + type);
    }
    return token;
  }

  function isName(value: string): boolean {
    var token = peek();
    return token !== null && token.t === 'name' && token.v === value;
  }

  function parseExpr(): XAst {
    return parseOr();
  }

  function parseOr(): XAst {
    var left: XAst = parseAnd();
    while (isName('or')) {
      next();
      left = { k: 'or', l: left, r: parseAnd() };
    }
    return left;
  }

  function parseAnd(): XAst {
    var left: XAst = parseEquality();
    while (isName('and')) {
      next();
      left = { k: 'and', l: left, r: parseEquality() };
    }
    return left;
  }

  function parseEquality(): XAst {
    var left: XAst = parseRelational();
    for (;;) {
      var token = peek();
      if (token === null || (token.t !== '=' && token.t !== '!=')) {
        return left;
      }
      next();
      left = { k: 'compare', op: token.t, l: left, r: parseRelational() };
    }
  }

  function parseRelational(): XAst {
    var left: XAst = parseUnion();
    for (;;) {
      var token = peek();
      if (token === null || ['<', '>', '<=', '>='].indexOf(token.t) < 0) {
        return left;
      }
      next();
      left = { k: 'compare', op: token.t, l: left, r: parseUnion() };
    }
  }

  function parseUnion(): XAst {
    var parts: XAst[] = [parsePath()];
    while (peek() !== null && peek()!.t === '|') {
      next();
      parts.push(parsePath());
    }
    return parts.length === 1 ? parts[0]! : { k: 'union', parts: parts };
  }

  function startsPrimary(): boolean {
    var token = peek();
    if (token === null) {
      return false;
    }
    if (token.t === '(' || token.t === 'str' || token.t === 'num') {
      return true;
    }
    return token.t === 'name' && tokens[at + 1] !== undefined && tokens[at + 1]!.t === '(';
  }

  function parsePath(): XAst {
    var base: XAst | null = null;
    var steps: XStep[] = [];
    var absolute = false;
    if (peek() !== null && (peek()!.t === '/' || peek()!.t === '//')) {
      var leading = next()!.t;
      absolute = true;
      if (leading === '//') {
        steps.push({
          axis: 'descendant-or-self',
          test: { k: 'type', name: 'node' },
          predicates: [],
        });
      }
      steps.push(parseStep());
    } else if (startsPrimary()) {
      base = parsePrimary();
      if (base.k !== 'filter') {
        return base;
      }
    } else {
      steps.push(parseStep());
    }
    for (;;) {
      var token = peek();
      if (token === null || (token.t !== '/' && token.t !== '//')) {
        break;
      }
      next();
      if (token.t === '//') {
        steps.push({
          axis: 'descendant-or-self',
          test: { k: 'type', name: 'node' },
          predicates: [],
        });
      }
      steps.push(parseStep());
    }
    if (
      base === null &&
      !absolute &&
      steps.length === 1 &&
      steps[0]!.axis === 'self' &&
      steps[0]!.predicates.length === 0
    ) {
      return { k: 'path', absolute: false, base: null, steps: steps };
    }
    return { k: 'path', absolute: absolute, base: base, steps: steps };
  }

  function parseStep(): XStep {
    var token = peek();
    if (token === null) {
      throw typeError('expected a step');
    }
    if (token.t === '.') {
      next();
      return { axis: 'self', test: { k: 'type', name: 'node' }, predicates: parsePredicates() };
    }
    if (token.t === '..') {
      next();
      return { axis: 'parent', test: { k: 'type', name: 'node' }, predicates: parsePredicates() };
    }
    var axis = 'child';
    if (token.t === '@') {
      next();
      axis = 'attribute';
    } else if (token.t === 'name' && tokens[at + 1] !== undefined && tokens[at + 1]!.t === '::') {
      axis = token.v as string;
      next();
      next();
    }
    var test = parseNodeTest();
    return { axis: axis, test: test, predicates: parsePredicates() };
  }

  function parseNodeTest(): XTest {
    var token = next();
    if (token === null) {
      throw typeError('expected a node test');
    }
    if (token.t === '*') {
      return { k: 'any' };
    }
    if (token.t === 'name') {
      if (peek() !== null && peek()!.t === '(') {
        next();
        expect(')');
        return { k: 'type', name: token.v as string };
      }
      return { k: 'name', name: token.v as string };
    }
    throw typeError('expected a node test');
  }

  function parsePredicates(): XAst[] {
    var predicates: XAst[] = [];
    while (peek() !== null && peek()!.t === '[') {
      next();
      predicates.push(parseExpr());
      expect(']');
    }
    return predicates;
  }

  function parsePrimary(): XAst {
    var token = next();
    if (token === null) {
      throw typeError('expected an expression');
    }
    if (token.t === '(') {
      var inner: XAst = parseExpr();
      expect(')');
      return { k: 'filter', expr: inner, predicates: parsePredicates() };
    }
    if (token.t === 'str') {
      return { k: 'string', v: token.v };
    }
    if (token.t === 'num') {
      return { k: 'number', v: token.v };
    }
    if (token.t === 'name') {
      expect('(');
      var args: XAst[] = [];
      if (peek() !== null && peek()!.t !== ')') {
        args.push(parseExpr());
        while (peek() !== null && peek()!.t === ',') {
          next();
          args.push(parseExpr());
        }
      }
      expect(')');
      return { k: 'call', name: token.v as string, args: args };
    }
    throw typeError('expected an expression');
  }

  var parsed = parseExpr();
  if (at !== tokens.length) {
    throw typeError('unexpected token after the expression');
  }
  return parsed;
}
