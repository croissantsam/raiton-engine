import { MATHML_NS, SVG_DEFS, SVG_NS } from './state';
import { host as zipHost } from 'zip:host';
import { computedFor } from './computed-style';
import { computeGridTracks } from './grid';
import { computeGapLengths } from './shorthands';
import { defaultDisplay, find, inherited, put } from './properties';
import { computedFontSizeFor, inNonRenderedSvg } from './computed-values';
import { computedZoomValue } from './zoom-value';
import { elementHasAnimations } from './trees';
import { conditionalAllowed } from './computed-items-helpers';
import { itemsOf } from './computed-items-fallback';
import { parentComputedValue } from './computed-items-lookup';
import type { StyleItem } from './computed-values-types';

export function applyBaseComputedValues(
  element: Element,
  items: StyleItem[],
): { dialogElement: boolean } {
  var gapFontSize = computedFontSizeFor(element);
  var gapRoot =
    element.ownerDocument !== null && element.ownerDocument !== undefined
      ? element.ownerDocument.documentElement
      : null;
  var gapRootFontSize =
    gapRoot === null || gapRoot === undefined ? 16 : computedFontSizeFor(gapRoot);
  var lengthCtx = {
    fontSize: gapFontSize,
    rootFontSize: gapRootFontSize,
    viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
  };
  computeGapLengths(items, lengthCtx);
  computeGridTracks(items, lengthCtx, element);
  var zoomPosition = find(items, 'zoom');
  if (zoomPosition === -1) {
    put(items, 'zoom', '1', false);
  } else {
    var zoomFontSize = computedFontSizeFor(element);
    var documentRoot =
      element.ownerDocument !== null && element.ownerDocument !== undefined
        ? element.ownerDocument.documentElement
        : null;
    var zoomRootFontSize =
      documentRoot === null || documentRoot === undefined ? 16 : computedFontSizeFor(documentRoot);
    var zoomValue = computedZoomValue(
      items[zoomPosition]!.value,
      {
        fontSize: zoomFontSize,
        rootFontSize: zoomRootFontSize,
        lineHeight: zoomFontSize * 1.2,
        rootLineHeight: zoomRootFontSize * 1.2,
        viewport: {
          width: globalThis.innerWidth || 1024,
          height: globalThis.innerHeight || 768,
        },
      },
      element,
    );
    items[zoomPosition]!.value = zoomValue === null ? '1' : zoomValue;
  }
  // The `math` root takes `direction: ltr` from its UA defaults, not from its
  // parent. Other MathML elements inherit the direction of their math box.
  var isMathRoot =
    element.namespaceURI === MATHML_NS && String(element.localName || '').toLowerCase() === 'math';
  if (find(items, 'direction') === -1 && !isMathRoot) {
    var directionParent: Node | null =
      element.assignedSlot !== null && element.assignedSlot !== undefined
        ? element.assignedSlot
        : element.parentNode;
    if (
      directionParent !== null &&
      directionParent !== undefined &&
      directionParent.nodeType === 11 &&
      (directionParent as ShadowRoot).host !== null &&
      (directionParent as ShadowRoot).host !== undefined
    ) {
      directionParent = (directionParent as ShadowRoot).host;
    }
    var inheritedDirection = 'ltr';
    if (
      directionParent !== null &&
      directionParent !== undefined &&
      directionParent.nodeType === 1
    ) {
      var parentDirectionItems = itemsOf(computedFor(directionParent as Element, ''));
      var parentDirectionPosition = find(parentDirectionItems, 'direction');
      if (parentDirectionPosition !== -1) {
        var parentDirection = String(parentDirectionItems[parentDirectionPosition]!.value)
          .trim()
          .toLowerCase();
        if (parentDirection === 'rtl') inheritedDirection = 'rtl';
      }
    }
    put(items, 'direction', inheritedDirection, false);
  }
  for (
    var alignmentNames = [
        'align-content',
        'justify-content',
        'align-items',
        'justify-items',
        'align-self',
        'justify-self',
      ],
      alignmentIndex = 0;
    alignmentIndex < alignmentNames.length;
    alignmentIndex++
  ) {
    var alignmentPosition = find(items, alignmentNames[alignmentIndex]!);
    if (alignmentPosition === -1) continue;
    var alignmentValue = String(items[alignmentPosition]!.value).trim().toLowerCase();
    if (alignmentValue === 'first baseline') {
      items[alignmentPosition]!.value = 'baseline';
    } else if (alignmentValue.indexOf('flex-start') !== -1) {
      items[alignmentPosition]!.value = alignmentValue.replace('flex-start', 'flow-start');
    } else if (alignmentValue.indexOf('flex-end') !== -1) {
      items[alignmentPosition]!.value = alignmentValue.replace('flex-end', 'flow-end');
    }
  }
  var justifyItemsPosition = find(items, 'justify-items');
  if (justifyItemsPosition !== -1) {
    var justifyItemsValue = String(items[justifyItemsPosition]!.value).trim().toLowerCase();
    if (justifyItemsValue === 'legacy') {
      var justifyParent: Node | null =
        element.assignedSlot !== null && element.assignedSlot !== undefined
          ? element.assignedSlot
          : element.parentNode;
      if (justifyParent !== null && justifyParent !== undefined && justifyParent.nodeType === 11) {
        justifyParent = (justifyParent as ShadowRoot).host;
      }
      var legacyParentValue: string | null = null;
      if (justifyParent !== null && justifyParent !== undefined && justifyParent.nodeType === 1) {
        var parentJustify = parentComputedValue(element, 'justify-items');
        if (parentJustify !== null && parentJustify.toLowerCase().startsWith('legacy')) {
          legacyParentValue = parentJustify;
        }
      }
      if (legacyParentValue !== null) {
        items[justifyItemsPosition]!.value = legacyParentValue;
      } else if (justifyItemsValue === 'legacy') {
        items[justifyItemsPosition]!.value = 'normal';
      }
    }
  }
  if (typeof zipHost.__zipSvgAnimatedValue === 'function' && elementHasAnimations(element)) {
    var animatedNames = ['display', 'position', 'float'];
    for (var ai = 0; ai < animatedNames.length; ai++) {
      var animatedName = animatedNames[ai];
      var existingAnimated = find(items, animatedName!);
      if (existingAnimated !== -1 && items[existingAnimated]!.important) continue;
      try {
        var animatedValue = zipHost.__zipSvgAnimatedValue(element, animatedName);
        if (
          animatedValue !== null &&
          animatedValue !== undefined &&
          String(animatedValue).trim() !== ''
        ) {
          if (existingAnimated === -1) {
            put(items, animatedName!, String(animatedValue).trim(), false);
          } else {
            items[existingAnimated]!.value = String(animatedValue).trim();
          }
        }
      } catch (error) {}
    }
  }
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && inNonRenderedSvg(element)) {
    if (find(items, 'width') === -1) put(items, 'width', 'auto', false);
    if (find(items, 'height') === -1) put(items, 'height', 'auto', false);
  }
  if (
    find(items, 'display') === -1 &&
    element.namespaceURI === SVG_NS &&
    typeof element.getAttribute === 'function'
  ) {
    var displayAttribute = element.getAttribute('display');
    if (
      displayAttribute !== null &&
      displayAttribute !== undefined &&
      String(displayAttribute).trim() !== ''
    ) {
      put(items, 'display', String(displayAttribute).trim(), false);
    }
  }
  if (find(items, 'display') === -1) {
    var displayValue = defaultDisplay(element);
    if (typeof zipHost.__zipSvgAnimatedValue === 'function' && elementHasAnimations(element)) {
      try {
        var animatedDisplay = zipHost.__zipSvgAnimatedValue(element, 'display');
        if (
          animatedDisplay !== null &&
          animatedDisplay !== undefined &&
          String(animatedDisplay).trim() !== ''
        ) {
          displayValue = String(animatedDisplay).trim();
        }
      } catch (error) {}
    }
    put(items, 'display', displayValue, false);
  }
  if (element.namespaceURI === SVG_NS && !conditionalAllowed(element)) {
    put(items, 'display', 'none', false);
  }
  var dialogElement =
    element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'dialog';
  var dialogModal = false;
  if (dialogElement && typeof element.matches === 'function') {
    try {
      dialogModal = element.matches(':modal') === true;
    } catch (error) {}
  }
  if (find(items, 'visibility') === -1) {
    put(
      items,
      'visibility',
      dialogModal ? 'visible' : inherited(element, 'visibility', 'visible'),
      false,
    );
  }
  if (dialogElement) {
    var positionIndex = find(items, 'position');
    if (positionIndex === -1) {
      put(items, 'position', dialogModal ? 'fixed' : 'absolute', false);
    } else if (dialogModal) {
      var positionValue = String(items[positionIndex]!.value).trim().toLowerCase();
      if (positionValue === 'static' || positionValue === 'relative') {
        put(items, 'position', 'absolute', false);
      }
    }
    if (find(items, 'overflow') === -1) {
      put(items, 'overflow', dialogModal ? 'auto' : 'visible', false);
    }
    if (find(items, 'overlay') === -1) {
      put(items, 'overlay', dialogModal ? 'auto' : 'none', false);
    }
    if (find(items, 'padding') === -1) {
      put(items, 'padding', '16px', false);
    }
    if (find(items, 'border') === -1 && find(items, 'border-style') === -1) {
      put(items, 'border-style', 'solid', false);
    }
    if (find(items, 'border-width') === -1) {
      put(items, 'border-width', '2px', false);
    }
  }
  var popoverElement =
    element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('popover');
  var popoverOpen = false;
  if (popoverElement && typeof element.matches === 'function') {
    try {
      popoverOpen = element.matches(':popover-open') === true;
    } catch (error) {}
  }
  if (popoverOpen) {
    if (find(items, 'position') === -1) put(items, 'position', 'fixed', false);
    if (find(items, 'inset') === -1) {
      if (find(items, 'top') === -1 && find(items, 'bottom') === -1) put(items, 'top', '0', false);
      if (find(items, 'left') === -1 && find(items, 'right') === -1) put(items, 'left', '0', false);
    }
    if (find(items, 'overflow') === -1) put(items, 'overflow', 'auto', false);
  }
  return { dialogElement: dialogElement };
}
