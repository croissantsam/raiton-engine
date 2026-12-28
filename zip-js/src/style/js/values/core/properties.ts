import { host as zipHost } from 'zip:host';
import { ELEMENTS, MATHML_NS, RULE_DECLS, S, SVG_NS } from './state';
import { isMathmlElement } from './trees';
import { childElementIndex } from './mathml';
import type { StyleItem } from './computed-values';
import { CSSStyleDeclaration } from './declaration';
import { prepareBackgroundImage } from './declaration-checks';
import { envSyntaxValid } from './env';
import { INITIAL_VALUES } from './css-initials';
import { expandShorthandItems, gapShorthandValue, shorthandFromValues } from './shorthands';

export var PROPERTIES = (
  'all align-content align-items align-self alignment-baseline animation animation-composition ' +
  'animation-delay animation-direction animation-duration animation-fill-mode ' +
  'animation-iteration-count animation-name animation-play-state ' +
  'animation-timeline animation-range animation-range-start animation-range-end ' +
  'scroll-timeline scroll-timeline-name scroll-timeline-axis ' +
  'view-timeline view-timeline-name view-timeline-axis view-timeline-inset ' +
  'timeline-scope animation-trigger timeline-trigger timeline-trigger-name ' +
  'timeline-trigger-source ' +
  'timeline-trigger-axis timeline-trigger-entry-range-start ' +
  'timeline-trigger-entry-range-end timeline-trigger-activation-range ' +
  'timeline-trigger-activation-range-start timeline-trigger-activation-range-end ' +
  'timeline-trigger-active-range timeline-trigger-active-range-start ' +
  'timeline-trigger-active-range-end timeline-trigger-exit-range-start ' +
  'timeline-trigger-exit-range-end trigger-scope ' +
  'animation-timing-function background background-color ' +
  'background-image border border-bottom border-collapse border-color border-left ' +
  'border-bottom-width border-left-width border-right-width border-top-width ' +
  'block-size inline-size min-block-size max-block-size min-inline-size max-inline-size ' +
  'block-step block-step-align block-step-insert block-step-round block-step-size ' +
  'padding-block padding-block-start padding-block-end padding-inline padding-inline-start padding-inline-end ' +
  'margin-block margin-block-start margin-block-end margin-inline margin-inline-start margin-inline-end ' +
  'border-block border-block-start border-block-end border-inline border-inline-start border-inline-end ' +
  'border-block-width border-block-style border-block-color border-inline-width border-inline-style border-inline-color ' +
  'border-block-start-width border-block-start-style border-block-start-color ' +
  'border-block-end-width border-block-end-style border-block-end-color ' +
  'border-inline-start-width border-inline-start-style border-inline-start-color ' +
  'border-inline-end-width border-inline-end-style border-inline-end-color ' +
  'contain contain-intrinsic-inline-size contain-intrinsic-block-size ' +
  'container container-name container-type ' +
  'border-image border-radius border-right border-spacing border-style border-top border-width ' +
  'bottom box-shadow box-sizing break-after break-before break-inside box-decoration-break ' +
  'caption-side clear clip clip-path clip-rule color color-adjust ' +
  'color-interpolation color-scheme column-count column-fill columns ' +
  'content-visibility ' +
  'baseline-source baseline-shift column-gap content cursor cx cy d direction display ' +
  'dominant-baseline dynamic-range-limit empty-cells ' +
  'fill fill-opacity fill-rule filter flex flex-basis flex-flow ' +
  'flex-direction flex-grow flex-shrink flex-wrap float flood-color flood-opacity ' +
  'font font-family font-feature-settings font-kerning font-size font-size-adjust ' +
  'font-width font-stretch font-style font-variant font-variant-alternates font-variant-caps font-variant-east-asian ' +
  'font-variant-emoji font-variant-ligatures font-variant-numeric font-variant-position font-weight ' +
  'font-language-override font-optical-sizing font-palette ' +
  'font-synthesis font-synthesis-position font-synthesis-small-caps font-synthesis-style font-synthesis-weight fit-tolerance frame-sizing ' +
  'gap grid-gap grid-row-gap grid-column-gap place-content place-items place-self ' +
  'glyph-orientation-vertical grid grid-area grid-column grid-row grid-template grid-lanes grid-lanes-direction grid-lanes-pack ' +
  'height image-rendering inline-size isolation justify-content left letter-spacing ' +
  'lighting-color line-height link-parameters list-style ' +
  'list-style-type margin margin-bottom margin-left margin-right margin-top margin-trim ' +
  'marker marker-end marker-mid marker-start max-height max-width min-height min-width size min-size max-size ' +
  'mask mask-type object-fit opacity order outline ' +
  'orphans overflow-anchor overflow overflow-x overflow-y overflow-block overflow-inline overscroll-behavior padding padding-bottom padding-left page ' +
  'padding-right padding-top paint-order path-length perspective pointer-events position ' +
  'quotes r resize scale ' +
  'right row-gap ruby-align ruby-merge ruby-overhang ruby-position rx ry shape-image-threshold shape-margin shape-rendering ' +
  'stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset ' +
  'stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width ' +
  'table-layout text-align text-align-all text-align-last text-anchor text-decoration ' +
  'text-box text-box-edge text-box-trim ' +
  'text-decoration-color text-decoration-line text-decoration-style text-decoration-skip-spaces text-indent ' +
  'text-orientation text-overflow text-rendering text-shadow text-transform top transform text-underline-position ' +
  'math-depth math-shift math-style ' +
  'transform-box transform-origin transition transition-behavior transition-delay translate ' +
  'transition-duration transition-property transition-timing-function ' +
  'user-select vector-effect vertical-align visibility ' +
  'unicode-bidi white-space white-space-collapse widows width word-break word-spacing word-wrap ' +
  'alignment-baseline writing-mode x y z-index zoom list-style-position counter-set shape-outside text-emphasis-style text-emphasis-color text-emphasis-position backdrop-filter mix-blend-mode background-blend-mode line-clamp anchor-name position-anchor position-area position-try-fallbacks position-try-order position-try position-visibility anchor-scope hyphens text-combine-upright text-decoration-inset dominant-baseline column-span scrollbar-gutter scrollbar-width ' +
  'border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius flex-line-count column-width column-height column-wrap border-shape corner-shape corner-top-left-shape corner-top-right-shape corner-bottom-right-shape corner-bottom-left-shape -webkit-line-clamp -webkit-box-orient -webkit-box-direction -webkit-box-align -webkit-box-pack -webkit-box-flex ' +
  'rule rule-color rule-style rule-width row-rule row-rule-color row-rule-style row-rule-width ' +
  'column-rule column-rule-color column-rule-style column-rule-width rule-break rule-overlap ' +
  'row-rule-break column-rule-break row-rule-inset row-rule-inset-start row-rule-inset-end ' +
  'rule-inset rule-inset-start rule-inset-end rule-inset-cap rule-inset-junction ' +
  'column-rule-inset column-rule-inset-start column-rule-inset-end ' +
  'column-rule-inset-cap column-rule-inset-junction row-rule-inset-cap row-rule-inset-junction ' +
  'rule-visibility-items column-rule-visibility-items row-rule-visibility-items ' +
  'row-rule-inset-cap-start row-rule-inset-cap-end row-rule-inset-junction-start row-rule-inset-junction-end ' +
  'column-rule-inset-cap-start column-rule-inset-cap-end column-rule-inset-junction-start column-rule-inset-junction-end ' +
  'inset inset-block inset-block-start inset-block-end inset-inline inset-inline-start inset-inline-end scroll-padding scroll-padding-block scroll-padding-inline scroll-behavior scroll-initial-target scroll-margin scroll-margin-block scroll-margin-inline scroll-snap-align scroll-snap-stop scroll-snap-type tab-size caret-color accent-color text-decoration-thickness text-underline-offset text-emphasis ' +
  'text-emphasis-color text-emphasis-position text-emphasis-style text-decoration-skip-ink ' +
  '-webkit-text-fill-color -webkit-text-stroke-color -webkit-text-stroke-width ' +
  'background-clip background-origin background-repeat background-size background-position background-attachment ' +
  'border-top-color border-right-color border-bottom-color border-left-color ' +
  '-webkit-border-radius -webkit-border-top-left-radius -webkit-border-top-right-radius -webkit-border-bottom-right-radius -webkit-border-bottom-left-radius'
).split(' ');

