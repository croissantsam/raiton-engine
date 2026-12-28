import { host as zipHost } from 'zip:host';
import { S } from './state';
import { documentHasAnimations } from './trees';
import { textOf } from './properties';
import type { StyleItem } from './computed-values-types';
import { computedItemsInner } from './computed-items-inner';

export function computedItems(element: Element, pseudo: string): StyleItem[] {
  var snapshotItems = S.SNAPSHOT_ITEMS;
  if (snapshotItems !== null && pseudo === '') {
    var snapshotCached = snapshotItems.get(element);
    if (snapshotCached !== undefined) return snapshotCached;
  }
  var previousSkipAnimation = (
    zipHost as unknown as { __zipSkipCssAnimationLookup: boolean | undefined }
  ).__zipSkipCssAnimationLookup;
  var previousKeys = S.COMPUTED_SCOPE_KEYS;
  var previousSheetItems = S.COMPUTED_SCOPE_SHEET_ITEMS;
  var previousInline = S.COMPUTED_SCOPE_INLINE;
  if (S.COMPUTED_SCOPE_KEYS === null) S.COMPUTED_SCOPE_KEYS = new Map();
  if (S.COMPUTED_SCOPE_SHEET_ITEMS === null) S.COMPUTED_SCOPE_SHEET_ITEMS = new Map();
  if (S.COMPUTED_SCOPE_INLINE === null) S.COMPUTED_SCOPE_INLINE = new Map();
  var document_ = element.ownerDocument || globalThis.document;
  var styleText = textOf(element);
  (zipHost as unknown as { __zipSkipCssAnimationLookup: boolean }).__zipSkipCssAnimationLookup =
    !(styleText && /animation|transition/i.test(styleText)) && !documentHasAnimations(document_);
  var result: StyleItem[];
  try {
    result = computedItemsInner(element, pseudo);
  } finally {
    (
      zipHost as unknown as { __zipSkipCssAnimationLookup: boolean | undefined }
    ).__zipSkipCssAnimationLookup = previousSkipAnimation;
    S.COMPUTED_SCOPE_KEYS = previousKeys;
    S.COMPUTED_SCOPE_SHEET_ITEMS = previousSheetItems;
    S.COMPUTED_SCOPE_INLINE = previousInline;
  }
  if (snapshotItems !== null && pseudo === '') snapshotItems.set(element, result);
  return result;
}

export { computedItemsInner } from './computed-items-inner';
export {
  backgroundShorthandColor,
  conditionalAllowed,
  switchActiveChild,
  systemLanguageMatches,
} from './computed-items-helpers';
export { attributesKey, computedCacheKey, nodeKey } from './computed-items-cache';
export { commit, computedFallbackValue, itemsOf, listingItemsOf } from './computed-items-fallback';
