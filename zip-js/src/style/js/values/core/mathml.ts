import { host as zipHost } from 'zip:host';
import { MATHML_NS } from './state';
import {
  asciiLower,
  dimensionValue,
  htmlAttribute,
  isMathmlElement,
  mathmlAttribute,
  pixelLengthValue,
} from './trees';
import { elementRaw } from './computed-values';

export function mathAccentAttr(element: Element, name: string): boolean {
  var value = mathmlAttribute(element, name);
  return value !== null && value.toLowerCase() === 'true';
}

export function mathPositionCompact(parent: Element, child: Element): boolean {
  var parentTag = String(parent.localName || '').toLowerCase();
  if (parentTag === 'mfrac') return true;
  // Only the script and root containers depend on the child position. Read
  // it there, so a wide row does not scan its children for each token.
  if (parentTag === 'mroot') return childElementIndex(parent, child) === 1;
  if (
    parentTag === 'msub' ||
    parentTag === 'msup' ||
    parentTag === 'msubsup' ||
    parentTag === 'munder' ||
    parentTag === 'mover' ||
    parentTag === 'munderover' ||
    parentTag === 'mmultiscripts'
  ) {
    return childElementIndex(parent, child) > 0;
  }
  return false;
}

export function mathStyleOf(element: Element): string {
  var node: Node | null = element;
  var guard = 0;
  while (isMathmlElement(node) && guard < 64) {
    var explicit = elementRaw(node, 'math-style', false);
    if (explicit !== null) {
      var explicitValue = String(explicit.raw).trim().toLowerCase();
      if (explicitValue === 'normal' || explicitValue === 'compact') return explicitValue;
      if (explicitValue !== 'inherit' && explicitValue !== 'unset') {
        // Fall through to the presentational hint when the CSS value is not valid.
      } else {
        node = node.parentNode;
        guard++;
        continue;
      }
    }
    var displaystyle = mathmlAttribute(node, 'displaystyle');
    if (displaystyle !== null) {
      var loweredStyle = displaystyle.toLowerCase();
      if (loweredStyle === 'true') return 'normal';
      if (loweredStyle === 'false') return 'compact';
    }
    if (isMathmlElement(node.parentNode) && mathPositionCompact(node.parentNode, node))
      return 'compact';
    var tag = String(node.localName || '').toLowerCase();
    if (tag === 'math') {
      var display = mathmlAttribute(node, 'display');
      if (display !== null && display.toLowerCase() === 'block') return 'normal';
      return 'compact';
    }
    if (tag === 'mtable') return 'compact';
    node = node.parentNode;
    guard++;
  }
  return 'compact';
}

export function childElementIndex(parent: Element, child: Element): number {
  var items = parent.children;
  if (items !== null && items !== undefined) {
    for (var index = 0; index < items.length; index++) {
      if (items[index] === child) return index;
    }
  }
  return -1;
}

export function mathChildDepth(element: Element, parentDepth: number): number {
  var parent: Node | null = element.parentNode;
  var increment = 0;
  if (isMathmlElement(parent)) {
    var parentTag = String(parent.localName || '').toLowerCase();
    if (parentTag === 'mfrac') {
      increment = mathStyleOf(parent) === 'compact' ? 1 : 0;
    } else if (parentTag === 'mroot') {
      increment = childElementIndex(parent, element) === 1 ? 2 : 0;
    } else if (parentTag === 'msub' || parentTag === 'msup' || parentTag === 'msubsup') {
      increment = childElementIndex(parent, element) > 0 ? 1 : 0;
    } else if (parentTag === 'munder') {
      increment =
        childElementIndex(parent, element) > 0 && !mathAccentAttr(parent, 'accentunder') ? 1 : 0;
    } else if (parentTag === 'mover') {
      increment =
        childElementIndex(parent, element) > 0 && !mathAccentAttr(parent, 'accent') ? 1 : 0;
    } else if (parentTag === 'munderover') {
      var overIndex = childElementIndex(parent, element);
      if (overIndex === 1) {
        increment = mathAccentAttr(parent, 'accentunder') ? 0 : 1;
      } else if (overIndex === 2) {
        increment = mathAccentAttr(parent, 'accent') ? 0 : 1;
      }
    } else if (parentTag === 'mmultiscripts') {
      increment = childElementIndex(parent, element) > 0 ? 1 : 0;
    }
  }
  var depth = parentDepth + increment;
  var cssDepth = elementRaw(element, 'math-depth', false);
  var cssHandled = false;
  if (cssDepth !== null) {
    var rawDepth = String(cssDepth.raw).trim().toLowerCase();
    var addMatch = /^add\((\d+)\)$/.exec(rawDepth);
    if (rawDepth === 'auto-add') {
      cssHandled = true;
    } else if (addMatch !== null) {
      depth = parentDepth + parseInt(addMatch[1]!, 10);
      cssHandled = true;
    } else if (/^\d+$/.test(rawDepth)) {
      depth = parseInt(rawDepth, 10);
      cssHandled = true;
    }
  }
  if (!cssHandled) {
    var scriptlevel = mathmlAttribute(element, 'scriptlevel');
    if (scriptlevel !== null) {
      if (/^\d+$/.test(scriptlevel)) {
        depth = parseInt(scriptlevel, 10);
      } else if (/^[+-]\d+$/.test(scriptlevel)) {
        depth = parentDepth + parseInt(scriptlevel, 10);
      }
    }
  }
  return depth;
}