// Every property with a known initial value also has a declaration getter.
for (var initialName in INITIAL_VALUES) {
  if (PROPERTIES.indexOf(initialName) === -1) PROPERTIES.push(initialName);
}

export var NAME = /^(--[A-Za-z0-9_\u0080-\uFFFF-]+|-?-?[a-z][a-z0-9-]*)$/;

export function isName(name: string): boolean {
  return NAME.test(name);
}

// Trims only CSS whitespace (space, tab, LF, CR, FF). Unlike String.trim it
// keeps U+000B and other characters that JS treats as whitespace.
export function cssTrim(text: string): string {
  return String(text).replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, '');
}

export function toUnsignedLong(value: unknown): number {
  var number = Number(value);
  if (!isFinite(number) || number === 0) {
    return 0;
  }
  return number >>> 0;
}

export function elementOf(target: CSSStyleDeclaration): Element {
  var element = ELEMENTS.get(target);
  if (element === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return element;
}

export function declarationElement(target: CSSStyleDeclaration): Element | null {
  var element = ELEMENTS.get(target);
  if (element !== undefined) return element;
  return RULE_DECLS.has(target) ? null : elementOf(target);
}

export function requireElement(node: Element | null | undefined): Element {
  if (!node || node.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  return node;
}

export function camelCase(name: string): string {
  return name.replace(/-([a-z])/g, function (_match: string, letter: string): string {
    return letter.toUpperCase();
  });
}

export function dashedName(name: string): string {
  return name.replace(/[A-Z]/g, function (letter: string): string {
    return '-' + letter.toLowerCase();
  });
}

// Reports whether a standard property value has a top-level `{}` block that is
// not the whole value. A whole-value block is valid only when it contains a
// var() reference; every other block in a standard declaration is invalid.
export function hasOutsideBlock(text: string): boolean {
  var parens = 0;
  var braces = 0;
  var braceStart = -1;
  var braceEnd = -1;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '\\') {
      index++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '[') parens++;
    else if (ch === ')' || ch === ']') parens = Math.max(0, parens - 1);
    if (parens > 0) continue;
    if (ch === '{') {
      if (braces === 0) braceStart = index;
      braces++;
    } else if (ch === '}') {
      if (braces === 0) return true;
      braces--;
      if (braces === 0) braceEnd = index;
    }
  }
  if (braces !== 0) return true;
  if (braceStart === -1) return false;
  return braceStart !== 0 || braceEnd !== text.length - 1;
}

