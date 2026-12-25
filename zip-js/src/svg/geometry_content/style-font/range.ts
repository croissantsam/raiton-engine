import type { BoxRect, TextLayout } from './types';
import { unionBox } from './api';
import { inheritedFont } from './style';
import { textClusters } from './shaping';
import { htmlTextLayout } from './html-layout';
import { buildTextLayout } from './text-layout';

export function htmlTextRangeRect(
  startNode: Node,
  startOffset: number,
  endNode: Node,
  endOffset: number,
): { x: number; y: number; width: number; height: number } | null {
  var parent = startNode.parentElement || startNode.parentNode;
  if (
    !parent ||
    parent.nodeType !== 1 ||
    (parent as Element).namespaceURI !== 'http://www.w3.org/1999/xhtml'
  ) {
    return null;
  }
  if (startNode === endNode) {
    var layout = htmlTextLayout(parent as Element);
    var text = String(
      (startNode as CharacterData).data === undefined
        ? startNode.textContent
        : (startNode as CharacterData).data,
    );
    var baseOffset = 0;
    if (String(parent.textContent || '') !== text) {
      var siblings = parent.childNodes;
      var offset = 0;
      for (var s = 0; s < siblings.length; s++) {
        if (siblings[s] === startNode) break;
        if (siblings[s]!.nodeType === 3) {
          offset += String(
            (siblings[s] as CharacterData).data || siblings[s]!.textContent || '',
          ).length;
        }
      }
      baseOffset = offset;
    }
    var start = Number(startOffset) || 0;
    var end = Number(endOffset) || 0;
    if (start > end) {
      var swap = start;
      start = end;
      end = swap;
    }
    var minLeft = Infinity,
      maxRight = -Infinity;
    for (var index = start; index < end; index++) {
      var cell = layout.cells[baseOffset + index];
      if (cell === undefined) continue;
      if (cell.left < minLeft) minLeft = cell.left;
      if (cell.left + cell.width > maxRight) maxRight = cell.left + cell.width;
    }
    if (minLeft === Infinity) {
      minLeft = 0;
      maxRight = 0;
    }
    var rect =
      typeof (parent as Element).getBoundingClientRect === 'function'
        ? (parent as Element).getBoundingClientRect()
        : null;
    return {
      x: (rect ? rect.x : 0) + minLeft,
      y: rect ? rect.y : 0,
      width: maxRight - minLeft,
      height: rect && rect.height > 0 ? rect.height : layout.height,
    };
  }
  var font = inheritedFont(parent as Element);
  function measure(node: Node, from: number, to: number): number {
    var text = String(
      (node as CharacterData).data === undefined ? node.textContent : (node as CharacterData).data,
    );
    var width = 0;
    var clusters = textClusters(text, font);
    for (var index = 0; index < clusters.length; index++) {
      var cluster = clusters[index]!;
      if (cluster.end <= from || cluster.start >= to) continue;
      var ratio = 1;
      if (cluster.start < from || cluster.end > to) {
        ratio =
          Math.max(0, Math.min(cluster.end, to) - Math.max(cluster.start, from)) /
          (cluster.end - cluster.start);
      }
      width += cluster.advance * ratio;
    }
    return width;
  }
  var startOffsetNumber = Number(startOffset) || 0;
  var endOffsetNumber = Number(endOffset) || 0;
  var width = 0;
  width += measure(
    startNode,
    startOffsetNumber,
    String((startNode as CharacterData).data || '').length,
  );
  width += measure(endNode, 0, endOffsetNumber);
  var parentRect =
    typeof (parent as Element).getBoundingClientRect === 'function'
      ? (parent as Element).getBoundingClientRect()
      : null;
  return {
    x: parentRect ? parentRect.x : 0,
    y: parentRect ? parentRect.y : 0,
    width: width,
    height: parentRect && parentRect.height > 0 ? parentRect.height : font.size,
  };
}

export function rangeClientRect(
  startNode: Node | null | undefined,
  startOffset: number,
  endNode: Node | null | undefined,
  endOffset: number,
): BoxRect | null {
  if (!startNode || !endNode || startNode.nodeType !== 3 || endNode.nodeType !== 3) return null;
  var textElement: Node | null | undefined = startNode.parentNode;
  while (
    textElement &&
    textElement.nodeType === 1 &&
    (textElement as Element).localName !== 'text'
  ) {
    textElement = textElement.parentNode;
  }
  if (!textElement || textElement.nodeType !== 1) {
    return htmlTextRangeRect(startNode, startOffset, endNode as Node, endOffset);
  }
  var layout = buildTextLayout(textElement as Element);
  var startIndex = -1,
    endIndex = -1;
  for (var index = 0; index < layout.runs.length; index++) {
    if (layout.runs[index]!.node === startNode) startIndex = index;
    if (layout.runs[index]!.node === endNode) endIndex = index;
  }
  if (startIndex < 0 || endIndex < 0 || endIndex < startIndex) return null;
  var result: BoxRect | null = null;
  for (var r = startIndex; r <= endIndex; r++) {
    var run = layout.runs[r]!;
    var from = r === startIndex ? Number(startOffset) || 0 : 0;
    var to = r === endIndex ? Number(endOffset) || 0 : run.text.length;
    if (from < 0) from = 0;
    if (to > run.text.length) to = run.text.length;
    for (var c = from; c < to; c++) {
      result = unionBox(result, run.chars[c]!.box) as BoxRect | null;
    }
  }
  if (result === null) return null;
  if (
    typeof (textElement as Element & { getScreenCTM(): DOMMatrix | null }).getScreenCTM ===
    'function'
  ) {
    var matrix = (textElement as Element & { getScreenCTM(): DOMMatrix | null }).getScreenCTM();
    if (matrix !== null && matrix !== undefined) {
      var points = [
        [result.x, result.y],
        [result.x + result.width, result.y],
        [result.x, result.y + result.height],
        [result.x + result.width, result.y + result.height],
      ];
      var minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (var p = 0; p < points.length; p++) {
        var x = matrix.a * points[p]![0]! + matrix.c * points[p]![1]! + matrix.e;
        var y = matrix.b * points[p]![0]! + matrix.d * points[p]![1]! + matrix.f;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
  }
  return { x: result.x, y: result.y, width: result.width, height: result.height };
}