export function mathDepthFor(element: Element): number {
  if (!isMathmlElement(element)) return 0;
  var chain: Element[] = [];
  var node: Node | null = element;
  var guard = 0;
  while (isMathmlElement(node) && guard < 64) {
    chain.push(node);
    node = node.parentNode;
    guard++;
  }
  var depth = 0;
  for (var index = chain.length - 1; index >= 0; index--) {
    depth = mathChildDepth(chain[index]!, depth);
  }
  return depth;
}

export function normalizeMathSize(raw: string): string {
  if (raw.trim().toLowerCase() === 'normal') return raw.trim();
  var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]+)$/.exec(raw);
  if (match === null) return '';
  return match[1] + match[2]!.toLowerCase();
}

// Reads the family part of a `font` shorthand, such as `italic bold 12px/1.5
// "Ahem"`. The family starts after the size token.
export function fontShorthandFamily(text: string): string {
  var tokens = String(text).trim().split(/\s+/);
  for (var index = 0; index < tokens.length; index++) {
    var head = tokens[index]!.split('/')[0]!;
    var sized = /^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:px|pt|pc|cm|mm|in|em|rem|%)$/i.test(head);
    var keyword = /^(?:xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger)$/i.test(
      head,
    );
    if (sized || keyword)
      return tokens
        .slice(index + 1)
        .join(' ')
        .trim();
  }
  return '';
}

export function inheritedFontFamilyOf(element: Element): string {
  var node: Node | null = element;
  var sawMathml = false;
  var guard = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
    if (isMathmlElement(node)) sawMathml = true;
    var found = elementRaw(node as Element, 'font-family', false);
    if (found !== null) return String(found.raw).trim();
    var shorthand = elementRaw(node as Element, 'font', false);
    if (shorthand !== null) {
      var family = fontShorthandFamily(String(shorthand.raw));
      if (family !== '') return family;
    }
    node = node.parentNode;
    guard++;
  }
  return sawMathml ? 'math' : '';
}

export function inheritedDirectionOf(element: Element): string {
  var node: Node | null = element.parentNode;
  var guard = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
    var dirAttr = mathmlAttribute(node, 'dir');
    if (dirAttr !== null) return dirAttr.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
    var raw = elementRaw(node as Element, 'direction', false);
    if (raw !== null) {
      var value = String(raw.raw).trim().toLowerCase();
      if (value === 'rtl' || value === 'ltr') return value;
    }
    node = node.parentNode;
    guard++;
  }
  return 'ltr';
}