// Removes CSS comments outside strings, keeping a `/*` inside a string as
// text. Comment tokens are replaced by one space so adjacent identifiers stay
// separate.
export function stripCssComments(text: string): string {
  var out = '';
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      out += ch;
      if (ch === '\\' && index + 1 < text.length) {
        index++;
        out += text.charAt(index);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && text.charAt(index + 1) === '*') {
      var close = text.indexOf('*/', index + 2);
      out += ' ';
      index = close === -1 ? text.length : close + 1;
      continue;
    }
    out += ch;
  }
  return out;
}

// Splits a declaration list at top-level semicolons, skipping strings, comments
// and bracketed blocks so a `;` inside a function, block or string stays part
// of its declaration.
function splitDeclarations(source: string): string[] {
  var parts: string[] = [];
  var start = 0;
  var index = 0;
  var parens = 0;
  var brackets = 0;
  var braces = 0;
  var quote = '';
  var fresh = true;
  while (index < source.length) {
    var ch = source.charAt(index);
    if (quote !== '') {
      if (ch === '\\') {
        index += 2;
        continue;
      }
      if (ch === quote) quote = '';
      index++;
      continue;
    }
    if (source.slice(index, index + 2) === '/*') {
      var close = source.indexOf('*/', index + 2);
      index = close === -1 ? source.length : close + 2;
      continue;
    }
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      index++;
      continue;
    }
    // An at-rule inside a declaration list is skipped up to its `;` or the
    // end of its block; the declarations after it still parse.
    if (fresh && ch === '@') {
      index++;
      var atParens = 0;
      var atBrackets = 0;
      var atBraces = 0;
      var atQuote = '';
      while (index < source.length) {
        var atChar = source.charAt(index);
        if (atQuote !== '') {
          if (atChar === '\\') {
            index += 2;
            continue;
          }
          if (atChar === atQuote) atQuote = '';
          index++;
          continue;
        }
        if (source.slice(index, index + 2) === '/*') {
          var atClose = source.indexOf('*/', index + 2);
          index = atClose === -1 ? source.length : atClose + 2;
          continue;
        }
        if (atChar === '"' || atChar === "'") {
          atQuote = atChar;
          index++;
          continue;
        }
        if (atChar === '(') atParens++;
        else if (atChar === ')') atParens = Math.max(0, atParens - 1);
        else if (atChar === '[') atBrackets++;
        else if (atChar === ']') atBrackets = Math.max(0, atBrackets - 1);
        else if (atChar === '{') atBraces++;
        else if (atChar === '}') {
          if (atBraces > 0) atBraces--;
          index++;
          if (atBraces === 0 && atParens === 0 && atBrackets === 0) break;
          continue;
        } else if (atChar === ';' && atParens === 0 && atBrackets === 0 && atBraces === 0) {
          index++;
          break;
        }
        index++;
      }
      start = index;
      fresh = true;
      continue;
    }
    fresh = false;
    if (ch === '"' || ch === "'") {
      quote = ch;
      index++;
      continue;
    }
    if (ch === '(') parens++;
    else if (ch === ')') parens = Math.max(0, parens - 1);
    else if (ch === '[') brackets++;
    else if (ch === ']') brackets = Math.max(0, brackets - 1);
    else if (ch === '{') braces++;
    else if (ch === '}') braces = Math.max(0, braces - 1);
    else if (ch === ';' && parens === 0 && brackets === 0 && braces === 0) {
      parts.push(source.slice(start, index));
      start = index + 1;
      fresh = true;
    }
    index++;
  }
  parts.push(source.slice(start));
  return parts;
}

