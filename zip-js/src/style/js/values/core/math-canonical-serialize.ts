import { fmtNum } from './normalize-length';
import type { CNode } from './math-canonical-types';

function numText(value: number): string {
  if (isNaN(value)) return 'NaN';
  if (value === Infinity) return 'infinity';
  if (value === -Infinity) return '-infinity';
  return fmtNum(value);
}

function wordText(word: string): string {
  if (word === 'nan') return 'NaN';
  return word;
}

export function serialize(node: CNode): string {
  if (node.kind === 'num') {
    if (!isFinite(node.value) && node.unit !== '') {
      return numText(node.value) + ' * 1' + node.unit;
    }
    return numText(node.value) + node.unit;
  }
  if (node.kind === 'word') return wordText(node.word);
  if (node.kind === 'group') return '(' + serialize(node.node) + ')';
  if (node.kind === 'call') {
    var serializedArgs = node.args
      .map(function (arg) {
        return serialize(arg);
      })
      .join(', ');
    if (node.name === 'progress-no-clamp') {
      return 'progress(no-clamp ' + serializedArgs + ')';
    }
    return node.name + '(' + serializedArgs + ')';
  }
  if (node.kind === 'neg') {
    var negated = serialize(node.node);
    if (node.node.kind === 'sum' || node.node.kind === 'quotient') return '-(' + negated + ')';
    return '-' + negated;
  }
  if (node.kind === 'quotient') {
    var left = serialize(node.left);
    var right = serialize(node.right);
    if (node.left.kind === 'sum' || node.left.kind === 'quotient') left = '(' + left + ')';
    if (node.right.kind === 'sum' || node.right.kind === 'quotient') right = '(' + right + ')';
    return left + ' / ' + right;
  }
  if (node.kind === 'product') {
    return node.factors
      .map(function (factor) {
        var body = serialize(factor);
        if (factor.kind === 'sum' || factor.kind === 'quotient') return '(' + body + ')';
        return body;
      })
      .join(' * ');
  }
  var result = '';
  for (var index = 0; index < node.terms.length; index++) {
    var term = node.terms[index]!;
    var body = serialize(term.node);
    if (term.node.kind === 'sum' || term.node.kind === 'quotient' || term.node.kind === 'product') {
      body = '(' + body + ')';
    }
    if (index === 0) {
      result = (term.sign < 0 ? '-' : '') + body;
    } else {
      result += (term.sign < 0 ? ' - ' : ' + ') + body;
    }
  }
  return result;
}