export function mathmlHints(element: Element): [string, unknown][] {
  var hints: [string, unknown][] = [];
  var tag = String(element.localName || '').toLowerCase();
  var dir = mathmlAttribute(element, 'dir');
  if (dir !== null) {
    hints.push(['direction', dir.toLowerCase() === 'rtl' ? 'rtl' : 'ltr']);
  }
  var color = mathmlAttribute(element, 'mathcolor');
  if (color !== null && color !== '') hints.push(['color', color]);
  var background = mathmlAttribute(element, 'mathbackground');
  if (background !== null && background !== '') {
    hints.push(['background-color', background]);
  }
  var size = mathmlAttribute(element, 'mathsize');
  if (size !== null && size !== '') {
    var normalizedSize = normalizeMathSize(size);
    if (normalizedSize !== '') hints.push(['font-size', normalizedSize]);
  }
  var displaystyle = mathmlAttribute(element, 'displaystyle');
  if (displaystyle !== null) {
    var loweredStyle = displaystyle.toLowerCase();
    if (loweredStyle === 'true') hints.push(['math-style', 'normal']);
    else if (loweredStyle === 'false') hints.push(['math-style', 'compact']);
  }
  var scriptlevel = mathmlAttribute(element, 'scriptlevel');
  if (scriptlevel !== null && (/^\d+$/.test(scriptlevel) || /^[+-]\d+$/.test(scriptlevel))) {
    hints.push(['math-depth', String(mathDepthFor(element))]);
  }
  var mathvariant = mathmlAttribute(element, 'mathvariant');
  if (mathvariant !== null && tag === 'mi' && mathvariant.toLowerCase() === 'normal') {
    hints.push(['text-transform', 'none']);
  }
  return hints;
}

// Maps the presentational HTML attributes of one element to declarations.
// They come from the rendering section of the HTML standard: dimension
// attributes, pixel lengths and the spacing attributes.

