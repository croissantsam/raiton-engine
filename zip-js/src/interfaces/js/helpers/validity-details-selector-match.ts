// Selector matching for the dynamic pseudo-classes.
import { host as zipHost } from 'zip:host';
import { parsePseudoSelector, previousMatches, splitSelectorList } from './core-types';
import type { El } from './focus-inert';
import { pseudoCondition } from './validity-details-pseudo';
import { containsDynamic, parseComplex, scanCompound } from './validity-details-selector-scan';

function descendantsOf(element: El) {
  var found: El[] = [];
  var stack: El[] = [];
  var children = element.children;
  for (var index = 0; children !== undefined && index < children.length; index++) {
    stack.push(children[index] as unknown as El);
  }
  while (stack.length > 0) {
    var current = stack.pop()!;
    found.push(current);
    var nested = current.children;
    for (var child = 0; nested !== undefined && child < nested.length; child++) {
      stack.push(nested[child] as unknown as El);
    }
  }
  return found;
}

function matchesHas(element: El, args: string) {
  var branches = splitSelectorList(args);
  for (var branch = 0; branch < branches.length; branch++) {
    var text = branches[branch]!.trim();
    if (text === '') continue;
    var combinator = ' ';
    if (text.charAt(0) === '>' || text.charAt(0) === '+' || text.charAt(0) === '~') {
      combinator = text.charAt(0);
      text = text.slice(1).trim();
    }
    var candidates: El[] = [];
    if (combinator === '>') {
      var children = element.children;
      for (var index = 0; children !== undefined && index < children.length; index++) {
        candidates.push(children[index] as unknown as El);
      }
    } else if (combinator === '+') {
      var next = element.nextElementSibling as unknown as El | null;
      if (next !== null && next !== undefined) candidates.push(next);
    } else if (combinator === '~') {
      var sibling = element.nextElementSibling as unknown as El | null;
      while (sibling !== null && sibling !== undefined) {
        candidates.push(sibling);
        sibling = sibling.nextElementSibling as unknown as El | null;
      }
    } else {
      candidates = descendantsOf(element);
    }
    for (var at = 0; at < candidates.length; at++) {
      if (matchesSelectorBranch(candidates[at]!, text)) return true;
    }
  }
  return false;
}

function compoundMatchesPseudo(element: El, compound: string): boolean {
  var parts = scanCompound(compound);
  for (var index = 0; index < parts.pseudos.length; index++) {
    if (!pseudoCondition(element, parts.pseudos[index], '')) return false;
  }
  for (var fn = 0; fn < parts.functions.length; fn++) {
    var entry = parts.functions[fn]!;
    if (entry.name === 'has') {
      if (!matchesHas(element, entry.args)) return false;
      continue;
    }
    var list = splitSelectorList(entry.args);
    var any = false;
    for (var part = 0; part < list.length; part++) {
      var inner = list[part]!.trim();
      if (inner !== '' && matchesSelectorBranch(element, inner)) {
        any = true;
        break;
      }
    }
    if (entry.name === 'not') {
      if (any) return false;
    } else if (!any) {
      return false;
    }
  }
  if (parts.base === '*') return true;
  try {
    return previousMatches.call(element, parts.base);
  } catch (error) {
    return false;
  }
}

function matchComplexFrom(
  element: El,
  parsed: ReturnType<typeof parseComplex>,
  index: number,
): boolean {
  if (parsed === null) return false;
  if (!compoundMatchesPseudo(element, parsed.compounds[index]!)) return false;
  if (index === 0) return true;
  var combinator = parsed.combinators[index - 1];
  if (combinator === '>') {
    var parent = element.parentElement as unknown as El | null;
    return parent !== null && parent !== undefined && matchComplexFrom(parent, parsed, index - 1);
  }
  if (combinator === '+') {
    var previous = element.previousElementSibling as unknown as El | null;
    return (
      previous !== null && previous !== undefined && matchComplexFrom(previous, parsed, index - 1)
    );
  }
  if (combinator === '~') {
    var sibling = element.previousElementSibling as unknown as El | null;
    while (sibling !== null && sibling !== undefined) {
      if (matchComplexFrom(sibling, parsed, index - 1)) return true;
      sibling = sibling.previousElementSibling as unknown as El | null;
    }
    return false;
  }
  var ancestor = element.parentElement as unknown as El | null;
  while (ancestor !== null && ancestor !== undefined) {
    if (matchComplexFrom(ancestor, parsed, index - 1)) return true;
    ancestor = ancestor.parentElement as unknown as El | null;
  }
  return false;
}

function matchesSelectorBranch(element: El, selector: string): boolean {
  var trimmed = selector.trim();
  if (trimmed === '') return false;
  if (!containsDynamic(trimmed)) {
    try {
      return previousMatches.call(element, trimmed);
    } catch (error) {
      return false;
    }
  }
  var parsed = parseComplex(trimmed);
  if (parsed === null) return false;
  return matchComplexFrom(element, parsed, parsed.compounds.length - 1);
}

// Matches a selector that holds a dynamic pseudo-class in any compound, and
// returns null when no compound has one, so the engine handles the selector.
export function matchesWithPseudo(element: El, selector: string): boolean | null {
  var text = String(selector);
  if (!containsDynamic(text)) return null;
  var branches = splitSelectorList(text);
  for (var index = 0; index < branches.length; index++) {
    if (matchesSelectorBranch(element, branches[index]!)) return true;
  }
  return false;
}

export function selectWithPseudo(
  root: El,
  selector: string,
  queryAll: (this: El, selector: string) => NodeListOf<Element>,
) {
  var text = String(selector);
  var parts = splitSelectorList(text);
  var hasPseudo = false;
  for (var index = 0; index < parts.length; index++) {
    var branch = parts[index]!.trim();
    if (containsDynamic(branch) || parsePseudoSelector(branch) !== null) {
      hasPseudo = true;
      break;
    }
  }
  if (!hasPseudo) return null;
  // Validate the whole selector first, so a bad selector still throws.
  var parse = (zipHost as unknown as { __zipParseSelector?: (value: string) => unknown })
    .__zipParseSelector;
  if (typeof parse === 'function') {
    if (typeof parse(text) !== 'string') queryAll.call(root, text);
  } else {
    queryAll.call(root, text);
  }
  var candidates = queryAll.call(root, '*');
  var found = [];
  for (var candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
    var element = candidates[candidateIndex] as unknown as El;
    for (var branchIndex = 0; branchIndex < parts.length; branchIndex++) {
      var rawBranch = parts[branchIndex]!;
      var branchText = rawBranch.trim();
      var matched = false;
      if (containsDynamic(branchText)) {
        matched = matchesSelectorBranch(element, branchText);
      } else {
        var parsed = parsePseudoSelector(branchText);
        if (parsed !== null) {
          matched =
            previousMatches.call(element, parsed.base) &&
            pseudoCondition(element, parsed.pseudo, parsed.argument);
        } else {
          matched = previousMatches.call(element, rawBranch);
        }
      }
      if (matched) {
        found.push(element);
        break;
      }
    }
  }
  return found;
}
