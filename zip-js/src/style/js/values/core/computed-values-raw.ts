import { host as zipHost } from 'zip:host';
import { S, SVG_NS } from './state';
import { find } from './properties';
import { elementHasAnimations, inlineItemsFor, stylesheetItems } from './trees';
import { resolveAttrFunction } from './mathml';

export function elementRaw(
  element: Element | null | undefined,
  name: string,
  includeAttribute: boolean,
): { raw: string; source: string } | null {
  if (element === null || element === undefined || element.nodeType !== 1) return null;
  if (
    !S.SKIP_ANIMATED_LOOKUP &&
    typeof zipHost.__zipSvgAnimatedValue === 'function' &&
    elementHasAnimations(element)
  ) {
    try {
      var animated = zipHost.__zipSvgAnimatedValue(
        element,
        name === 'path-length' ? 'pathLength' : name,
      );
      if (animated !== null && animated !== undefined) {
        return { raw: String(animated), source: 'animation' };
      }
    } catch (error) {}
  }
  var attribute = null;
  if (
    includeAttribute &&
    element.namespaceURI === SVG_NS &&
    typeof element.getAttribute === 'function'
  ) {
    var attributeName = name === 'path-length' ? 'pathLength' : name;
    if (name === 'transform') {
      var localName = String(element.localName || '');
      if (localName === 'pattern') attributeName = 'patternTransform';
      else if (localName === 'linearGradient' || localName === 'radialGradient') {
        attributeName = 'gradientTransform';
      }
    }
    var rawAttribute = element.getAttribute(attributeName);
    if (rawAttribute !== null && rawAttribute !== undefined) {
      attribute = { raw: String(rawAttribute), source: 'attr' };
    }
  }
  var inlineItems = inlineItemsFor(element);
  var inlinePosition = find(inlineItems, name);
  var sheetItems = stylesheetItems(element);
  var sheetPosition = find(sheetItems, name);
  var sheetImportant = sheetPosition !== -1 && sheetItems[sheetPosition]!.important === true;
  var inlineImportant = inlinePosition !== -1 && inlineItems[inlinePosition]!.important === true;
  var inlineRevertRule =
    inlinePosition !== -1 &&
    String(inlineItems[inlinePosition]!.value).trim().toLowerCase() === 'revert-rule';
  if (inlinePosition !== -1 && !inlineRevertRule && !(sheetImportant && !inlineImportant)) {
    var inlineValue: string | null = inlineItems[inlinePosition]!.value;
    if (/^attr\(/i.test(inlineValue.trim())) {
      inlineValue = resolveAttrFunction(element, inlineValue);
      if (inlineValue === null) return null;
    }
    return { raw: inlineValue, source: 'inline' };
  }
  if (sheetPosition !== -1) {
    var sheetValue: string | null = sheetItems[sheetPosition]!.value;
    if (/^attr\(/i.test(sheetValue.trim())) {
      sheetValue = resolveAttrFunction(element, sheetValue);
      if (sheetValue === null) return null;
    }
    return { raw: sheetValue, source: 'sheet' };
  }
  return attribute;
}
