import { host as zipHost } from 'zip:host';
import type { BasicElement } from './types';
import { LAST, attributeOrInline, hookName } from './state';
import { cssAnimationValue } from './keyframes';
import { transitionValue } from './transitions';
import { webAnimationValue } from './web-animations';
import { hasCssAnimations } from './css-animations';

// ----- The SVG hook -----------------------------------------------------

export function animatedValue(
  element: BasicElement | null | undefined,
  name: unknown,
  pseudo?: string,
): string | null {
  if (!element || typeof element !== 'object' || element.nodeType !== 1) return null;
  var prop = hookName(name);
  var value = webAnimationValue(element, prop, pseudo);
  if (value !== null && value !== undefined) return value;
  if (pseudo !== undefined && pseudo !== '') return null;
  if ((zipHost.__zipSkipCssAnimationLookup as unknown as boolean) === true) return null;
  if (!hasCssAnimations(element)) value = cssAnimationValue(element, prop);
  else value = null;
  if (value !== null && value !== undefined) return value;
  value = transitionValue(element, prop);
  if (value !== null && value !== undefined) return value;
  var last = LAST.get(element);
  if (last === undefined) {
    last = Object.create(null) as Record<string, string>;
    LAST.set(element, last);
  }
  last![prop] = attributeOrInline(element, prop);
  return null;
}
