import { MATHML_NS, SVG_NS } from './state';
import { fmtNum } from './normalize-length';
import { find, inherited, put } from './properties';
import { inheritedDirectionOf, inheritedFontFamilyOf, mathDepthFor, mathStyleOf } from './mathml';
import { mathRootDefaults } from './computed-values';
import { computedTextLengths } from './text-lengths';
import { parentComputedValue, rootLineHeightOf } from './computed-items-lookup';
import type { StyleItem } from './computed-values-types';

export function applyMathmlTextValues(
  element: Element,
  items: StyleItem[],
  preFontSize: number,
  preRootFontSize: number,
): void {
  if (element.namespaceURI === MATHML_NS) {
    var mathTag = String(element.localName || '').toLowerCase();
    if (mathTag !== 'math' && find(items, 'direction') === -1) {
      put(items, 'direction', inheritedDirectionOf(element), false);
    }
    if (find(items, 'math-style') === -1) {
      put(items, 'math-style', mathStyleOf(element), false);
    }
    put(items, 'math-depth', String(mathDepthFor(element)), false);
    if (find(items, 'math-shift') === -1) {
      put(items, 'math-shift', 'normal', false);
    }
    if (mathTag === 'merror' && find(items, 'border') === -1) {
      if (find(items, 'border-style') === -1) put(items, 'border-style', 'solid', false);
      if (find(items, 'border-width') === -1) put(items, 'border-width', '1px', false);
      if (find(items, 'border-color') === -1) put(items, 'border-color', 'rgb(255, 0, 0)', false);
    }
    if (mathTag === 'mphantom') {
      put(items, 'visibility', 'hidden', false);
    }
    var mathDisplay = find(items, 'display');
    if (mathDisplay !== -1) {
      var mathDisplayValue = String(items[mathDisplay]!.value).trim().toLowerCase();
      if (mathDisplayValue === 'contents') {
        put(items, 'display', 'none', false);
        mathDisplayValue = 'none';
      }
      var mathPositionPos = find(items, 'position');
      var mathPositionValue =
        mathPositionPos === -1
          ? 'static'
          : String(items[mathPositionPos]!.value).trim().toLowerCase();
      var mathFloatPos = find(items, 'float');
      var mathFloatValue =
        mathFloatPos === -1 ? 'none' : String(items[mathFloatPos]!.value).trim().toLowerCase();
      if (
        (mathPositionValue === 'absolute' ||
          mathPositionValue === 'fixed' ||
          mathFloatValue === 'left' ||
          mathFloatValue === 'right') &&
        (mathDisplayValue === 'inline' ||
          mathDisplayValue === 'inline-block' ||
          mathDisplayValue === 'table-cell')
      ) {
        put(items, 'display', 'block', false);
      }
    }
    put(items, 'writing-mode', 'horizontal-tb', false);
    if (find(items, 'text-transform') === -1) {
      if (mathTag === 'mi') {
        put(items, 'text-transform', 'math-auto', false);
      } else {
        var inheritedTransform = inherited(element.parentNode as Element, 'text-transform', 'none');
        put(items, 'text-transform', inheritedTransform, false);
      }
    }
    var mathDirPos = find(items, 'direction');
    var mathRtl =
      mathDirPos !== -1 && String(items[mathDirPos]!.value).trim().toLowerCase() === 'rtl';
    var inlineStart = mathRtl ? 'right' : 'left';
    var inlineEnd = mathRtl ? 'left' : 'right';
    var logicalPrefixes = ['padding', 'margin'];
    for (var lp = 0; lp < logicalPrefixes.length; lp++) {
      var prefix = logicalPrefixes[lp];
      var inlineShort = find(items, prefix + '-inline');
      if (inlineShort !== -1) {
        var inlineValue = items[inlineShort]!.value;
        var inlineImportant = items[inlineShort]!.important;
        if (find(items, prefix + '-left') === -1) {
          put(items, prefix + '-left', inlineValue, inlineImportant);
        }
        if (find(items, prefix + '-right') === -1) {
          put(items, prefix + '-right', inlineValue, inlineImportant);
        }
      }
      var blockShort = find(items, prefix + '-block');
      if (blockShort !== -1) {
        var blockValue = items[blockShort]!.value;
        var blockImportant = items[blockShort]!.important;
        if (find(items, prefix + '-top') === -1) {
          put(items, prefix + '-top', blockValue, blockImportant);
        }
        if (find(items, prefix + '-bottom') === -1) {
          put(items, prefix + '-bottom', blockValue, blockImportant);
        }
      }
      if (
        prefix === 'padding' &&
        mathTag === 'mfrac' &&
        find(items, 'padding') === -1 &&
        find(items, 'padding-inline') === -1 &&
        find(items, 'padding-block') === -1 &&
        find(items, 'padding-left') === -1 &&
        find(items, 'padding-right') === -1 &&
        find(items, 'padding-inline-start') === -1 &&
        find(items, 'padding-inline-end') === -1
      ) {
        put(items, 'padding-left', '1px', false);
        put(items, 'padding-right', '1px', false);
      }
      var sideMap = [
        [prefix + '-block-start', prefix + '-top'],
        [prefix + '-block-end', prefix + '-bottom'],
        [prefix + '-inline-start', prefix + '-' + inlineStart],
        [prefix + '-inline-end', prefix + '-' + inlineEnd],
      ];
      for (var sm = 0; sm < sideMap.length; sm++) {
        var logPos = find(items, sideMap[sm]![0]!);
        var physPos = find(items, sideMap[sm]![1]!);
        if (logPos !== -1 && physPos === -1) {
          put(items, sideMap[sm]![1]!, items[logPos]!.value, items[logPos]!.important);
        } else if (physPos !== -1 && logPos === -1) {
          put(items, sideMap[sm]![0]!, items[physPos]!.value, items[physPos]!.important);
        }
      }
    }
    var borderLogicalSides = [
      ['border-inline-start', 'border-' + inlineStart],
      ['border-inline-end', 'border-' + inlineEnd],
      ['border-block-start', 'border-top'],
      ['border-block-end', 'border-bottom'],
    ];
    var borderSuffixes = ['', '-width', '-style', '-color'];
    for (var bs = 0; bs < borderLogicalSides.length; bs++) {
      var borderLogical = borderLogicalSides[bs]![0]!;
      var borderPhysical = borderLogicalSides[bs]![1]!;
      for (var bf = 0; bf < borderSuffixes.length; bf++) {
        var logPos = find(items, borderLogical + borderSuffixes[bf]!);
        if (logPos === -1) continue;
        var logImportant = items[logPos]!.important;
        put(items, borderPhysical + borderSuffixes[bf]!, items[logPos]!.value, logImportant);
      }
    }
    var borderLogicalShorthands: [string, string[]][] = [
      ['border-inline', ['border-left', 'border-right']],
      ['border-block', ['border-top', 'border-bottom']],
    ];
    for (var bsh = 0; bsh < borderLogicalShorthands.length; bsh++) {
      var shorthandName = borderLogicalShorthands[bsh]![0];
      var shorthandPos = find(items, shorthandName);
      if (shorthandPos === -1) continue;
      var shorthandValue = items[shorthandPos]!.value;
      var shorthandImportant = items[shorthandPos]!.important;
      var shorthandTargets = borderLogicalShorthands[bsh]![1];
      for (var bt = 0; bt < shorthandTargets.length; bt++) {
        put(items, shorthandTargets[bt]!, shorthandValue, shorthandImportant);
      }
    }
    if (mathTag === 'mtd') {
      if (find(items, 'text-align') === -1) put(items, 'text-align', 'center', false);
      var mtdPaddingNames = [
        'padding',
        'padding-inline',
        'padding-block',
        'padding-left',
        'padding-right',
        'padding-top',
        'padding-bottom',
        'padding-inline-start',
        'padding-inline-end',
        'padding-block-start',
        'padding-block-end',
      ];
      var mtdHasPadding = false;
      for (var mp = 0; mp < mtdPaddingNames.length; mp++) {
        if (find(items, mtdPaddingNames[mp]!) !== -1) {
          mtdHasPadding = true;
          break;
        }
      }
      if (!mtdHasPadding) {
        var mtdFamily = inheritedFontFamilyOf(element).toLowerCase();
        var mtdAhem = /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(mtdFamily);
        var mtdPad = fmtNum(preFontSize * (mtdAhem ? 0.4 : 0.25)) + 'px';
        put(items, 'padding-left', mtdPad, false);
        put(items, 'padding-right', mtdPad, false);
        put(items, 'padding-top', mtdPad, false);
        put(items, 'padding-bottom', mtdPad, false);
      }
    }
    if (mathTag === 'math') mathRootDefaults(items, preFontSize);
  }
  if (element.namespaceURI !== SVG_NS) {
    computedTextLengths(
      items,
      preFontSize,
      preRootFontSize,
      function (name: string): string | null {
        return parentComputedValue(element, name);
      },
      rootLineHeightOf(element, preRootFontSize),
      element,
    );
  }
  if (find(items, 'font-family') === -1) {
    var inheritedFamily = inheritedFontFamilyOf(element);
    if (inheritedFamily !== '') put(items, 'font-family', inheritedFamily, false);
  }
}
