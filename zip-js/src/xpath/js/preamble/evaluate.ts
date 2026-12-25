import type { XAst, XContext, XNode, XStep, XValue } from './types';
import { nodeSet, rootOf, typeError } from './tree';
import {
  axisNodes,
  compareValues,
  idNodes,
  nodesOf,
  numbersOf,
  stringOf,
  stringOfValue,
  testNode,
  truthOf,
} from './values';

export function applyPredicates(nodes: XNode[], predicates: XAst[], context: XContext): XNode[] {
  var current = nodes;
  for (var outer = 0; outer < predicates.length; outer += 1) {
    var kept: XNode[] = [];
    var size = current.length;
    for (var index = 0; index < current.length; index += 1) {
      var value = evaluate(predicates[outer]!, {
        node: current[index]!,
        position: index + 1,
        size: size,
        document: context.document,
      });
      if (value.k === 'number') {
        if (value.v === index + 1) {
          kept.push(current[index]!);
        }
      } else if (truthOf(value)) {
        kept.push(current[index]!);
      }
    }
    current = kept;
  }
  return current;
}

export function callFunction(ast: XAst, context: XContext): XValue {
  var name = ast.name!;
  var args = ast.args!;
  var argument = function (index: number): XValue {
    return evaluate(args[index]!, context);
  };
  switch (name) {
    case 'last':
      return { k: 'number', v: context.size };
    case 'position':
      return { k: 'number', v: context.position };
    case 'count':
      return { k: 'number', v: nodesOf(argument(0)).length };
    case 'number':
      return {
        k: 'number',
        v: args.length === 0 ? Number(stringOf(context.node)) : numbersOf(argument(0)),
      };
    case 'sum': {
      var total = 0;
      nodesOf(argument(0)).forEach(function (node: XNode) {
        total += Number(stringOf(node));
      });
      return { k: 'number', v: total };
    }
    case 'string':
      return {
        k: 'string',
        v: args.length === 0 ? stringOf(context.node) : stringOfValue(argument(0)),
      };
    case 'concat': {
      var text = '';
      args.forEach(function (_: XAst, index: number) {
        text += stringOfValue(argument(index));
      });
      return { k: 'string', v: text };
    }
    case 'starts-with':
      return {
        k: 'boolean',
        v: stringOfValue(argument(0)).indexOf(stringOfValue(argument(1))) === 0,
      };
    case 'contains':
      return {
        k: 'boolean',
        v: stringOfValue(argument(0)).indexOf(stringOfValue(argument(1))) >= 0,
      };
    case 'substring-before': {
      var before = stringOfValue(argument(0));
      var mark = before.indexOf(stringOfValue(argument(1)));
      return { k: 'string', v: mark < 0 ? '' : before.slice(0, mark) };
    }
    case 'substring-after': {
      var after = stringOfValue(argument(0));
      var start = after.indexOf(stringOfValue(argument(1)));
      return {
        k: 'string',
        v: start < 0 ? '' : after.slice(start + stringOfValue(argument(1)).length),
      };
    }
    case 'normalize-space': {
      var source = args.length === 0 ? stringOf(context.node) : stringOfValue(argument(0));
      return { k: 'string', v: source.replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ') };
    }
    case 'not':
      return { k: 'boolean', v: !truthOf(argument(0)) };
    case 'true':
      return { k: 'boolean', v: true };
    case 'false':
      return { k: 'boolean', v: false };
    case 'boolean':
      return { k: 'boolean', v: truthOf(argument(0)) };
    case 'id':
      return idNodes(context.document, stringOfValue(argument(0)));
    case 'name':
    case 'local-name': {
      var nodes: XNode[] = args.length === 0 ? [context.node] : nodesOf(argument(0));
      if (nodes.length === 0) {
        return { k: 'string', v: '' };
      }
      var node = nodes[0]!;
      if (name === 'name') {
        return { k: 'string', v: node.nodeName === undefined ? '' : String(node.nodeName) };
      }
      if (node.nodeType === 1) {
        return { k: 'string', v: node.localName === null ? '' : String(node.localName) };
      }
      return { k: 'string', v: node.nodeName === undefined ? '' : String(node.nodeName) };
    }
    default:
      throw typeError('unsupported function ' + name);
  }
}

export function applyStep(nodes: XNode[], step: XStep, context: XContext): XNode[] {
  var collected: XNode[] = [];
  for (var index = 0; index < nodes.length; index += 1) {
    var candidates = axisNodes(nodes[index]!, step.axis);
    var matched: XNode[] = [];
    for (var inner = 0; inner < candidates.length; inner += 1) {
      if (testNode(candidates[inner]!, step.test, step.axis)) {
        matched.push(candidates[inner]!);
      }
    }
    if (step.predicates.length > 0) {
      matched = applyPredicates(matched, step.predicates, context);
    }
    for (var kept = 0; kept < matched.length; kept += 1) {
      collected.push(matched[kept]!);
    }
  }
  return nodeSet(collected).items!;
}

export function evaluate(ast: XAst, context: XContext): XValue {
  switch (ast.k) {
    case 'union': {
      var gathered: XNode[] = [];
      ast.parts!.forEach(function (part: XAst) {
        gathered = gathered.concat(nodesOf(evaluate(part, context)));
      });
      return nodeSet(gathered);
    }
    case 'path': {
      var current: XNode[];
      if (ast.absolute) {
        var root: XNode | null | undefined = context.document;
        if (root === null || root === undefined) {
          root = rootOf(context.node);
        }
        current = [root];
      } else if (ast.base !== null && ast.base !== undefined) {
        current = nodesOf(evaluate(ast.base, context));
      } else {
        current = [context.node];
      }
      for (var index = 0; index < ast.steps!.length; index += 1) {
        current = applyStep(current, ast.steps![index]!, context);
      }
      return { k: 'nodes', items: current };
    }
    case 'filter': {
      var nodes = nodesOf(evaluate(ast.expr!, context));
      return nodeSet(applyPredicates(nodes, ast.predicates!, context));
    }
    case 'call':
      return callFunction(ast, context);
    case 'string':
      return { k: 'string', v: ast.v as string };
    case 'number':
      return { k: 'number', v: ast.v as number };
    case 'or':
      return {
        k: 'boolean',
        v: truthOf(evaluate(ast.l!, context)) || truthOf(evaluate(ast.r!, context)),
      };
    case 'and':
      return {
        k: 'boolean',
        v: truthOf(evaluate(ast.l!, context)) && truthOf(evaluate(ast.r!, context)),
      };
    case 'compare':
      return compareValues(ast.op!, evaluate(ast.l!, context), evaluate(ast.r!, context));
    default:
      throw typeError('unsupported expression');
  }
}