export function presentationalHints(element: Element): [string, unknown][] {
  var tag = String(element.localName || '');
  var hints: [string, unknown][] = [];
  function add(name: string, value: unknown): void {
    if (value !== null && value !== undefined)
      hints.push([name, value] as unknown as [string, unknown]);
  }
  if (element.namespaceURI === MATHML_NS) return mathmlHints(element) as [string, unknown][];
  if (
    (tag === 'a' || tag === 'area') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('href')
  ) {
    add('cursor', 'pointer');
  }
  if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return hints;
  if (
    (tag === 'bdi' || htmlAttribute(element, 'dir') !== null) &&
    typeof zipHost.__zipDirectionality === 'function'
  ) {
    add('direction', zipHost.__zipDirectionality(element));
  }
  if (tag === 'font' && htmlAttribute(element, 'size') !== null) {
    var fontAttrSize = String(htmlAttribute(element, 'size') || '').trim();
    var fontSizeMap: Record<string, string> = {
      '1': 'x-small',
      '2': 'small',
      '3': 'medium',
      '4': 'large',
      '5': 'x-large',
      '6': 'xx-large',
      '7': 'xxx-large',
    };
    if (fontSizeMap[fontAttrSize] !== undefined) add('font-size', fontSizeMap[fontAttrSize]);
  }
  if (tag === 'del') add('text-decoration-line', 'line-through');
  if (tag === 'ins') add('text-decoration-line', 'underline');
  var DIMENSIONS: Record<string, Record<string, boolean>> = {
    hr: { width: true },
    iframe: { width: true, height: true },
    marquee: { width: true, height: true },
    video: { width: true, height: true },
    object: { width: true, height: true },
    embed: { width: true, height: true },
    img: { width: true, height: true },
    td: { width: false, height: false },
    table: { width: false, height: true },
    tr: { height: true },
    col: { width: true },
  };
  var dimensions = DIMENSIONS[tag];
  if (dimensions !== undefined) {
    for (var property in dimensions) {
      var raw = htmlAttribute(element, property);
      if (raw !== null) add(property, dimensionValue(raw, dimensions[property]!));
    }
  }
  var inputImage = tag === 'input' && asciiLower(htmlAttribute(element, 'type') || '') === 'image';
  if (inputImage) {
    var inputWidth = htmlAttribute(element, 'width');
    if (inputWidth !== null) add('width', dimensionValue(inputWidth, true));
    var inputHeight = htmlAttribute(element, 'height');
    if (inputHeight !== null) add('height', dimensionValue(inputHeight, true));
  }
  // A `<source width|height>` inside `<picture>` maps to the image beside
  // it when the image has no own value for the property.
  if (
    tag === 'img' &&
    element.parentNode !== null &&
    element.parentNode !== undefined &&
    (element.parentNode as Element).localName === 'picture'
  ) {
    var sibling = element.previousElementSibling;
    while (sibling !== null && sibling !== undefined && sibling.localName === 'source') {
      if (htmlAttribute(element, 'width') === null) {
        var sourceWidth = htmlAttribute(sibling, 'width');
        if (sourceWidth !== null) add('width', dimensionValue(sourceWidth, true));
      }
      if (htmlAttribute(element, 'height') === null) {
        var sourceHeight = htmlAttribute(sibling, 'height');
        if (sourceHeight !== null) add('height', dimensionValue(sourceHeight, true));
      }
      break;
    }
  }
  // `hspace` and `vspace` map to margins on embedded content and marquees.
  if (
    tag === 'embed' ||
    tag === 'img' ||
    tag === 'object' ||
    tag === 'marquee' ||
    (tag === 'input' && asciiLower(htmlAttribute(element, 'type') || '') === 'image')
  ) {
    var hspace = htmlAttribute(element, 'hspace');
    if (hspace !== null) {
      var horizontal = dimensionValue(hspace, true);
      add('margin-left', horizontal);
      add('margin-right', horizontal);
    }
    var vspace = htmlAttribute(element, 'vspace');
    if (vspace !== null) {
      var vertical = dimensionValue(vspace, true);
      add('margin-top', vertical);
      add('margin-bottom', vertical);
    }
  }
  // The spacing and border attributes that map to pixel lengths.
  if (
    tag === 'img' ||
    tag === 'object' ||
    (tag === 'input' && asciiLower(htmlAttribute(element, 'type') || '') === 'image')
  ) {
    var border = htmlAttribute(element, 'border');
    if (border !== null) {
      var width = pixelLengthValue(border);
      if (width !== null) {
        add('border-top-width', width);
        add('border-right-width', width);
        add('border-bottom-width', width);
        add('border-left-width', width);
      }
    }
  }
  if (tag === 'body') {
    var marginWidth = htmlAttribute(element, 'marginwidth');
    if (marginWidth !== null) {
      var mw = pixelLengthValue(marginWidth);
      add('margin-left', mw);
      add('margin-right', mw);
    }
    var leftMargin = htmlAttribute(element, 'leftmargin');
    if (leftMargin !== null) add('margin-left', pixelLengthValue(leftMargin));
    var marginHeight = htmlAttribute(element, 'marginheight');
    if (marginHeight !== null) {
      var mh = pixelLengthValue(marginHeight);
      add('margin-top', mh);
      add('margin-bottom', mh);
    }
    var topMargin = htmlAttribute(element, 'topmargin');
    if (topMargin !== null) add('margin-top', pixelLengthValue(topMargin));
    // The margin attributes of a frame or an iframe map to its document body.
    var ownerDocument = element.ownerDocument;
    var view =
      ownerDocument === null || ownerDocument === undefined ? null : ownerDocument.defaultView;
    var frame = view === null || view === undefined ? null : view.frameElement;
    if (
      frame !== null &&
      frame !== undefined &&
      (frame.localName === 'iframe' || frame.localName === 'frame')
    ) {
      var frameWidth = htmlAttribute(frame, 'marginwidth');
      if (frameWidth !== null) {
        var fw = pixelLengthValue(frameWidth);
        add('margin-left', fw);
        add('margin-right', fw);
      }
      var frameHeight = htmlAttribute(frame, 'marginheight');
      if (frameHeight !== null) {
        var fh = pixelLengthValue(frameHeight);
        add('margin-top', fh);
        add('margin-bottom', fh);
      }
    }
  }
  return hints;
}

export function parentElementOf(element: Element | null | undefined): Element | null {
  var parent = element ? element.parentNode : null;
  return parent !== null && parent !== undefined && parent.nodeType === 1
    ? (parent as Element)
    : null;
}

export function resolveAttrFunction(element: Element, raw: string): string | null {
  var match = /^attr\(\s*([^,\s)]+)(?:\s+([^,)]+))?(?:\s*,\s*([^)]+))?\s*\)$/i.exec(
    String(raw).trim(),
  );
  if (match === null) return raw;
  var attrName = match[1];
  var unit = match[2] === undefined ? '' : String(match[2]).trim();
  var fallback = match[3] === undefined ? null : String(match[3]).trim();
  var value = typeof element.getAttribute === 'function' ? element.getAttribute(attrName!) : null;
  if (value === null || value === undefined || String(value).trim() === '') {
    return fallback;
  }
  value = String(value).trim();
  if (unit !== '' && !/[a-z%]$/i.test(value)) return value + unit;
  return value;
}
