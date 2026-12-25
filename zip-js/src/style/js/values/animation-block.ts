// Decides whether an element needs the SVG presentation block of the computed
// style, and which SVG properties can carry an animation on it.

import { host as zipHost } from 'zip:host';
export interface SvgBlockState {
  needs: boolean;
  properties: Record<string, boolean> | null;
  known: boolean;
}

interface HookGlobal {
  __zipSvgAnimatedValue?: unknown;
  __zipElementAnimatedProperties?: (
    target: Element,
    names: string[],
  ) => Record<string, boolean> | null;
}

export function svgBlockState(
  element: Element,
  inline: unknown[],
  svgDefs: Record<string, unknown>,
  elementHasAnimations: (target: Element) => boolean,
): SvgBlockState {
  if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
    return { needs: true, properties: null, known: false };
  }
  var scope = zipHost as unknown as HookGlobal;
  if (typeof scope.__zipSvgAnimatedValue !== 'function') {
    return { needs: false, properties: null, known: false };
  }
  var inlineNames = inline as { name: string }[];
  for (var index = 0; index < inlineNames.length; index++) {
    if (svgDefs[inlineNames[index]!.name] !== undefined) {
      return { needs: true, properties: null, known: false };
    }
  }
  if (!elementHasAnimations(element)) {
    return { needs: false, properties: null, known: false };
  }
  var hook = scope.__zipElementAnimatedProperties;
  if (typeof hook !== 'function') {
    return { needs: true, properties: null, known: false };
  }
  var properties = hook(element, Object.keys(svgDefs));
  return { needs: properties !== null, properties: properties, known: true };
}

export function animatedMayApply(
  name: string,
  known: boolean,
  properties: Record<string, boolean> | null,
): boolean {
  return !known || (properties !== null && properties[name] === true);
}