function validOpenGradientCursor(value: string): boolean {
  var lower = value.toLowerCase();
  if (lower.indexOf('linear-gradient(') !== 0 && lower.indexOf('conic-gradient(') !== 0) {
    return false;
  }
  var depth = 0;
  for (var i = 0; i < value.length; i++) {
    if (value.charAt(i) === '(') depth++;
    else if (value.charAt(i) === ')') depth--;
    if (depth < 0) return false;
  }
  if (depth !== 1) return false;
  var comma = value.lastIndexOf(',');
  if (comma === -1) return false;
  return /^(?:auto|none|pointer|crosshair|default|text|move|help|wait|progress);?$/i.test(
    value.slice(comma + 1).trim(),
  );
}

function validValueSyntax(value: string): boolean {
  var quote = '';
  var parens = 0;
  var brackets = 0;
  var braces = 0;
  for (var index = 0; index < value.length; index++) {
    var ch = value.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '\\') {
      index++;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') parens++;
    else if (ch === ')') {
      parens--;
      if (parens < 0) return false;
    } else if (ch === '[') brackets++;
    else if (ch === ']') {
      brackets--;
      if (brackets < 0) return false;
    } else if (ch === '{') braces++;
    else if (ch === '}') {
      braces--;
      if (braces < 0) return false;
    }
  }
  return quote === '' && parens === 0 && brackets === 0 && braces === 0;
}

