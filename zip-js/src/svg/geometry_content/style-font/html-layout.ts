import type { HtmlLayoutCache, TextLayoutCache } from './types';
import { API, XLINK_NS } from './api';
import { inheritedFont } from './style';
import { resolveElementById } from './attributes';
import { bidiVisualOrder, htmlDirection, textClusters } from './shaping';

export var HTML_LAYOUT_CACHE: WeakMap<Element, HtmlLayoutCache> = new WeakMap();
export var TEXT_LAYOUT_CACHE: WeakMap<Element, TextLayoutCache> = new WeakMap();
export var LAYOUT_ATTRIBUTES = [
  'class',
  'style',
  'dir',
  'direction',
  'x',
  'y',
  'dx',
  'dy',
  'rotate',
  'text-anchor',
  'textLength',
  'lengthAdjust',
  'writing-mode',
  'dominant-baseline',
  'text-orientation',
  'startOffset',
  'href',
  'path',
  'letter-spacing',
  'display',
];
export function elementSignaturePart(element: Element): string {
  var out = '<' + (element.localName || '');
  if (typeof element.getAttribute === 'function') {
    for (var a = 0; a < LAYOUT_ATTRIBUTES.length; a++) {
      var name = LAYOUT_ATTRIBUTES[a]!;
      var value =
        typeof API.attributeText === 'function'
          ? API.attributeText(element, name)
          : element.getAttribute(name);
      if (value !== null && value !== undefined) out += ' ' + name + '=' + value;
    }
  }
  return out;
}
export function htmlLayoutSignatureOf(element: Element): string {
  var out = '';
  var ancestor: Element | null | undefined = element.parentNode as Element | null | undefined;
  var depth = 0;
  while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1 && depth < 2) {
    if (typeof ancestor.getAttribute === 'function') {
      out +=
        (ancestor.getAttribute('class') || '') +
        '\u0001' +
        (ancestor.getAttribute('style') || '') +
        '\u0001' +
        (ancestor.getAttribute('dir') || '') +
        '\u0001' +
        (ancestor.getAttribute('direction') || '') +
        '\u0002';
    }
    ancestor = ancestor.parentNode as Element | null | undefined;
    depth++;
  }
  function walk(node: Node) {
    if (node.nodeType === 3) {
      out +=
        '|' +
        String(
          (node as CharacterData).data === undefined
            ? node.textContent
            : (node as CharacterData).data,
        );
      return;
    }
    if (node.nodeType !== 1) return;
    if (typeof (node as Element).getAttribute === 'function') {
      out +=
        '<' +
        ((node as Element).localName || '') +
        '\u0001' +
        ((node as Element).getAttribute('class') || '') +
        '\u0001' +
        ((node as Element).getAttribute('style') || '') +
        '\u0001' +
        ((node as Element).getAttribute('dir') || '') +
        '\u0001' +
        ((node as Element).getAttribute('direction') || '');
    }
    var children = node.childNodes;
    if (children !== null && children !== undefined) {
      for (var c = 0; c < children.length; c++) walk(children[c]!);
    }
    out += '>';
  }
  walk(element);
  return out;
}
export function textLayoutSignatureOf(element: Element): string {
  var out = '';
  var ancestor: Element | null | undefined = element.parentNode as Element | null | undefined;
  var depth = 0;
  while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1 && depth < 8) {
    if (typeof ancestor.getAttribute === 'function') {
      out +=
        (ancestor.getAttribute('class') || '') +
        '\u0001' +
        (ancestor.getAttribute('style') || '') +
        '\u0001' +
        (ancestor.getAttribute('direction') || '') +
        '\u0001' +
        (ancestor.getAttribute('writing-mode') || '') +
        '\u0002';
    }
    ancestor = ancestor.parentNode as Element | null | undefined;
    depth++;
  }
  function walk(node: Node) {
    if (node.nodeType === 3) {
      out +=
        '|' +
        String(
          (node as CharacterData).data === undefined
            ? node.textContent
            : (node as CharacterData).data,
        );
      return;
    }
    if (node.nodeType !== 1) return;
    out += elementSignaturePart(node as Element);
    if ((node as Element).localName === 'textPath') {
      var href =
        typeof API.attributeText === 'function'
          ? API.attributeText(node, 'href')
          : (node as Element).getAttribute('href');
      if (href === null || href === undefined) {
        try {
          href = (node as Element).getAttributeNS(XLINK_NS, 'href');
        } catch (error) {
          href = null;
        }
        if (href === null || href === undefined)
          href = (node as Element).getAttribute('xlink:href');
      }
      if (href !== null && href !== undefined) {
        var link = String(href).trim();
        if (link.charAt(0) === '#') {
          var target = resolveElementById(node as Element, link.slice(1));
          if (target !== null && typeof target.getAttribute === 'function') {
            var targetAttrs = ['d', 'transform'];
            for (var ta = 0; ta < targetAttrs.length; ta++) {
              var targetValue =
                typeof API.attributeText === 'function'
                  ? API.attributeText(target, targetAttrs[ta]!)
                  : target.getAttribute(targetAttrs[ta]!);
              if (targetValue !== null && targetValue !== undefined) {
                out += ' ' + targetAttrs[ta] + '=' + targetValue;
              }
            }
          }
        }
      }
    }
    var children = node.childNodes;
    if (children !== null && children !== undefined) {
      for (var c = 0; c < children.length; c++) walk(children[c]!);
    }
    out += '>';
  }
  walk(element);
  return out;
}
export function htmlTextLayout(element: Element) {
  var signature = htmlLayoutSignatureOf(element);
  var cached = HTML_LAYOUT_CACHE.get(element) as HtmlLayoutCache | undefined;
  if (cached !== undefined && cached.signature === signature) return cached.layout;
  var font = inheritedFont(element);
  var text = String(
    element.textContent === null || element.textContent === undefined ? '' : element.textContent,
  );
  var clusters = textClusters(text, font);
  for (var i = 0; i < clusters.length; i++) {
    var cluster = clusters[i]!;
    cluster.character = text.charAt(cluster.start);
    cluster.spacing = font.letterSpacing! + (cluster.character === ' ' ? font.wordSpacing! : 0);
  }
  var total = 0;
  for (var t = 0; t < clusters.length; t++) total += clusters[t]!.advance + clusters[t]!.spacing!;
  var baseRtl = htmlDirection(element) === 'rtl';
  var order = bidiVisualOrder(clusters, text, baseRtl);
  var cursor = 0;
  var cells: Array<{ left: number; width: number } | undefined> = new Array(text.length);
  for (var o = 0; o < order.length; o++) {
    var current = clusters[order[o]!]!;
    var left = cursor;
    for (var ci = current.start; ci < current.end; ci++) {
      cells[ci] = { left: left, width: ci === current.start ? current.advance : 0 };
    }
    cursor += current.advance + current.spacing!;
  }
  var layout = { width: total, height: font.size, font: font, cells: cells };
  HTML_LAYOUT_CACHE.set(element, { signature: signature, layout: layout } as HtmlLayoutCache);
  return layout;
}
