// MathML row tags, cached subtree scans and operator attributes.

import type { TreeNode } from './types';
import { isMathmlElement, mathLength, mathVisibleChildren } from './math-font';
import { operatorEntryFor, operatorSpaceUnits } from './math-operator';
import type { OperatorEntry } from './math-operator';

export function mathIsMrowLikeTag(tag: string) {
  return (
    tag === 'mrow' ||
    tag === 'mstyle' ||
    tag === 'mphantom' ||
    tag === 'mpadded' ||
    tag === 'merror' ||
    tag === 'menclose' ||
    tag === 'maction' ||
    tag === 'semantics' ||
    tag === 'a' ||
    tag === 'unknown' ||
    tag === 'mfenced' ||
    tag === 'none' ||
    tag === 'mprescripts'
  );
}
// Space-like and core-mo scans walk whole subtrees. Keep their answers for
// one math build so nested containers see O(1) answers instead of scanning
// their descendants again for every ancestor.
var MATH_SPACE_LIKE_CACHE = new WeakMap<TreeNode, boolean>();
var MATH_CORE_MO_CACHE = new WeakMap<TreeNode, TreeNode | null>();
export function resetMathLayoutCaches() {
  MATH_SPACE_LIKE_CACHE = new WeakMap();
  MATH_CORE_MO_CACHE = new WeakMap();
}
export function mathIsSpaceLikeElement(element: TreeNode): boolean {
  if (!element || !isMathmlElement(element)) return false;
  var cached = MATH_SPACE_LIKE_CACHE.get(element);
  if (cached !== undefined) return cached;
  var tag = String(element.localName || '').toLowerCase();
  var result = false;
  if (
    tag === 'mspace' ||
    tag === 'mtext' ||
    tag === 'none' ||
    tag === 'mprescripts' ||
    tag === 'annotation' ||
    tag === 'annotation-xml'
  ) {
    result = true;
  } else if (mathIsMrowLikeTag(tag)) {
    result = true;
    var kids = mathVisibleChildren(element);
    for (var si = 0; si < kids.length; si++) {
      if (!mathIsSpaceLikeElement(kids[si]!!)) {
        result = false;
        break;
      }
    }
  }
  MATH_SPACE_LIKE_CACHE.set(element, result);
  return result;
}
export function mathIsEmbellishedContainerTag(tag: string) {
  return (
    mathIsMrowLikeTag(tag) ||
    tag === 'mfrac' ||
    tag === 'msub' ||
    tag === 'msup' ||
    tag === 'msubsup' ||
    tag === 'munder' ||
    tag === 'mover' ||
    tag === 'munderover' ||
    tag === 'mmultiscripts' ||
    tag === 'menclose'
  );
}
export function mathCoreMo(element: TreeNode): TreeNode | null {
  if (!element || !isMathmlElement(element)) return null;
  var cached = MATH_CORE_MO_CACHE.get(element);
  if (cached !== undefined) return cached;
  var tag = String(element.localName || '').toLowerCase();
  var result: TreeNode | null = null;
  if (tag === 'mo') {
    result = element;
  } else if (mathIsEmbellishedContainerTag(tag)) {
    var kids = mathVisibleChildren(element);
    if (kids.length > 0) {
      if (mathIsMrowLikeTag(tag)) {
        for (var ci = 0; ci < kids.length; ci++) {
          if (mathIsSpaceLikeElement(kids[ci]!!)) continue;
          if (result !== null) {
            result = null;
            break;
          }
          result = mathCoreMo(kids[ci]!!);
          if (result === null) break;
        }
      } else {
        result = mathCoreMo(kids[0]!);
      }
    }
  }
  MATH_CORE_MO_CACHE.set(element, result);
  return result;
}
export function mathOperatorText(element: TreeNode) {
  return String(element.textContent || '').trim();
}
export function mathOperatorForm(element: TreeNode) {
  var attr = element.getAttribute('form');
  if (attr !== null && attr !== undefined) {
    var explicit = String(attr).trim().toLowerCase();
    if (explicit === 'prefix' || explicit === 'infix' || explicit === 'postfix') return explicit;
  }
  var parent = element.parentNode;
  if (!parent || !isMathmlElement(parent)) return 'infix';
  var kids = mathVisibleChildren(parent);
  var index = -1;
  for (var i = 0; i < kids.length; i++) {
    if (kids[i] === element) {
      index = i;
      break;
    }
  }
  if (index === -1) return 'infix';
  var before = false;
  var after = false;
  for (var b = 0; b < index; b++) {
    if (!mathIsSpaceLikeElement(kids[b]!)) before = true;
  }
  for (var a = index + 1; a < kids.length; a++) {
    if (!mathIsSpaceLikeElement(kids[a]!)) after = true;
  }
  if (!before) return 'prefix';
  if (!after) return 'postfix';
  return 'infix';
}
export function mathOperatorEntry(element: TreeNode): OperatorEntry | null {
  if (String(element.localName || '').toLowerCase() !== 'mo') return null;
  var text = mathOperatorText(element);
  if (text === '') return null;
  return operatorEntryFor(text, mathOperatorForm(element));
}
export function mathOperatorBoolean(element: TreeNode, name: string): boolean {
  var attr = element.getAttribute(name);
  if (attr !== null && attr !== undefined) {
    var value = String(attr).trim().toLowerCase();
    if (value === 'true') return true;
    if (value === 'false') return false;
  }
  var entry = mathOperatorEntry(element) as Record<string, unknown> | null;
  return entry !== null && entry[name] === true;
}
export function mathOperatorSpacing(element: TreeNode, name: string, fontSize: number) {
  var attr = mathLength(element, element.getAttribute(name), fontSize);
  if (attr !== null) return attr > 0 ? attr : 0;
  var entry = mathOperatorEntry(element);
  return (operatorSpaceUnits(entry, name === 'rspace' ? 'rspace' : 'lspace') / 18) * fontSize;
}
// Reads a stretch limit attribute (minsize or maxsize) in px. Percentages
// resolve against the unstretched size of the operator.
export function mathStretchLimit(element: TreeNode, name: string, unstretched: number) {
  var raw = element.getAttribute(name);
  if (raw === null || raw === undefined) return null;
  var value = mathLength(element, raw, unstretched);
  if (value === null) return null;
  return Math.max(0, value);
}
// True when an element is a stretchy operator (or an embellished operator
// whose core is one) that stretches along the block axis, not the inline axis.