function topLevelColon(part: string): number {
  var parens = 0;
  var brackets = 0;
  var braces = 0;
  var quote = '';
  for (var index = 0; index < part.length; index++) {
    var ch = part.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (part.slice(index, index + 2) === '/*') {
      var close = part.indexOf('*/', index + 2);
      if (close === -1) return -1;
      index = close + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') parens++;
    else if (ch === ')') parens = Math.max(0, parens - 1);
    else if (ch === '[') brackets++;
    else if (ch === ']') brackets = Math.max(0, brackets - 1);
    else if (ch === '{') braces++;
    else if (ch === '}') braces = Math.max(0, braces - 1);
    else if (ch === ':' && parens === 0 && brackets === 0 && braces === 0) return index;
  }
  return -1;
}

// An escaped EOF in an ident, dimension or url token becomes U+FFFD; in a
// string it is ignored and the string closes.
export function normalizeEscapedEof(value: string): string {
  if (value.charAt(value.length - 1) !== '\\') return value;
  var quote = '';
  var stack: string[] = [];
  var comment = false;
  var index = 0;
  while (index < value.length) {
    var ch = value.charAt(index);
    if (comment) {
      if (ch === '*' && value.charAt(index + 1) === '/') {
        comment = false;
        index += 2;
      } else {
        index++;
      }
      continue;
    }
    if (quote !== '') {
      if (ch === '\\') {
        if (index === value.length - 1) return value.slice(0, -1) + quote;
        index += 2;
        continue;
      }
      if (ch === quote) quote = '';
      index++;
      continue;
    }
    if (value.slice(index, index + 2) === '/*') {
      comment = true;
      index += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      index++;
      continue;
    }
    if (ch === '\\') {
      if (index === value.length - 1) {
        if (stack.length > 0 && stack[stack.length - 1] === 'url') {
          return value.slice(0, -1) + '\ufffd)';
        }
        return value.slice(0, -1) + '\ufffd';
      }
      index += 2;
      continue;
    }
    if (ch === '(') {
      var nameMatch = /[a-zA-Z-]+$/.exec(value.slice(0, index));
      stack.push(nameMatch === null ? '' : nameMatch[0].toLowerCase());
      index++;
      continue;
    }
    if (ch === ')') {
      stack.pop();
      index++;
      continue;
    }
    index++;
  }
  return value;
}

export function parse(text: unknown, keepPageSize?: boolean): StyleItem[] {
  var items: StyleItem[] = [];
  var parts = splitDeclarations(String(text));
  for (var index = 0; index < parts.length; index++) {
    var part = cssTrim(parts[index]!);
    if (part === '') {
      continue;
    }
    var colon = topLevelColon(part);
    if (colon < 1) {
      continue;
    }
    var rawName = cssTrim(part.slice(0, colon).replace(/\/\*[\s\S]*?\*\//g, ''));
    var name = rawName.startsWith('--') ? rawName : rawName.toLowerCase();
    if (!isName(name)) {
      continue;
    }
    var custom = name.startsWith('--');
    var value = cssTrim(part.slice(colon + 1));
    if (!custom) {
      value = cssTrim(stripCssComments(value));
      if (name === 'background-image') {
        var normalizedImage = prepareBackgroundImage(value);
        if (normalizedImage === null) continue;
        value = normalizedImage;
      }
      if (
        name === 'cursor' &&
        validOpenGradientCursor(value) &&
        value.charAt(value.length - 1) === ';'
      ) {
        value = cssTrim(value.slice(0, -1));
      }
      if (
        (hasOutsideBlock(value) || !validValueSyntax(value) || value.charAt(0) === ':') &&
        !(name === 'cursor' && validOpenGradientCursor(value))
      ) {
        continue;
      }
      if (!envSyntaxValid(value)) continue;
    } else {
      value = normalizeEscapedEof(value);
    }
    var important = false;
    var bang = value.toLowerCase().lastIndexOf('!important');
    if (bang !== -1 && cssTrim(value.slice(bang + 10)) === '') {
      important = true;
      value = cssTrim(value.slice(0, bang));
    }
    if (value === '') {
      continue;
    }
    put(items, name, value, important);
  }
  expandShorthandItems(items, keepPageSize);
  return items;
}

export function cascadePut(
  items: StyleItem[],
  name: string,
  value: string,
  important: boolean,
): void {
  for (var index = 0; index < items.length; index++) {
    if (items[index]!.name === name) {
      if (items[index]!.important && !important) return;
      items.splice(index, 1);
      items.push({ name: name, value: value, important: important });
      return;
    }
  }
  items.push({ name: name, value: value, important: important });
}

export function put(items: StyleItem[], name: string, value: string, important: boolean): void {
  var index;
  for (index = 0; index < items.length; index++) {
    if (items[index]!.name === name) {
      items[index]!.value = value;
      items[index]!.important = important;
      return;
    }
  }
  items.push({ name: name, value: value, important: important });
}

export function find(items: StyleItem[], name: string): number {
  var index;
  for (index = 0; index < items.length; index++) {
    if (items[index]!.name === name) {
      return index;
    }
  }
  return -1;
}

export function serializeOne(item: StyleItem): string {
  return item.name + ': ' + item.value + (item.important ? ' !important' : '') + ';';
}

export function serialize(items: StyleItem[]): string {
  var rowPosition = find(items, 'row-gap');
  var columnPosition = find(items, 'column-gap');
  var gap = '';
  if (
    rowPosition !== -1 &&
    columnPosition !== -1 &&
    items[rowPosition]!.important === items[columnPosition]!.important
  ) {
    gap = gapShorthandValue(items[rowPosition]!.value, items[columnPosition]!.value);
  }
  var gridLonghands = [
    'grid-template-rows',
    'grid-template-columns',
    'grid-template-areas',
    'grid-auto-rows',
    'grid-auto-columns',
    'grid-auto-flow',
  ];
  var getGrid = function (longhand: string): string {
    var gridPosition = find(items, longhand);
    return gridPosition === -1 ? '' : items[gridPosition]!.value;
  };
  var gridPositions: number[] = [];
  var gridSameImportance = true;
  for (var gridIndex = 0; gridIndex < gridLonghands.length; gridIndex++) {
    var longhandPosition = find(items, gridLonghands[gridIndex]!);
    if (longhandPosition === -1) continue;
    gridPositions.push(longhandPosition);
    if (items[longhandPosition]!.important !== items[gridPositions[0]!]!.important) {
      gridSameImportance = false;
    }
  }
  var gridShorthand = '';
  var templateShorthand = '';
  var gridSkip: number[] = [];
  var templateSkip: number[] = [];
  if (gridSameImportance) {
    if (gridPositions.length === 6) {
      gridShorthand = shorthandFromValues('grid', getGrid);
      if (gridShorthand !== '') {
        gridSkip = gridPositions;
      } else {
        templateShorthand = shorthandFromValues('grid-template', getGrid);
        if (templateShorthand !== '') templateSkip = gridPositions.slice(0, 3);
      }
    } else if (gridPositions.length === 3) {
      templateShorthand = shorthandFromValues('grid-template', getGrid);
      if (templateShorthand !== '') templateSkip = gridPositions;
    }
  }
  var gridEmit = gridSkip.length > 0 ? Math.min(...gridSkip) : -1;
  var templateEmit = templateSkip.length > 0 ? Math.min(...templateSkip) : -1;
  function shorthandGroup(
    names: string[],
    shorthand: string,
  ): { value: string; positions: number[] } | null {
    var positions: number[] = [];
    var importance: boolean | null = null;
    var getter = function (longhand: string): string {
      var position = find(items, longhand);
      return position === -1 ? '' : items[position]!.value;
    };
    for (var groupIndex = 0; groupIndex < names.length; groupIndex++) {
      var longhandPosition = find(items, names[groupIndex]!);
      if (longhandPosition === -1) return null;
      if (importance === null) importance = items[longhandPosition]!.important;
      else if (items[longhandPosition]!.important !== importance) return null;
      positions.push(longhandPosition);
    }
    var value = shorthandFromValues(shorthand, getter);
    if (value === '') return null;
    return { value: value, positions: positions };
  }
  var flexGroup = shorthandGroup(['flex-grow', 'flex-shrink', 'flex-basis'], 'flex');
  var flowGroup = shorthandGroup(['flex-direction', 'flex-wrap'], 'flex-flow');
  var marginGroup = shorthandGroup(
    ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'],
    'margin',
  );
  var paddingGroup = shorthandGroup(
    ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
    'padding',
  );
  var flexSkip: number[] = flexGroup === null ? [] : flexGroup.positions;
  var flowSkip: number[] = flowGroup === null ? [] : flowGroup.positions;
  var flexEmit = flexSkip.length > 0 ? Math.min(...flexSkip) : -1;
  var flowEmit = flowSkip.length > 0 ? Math.min(...flowSkip) : -1;
  var marginSkip: number[] = marginGroup === null ? [] : marginGroup.positions;
  var paddingSkip: number[] = paddingGroup === null ? [] : paddingGroup.positions;
  var marginEmit = marginSkip.length > 0 ? Math.min(...marginSkip) : -1;
  var paddingEmit = paddingSkip.length > 0 ? Math.min(...paddingSkip) : -1;
  var parts: string[] = [];
  var emitted = false;
  var emittedGrid = false;
  var emittedTemplate = false;
  var emittedFlex = false;
  var emittedFlow = false;
  var emittedMargin = false;
  var emittedPadding = false;
  for (var index = 0; index < items.length; index++) {
    if (gap !== '' && (index === rowPosition || index === columnPosition)) {
      if (!emitted) {
        parts.push(serializeOne({ name: 'gap', value: gap, important: items[index]!.important }));
        emitted = true;
      }
      continue;
    }
    if (gridSkip.indexOf(index) !== -1) {
      if (!emittedGrid && index === gridEmit) {
        parts.push(
          serializeOne({ name: 'grid', value: gridShorthand, important: items[index]!.important }),
        );
        emittedGrid = true;
      }
      continue;
    }
    if (templateSkip.indexOf(index) !== -1) {
      if (!emittedTemplate && index === templateEmit) {
        parts.push(
          serializeOne({
            name: 'grid-template',
            value: templateShorthand,
            important: items[index]!.important,
          }),
        );
        emittedTemplate = true;
      }
      continue;
    }
    if (flexSkip.indexOf(index) !== -1) {
      if (!emittedFlex && index === flexEmit) {
        parts.push(
          serializeOne({
            name: 'flex',
            value: flexGroup!.value,
            important: items[index]!.important,
          }),
        );
        emittedFlex = true;
      }
      continue;
    }
    if (flowSkip.indexOf(index) !== -1) {
      if (!emittedFlow && index === flowEmit) {
        parts.push(
          serializeOne({
            name: 'flex-flow',
            value: flowGroup!.value,
            important: items[index]!.important,
          }),
        );
        emittedFlow = true;
      }
      continue;
    }
    if (marginSkip.indexOf(index) !== -1) {
      if (!emittedMargin && index === marginEmit) {
        parts.push(
          serializeOne({
            name: 'margin',
            value: marginGroup!.value,
            important: items[index]!.important,
          }),
        );
        emittedMargin = true;
      }
      continue;
    }
    if (paddingSkip.indexOf(index) !== -1) {
      if (!emittedPadding && index === paddingEmit) {
        parts.push(
          serializeOne({
            name: 'padding',
            value: paddingGroup!.value,
            important: items[index]!.important,
          }),
        );
        emittedPadding = true;
      }
      continue;
    }
    parts.push(serializeOne(items[index]!));
  }
  return parts.join(' ');
}

export function textOf(element: Element): string {
  // Only the null-namespace `style` attribute is inline style; a namespaced
  // attribute of the same name stays out of it.
  var text = (
    zipHost.__zipGetAttributeNS !== undefined
      ? zipHost.__zipGetAttributeNS(element, '', 'style')
      : zipHost.__zipAttributeGet(element, 'style', false)
  ) as string | null | undefined;
  if (text === null) return '';
  if (
    element !== null &&
    element !== undefined &&
    typeof (element as unknown as { __zipCSPBlockedStyleAttr?: string })
      .__zipCSPBlockedStyleAttr === 'string' &&
    (element as unknown as { __zipCSPBlockedStyleAttr?: string }).__zipCSPBlockedStyleAttr === text
  ) {
    return '';
  }
  return text as string;
}

// A computed declaration always carries `display`, `visibility` and `color`,
// taken from the inline style first, then from an ancestor, then from the
// defaults of the element.

export var INLINE_TAGS: Record<string, boolean> = {
  span: true,
  a: true,
  em: true,
  strong: true,
  b: true,
  i: true,
  u: true,
  s: true,
  small: true,
  big: true,
  code: true,
  kbd: true,
  samp: true,
  var: true,
  cite: true,
  q: true,
  abbr: true,
  time: true,
  label: true,
  sub: true,
  sup: true,
  mark: true,
  bdi: true,
  bdo: true,
  br: true,
  wbr: true,
  img: true,
  input: true,
  select: true,
  textarea: true,
  button: true,
  output: true,
  meter: true,
  progress: true,
  canvas: true,
  iframe: true,
  object: true,
  embed: true,
  video: true,
  audio: true,
  map: true,
  font: true,
  tt: true,
  del: true,
  ins: true,
};

export var NO_DISPLAY_TAGS: Record<string, boolean> = {
  head: true,
  script: true,
  style: true,
  meta: true,
  link: true,
  title: true,
  template: true,
  base: true,
  param: true,
  source: true,
  track: true,
  datalist: true,
  area: true,
  noscript: true,
};

// `hidden=until-found` keeps the box and hides its content instead.

export function hiddenUntilFound(element: Element): boolean {
  if (typeof element.getAttribute !== 'function') return false;
  var value = element.getAttribute('hidden');
  return value !== null && String(value).toLowerCase() === 'until-found';
}

export var SVG_INLINE_DISPLAY: Record<string, boolean> = {
  defs: true,
  title: true,
  desc: true,
  metadata: true,
  symbol: true,
  marker: true,
  clippath: true,
  mask: true,
  lineargradient: true,
  radialgradient: true,
  pattern: true,
  script: true,
  style: true,
};

export function defaultDisplay(element: Element): string {
  if (
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('hidden') &&
    !hiddenUntilFound(element)
  ) {
    return 'none';
  }
  var tag = String(element.localName || '').toLowerCase();
  if (element.namespaceURI === MATHML_NS) {
    if (tag === 'annotation' || tag === 'annotation-xml') return 'none';
    var mathParent = element.parentNode;
    if (isMathmlElement(mathParent)) {
      var parentTag = String(mathParent.localName || '').toLowerCase();
      if (parentTag === 'semantics' || parentTag === 'maction') {
        if (childElementIndex(mathParent, element) > 0) return 'none';
        return 'block math';
      }
    }
    if (tag === 'mtable') return 'inline-table';
    if (tag === 'mtr') return 'table-row';
    if (tag === 'mtd') return 'table-cell';
    if (tag === 'math') {
      var mathDisplay =
        typeof element.getAttribute === 'function' ? element.getAttribute('display') : null;
      if (
        mathDisplay !== null &&
        mathDisplay !== undefined &&
        String(mathDisplay).trim().toLowerCase() === 'block'
      )
        return 'block';
      return 'inline';
    }
    return 'inline';
  }
  if (element.namespaceURI === SVG_NS && SVG_INLINE_DISPLAY[tag] === true) {
    return 'inline';
  }
  if (NO_DISPLAY_TAGS[tag] === true) return 'none';
  var hasPopoverAttribute =
    typeof element.hasAttribute === 'function' && element.hasAttribute('popover');
  if (tag === 'dialog') {
    if (typeof element.hasAttribute === 'function' && element.hasAttribute('open')) {
      return 'block';
    }
    if (hasPopoverAttribute) {
      try {
        if (typeof element.matches === 'function' && element.matches(':popover-open') === true)
          return 'block';
      } catch (error) {}
    }
    return 'none';
  }
  if (hasPopoverAttribute) {
    try {
      if (typeof element.matches === 'function' && element.matches(':popover-open') === true) {
        return INLINE_TAGS[tag] === true ? 'inline' : 'block';
      }
    } catch (error) {}
    return 'none';
  }
  if (tag === 'option') {
    // A clone in a selectedcontent is rendered only while it is selected.
    var optionParent = element.parentNode;
    if (
      optionParent !== null &&
      optionParent !== undefined &&
      optionParent.nodeType === 1 &&
      String((optionParent as Element).localName || '').toLowerCase() === 'selectedcontent'
    ) {
      try {
        if ((element as unknown as { selected?: boolean }).selected !== true) return 'none';
      } catch (error) {}
    }
  }
  if (tag === 'ruby') return 'ruby';
  if (tag === 'rt') return 'ruby-text';
  if (INLINE_TAGS[tag] === true) return 'inline';
  return 'block';
}

export function inherited(element: Element, name: string, fallback: string): string {
  var node: Node | null = element;
  for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
    if (node.nodeType !== 1) break;
    var items = parse(textOf(node as Element));
    var position = find(items, name);
    if (position !== -1 && items[position]!.value !== 'inherit') {
      return items[position]!.value;
    }
    node = node.parentNode;
  }
  return fallback;
}

// The width and height of a canvas are its content attributes, parsed as
// non-negative integers, and the computed value is that size in CSS pixels.
// A missing attribute gives the default canvas size; an attribute that does
// not start with digits gives zero.

export function canvasDimension(element: Element, name: string, fallback: number): number {
  var text = typeof element.getAttribute === 'function' ? element.getAttribute(name) : null;
  if (text === null || text === undefined) return fallback;
  var value = String(text);
  var index = 0;
  while (index < value.length) {
    var space = value.charCodeAt(index);
    if (space === 32 || space === 9 || space === 10 || space === 12 || space === 13) {
      index++;
    } else {
      break;
    }
  }
  if (value.charAt(index) === '+') index++;
  var start = index;
  while (index < value.length) {
    var code = value.charCodeAt(index);
    if (code < 48 || code > 57) break;
    index++;
  }
  if (index === start) return 0;
  var number = Number(value.slice(start, index));
  return isFinite(number) ? number : 0;
}
