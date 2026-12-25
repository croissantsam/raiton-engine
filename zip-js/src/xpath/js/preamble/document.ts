import { host as zipHost } from 'zip:host';
import type { XNode, XValue } from './types';
import { TYPES } from './types';
import { documentOf, resetOrderState, typeError } from './tree';
import { parse } from './parser';
import { evaluate } from './evaluate';
import { nodesOf, numbersOf, stringOfValue, truthOf } from './values';
import { XPathResult } from './result';
import type { XPathResultInstance } from './result';

function convert(value: XValue, type: number): XValue {
  if (type === TYPES.ANY_TYPE) {
    if (value.k === 'nodes') {
      return { k: 'nodes', type: TYPES.UNORDERED_NODE_ITERATOR_TYPE, items: value.items };
    }
    return value;
  }
  if (type === TYPES.NUMBER_TYPE) {
    return { k: 'number', v: numbersOf(value) };
  }
  if (type === TYPES.STRING_TYPE) {
    return { k: 'string', v: stringOfValue(value) };
  }
  if (type === TYPES.BOOLEAN_TYPE) {
    return { k: 'boolean', v: truthOf(value) };
  }
  var items = nodesOf(value);
  if (type === TYPES.UNORDERED_NODE_SNAPSHOT_TYPE) {
    return { k: 'nodes', items: items.slice() };
  }
  return { k: 'nodes', items: items };
}

function evaluateDocument(
  expression: unknown,
  contextNode: unknown,
  resolver: unknown,
  type: unknown,
  result: unknown,
): XPathResultInstance {
  if (contextNode === null || contextNode === undefined) {
    throw typeError('contextNode is required');
  }
  var requested = type === null || type === undefined ? TYPES.ANY_TYPE : Number(type);
  var document = documentOf(contextNode as XNode);
  var parsed = parse(String(expression));
  // The order of the trees is worked out again for each call, because the
  // page may have moved a node since the last one.
  resetOrderState();
  var value = evaluate(parsed, {
    node: contextNode as XNode,
    position: 1,
    size: 1,
    document: document,
  });
  var converted = convert(value, requested);
  var reported =
    requested === TYPES.ANY_TYPE && converted.type !== undefined ? converted.type : requested;
  var outcome: XPathResultInstance =
    result instanceof XPathResult
      ? (result as XPathResultInstance)
      : new (XPathResult as unknown as new (
          resultType: number,
          value: XValue,
        ) => XPathResultInstance)(reported, converted);
  outcome.__type = reported;
  outcome.__value = converted;
  outcome.__cursor = 0;
  return outcome;
}

export function installDocument(): void {
  zipHost.__zipXPathEvaluate = evaluateDocument;
  zipHost.__zipXPathResult = XPathResult as unknown as (...args: unknown[]) => unknown;
  (zipHost as unknown as { __zipXPathTypes: unknown }).__zipXPathTypes = TYPES;
}
