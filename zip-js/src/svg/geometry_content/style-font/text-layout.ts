import type {
  BoxRect,
  FontContext,
  LayoutCounter,
  PathContext,
  PositionState,
  SvgFont,
  SvgGeometry,
  TextChar,
  TextCluster,
  TextContext,
  TextLayout,
  TextRun,
} from './types';
import { API, SVG_NS, parseNumberText, styleValue, unionBox } from './api';
import { computedStyleValue, fontOf, inheritedFont } from './style';
import {
  attributeValue,
  baselineOffset,
  computedOrPresentation,
  countCharsUnder,
  geometryPointAt,
  geometryRotationAt,
  geometryStartPoint,
  glyphBox,
  inheritedAttribute,
  isInside,
  notRendered,
  numberList,
  resolveTextPathGeometry,
  spacingAfter,
} from './attributes';
import {
  assignVisualPositions,
  baseDirection,
  directionOf,
  htmlDirection,
  isRtlCharacter,
  orientationOf,
  orientationRotationFor,
  pathRotationDelta,
  textClusters,
  writingModeOf,
} from './shaping';
import { TEXT_LAYOUT_CACHE, textLayoutSignatureOf } from './html-layout';

export function collectTextContent(element: Element): string {
  var out = '';
  function walk(node: Node | null | undefined) {
    if (node === null || node === undefined) return;
    if (node.nodeType === 3) {
      out += normalizeTextNode(node.parentNode as Element, node);
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (
      node.nodeType === 1 &&
      (SKIP_CHARS as Record<string, boolean>)[String((node as Element).localName)] === true
    )
      return;
    var children = node.childNodes;
    if (children !== null && children !== undefined) {
      for (var index = 0; index < children.length; index++) walk(children[index]!);
    }
  }
  walk(element);
  return out;
}
export var SKIP_CHARS = { desc: true, title: true, metadata: true };
export function normalizeTextNode(element: Element, node: Node): string {
  var content = node.textContent;
  if (content === null || content === undefined) return '';
  var text = String(content).replace(/[\t\n\r ]+/g, ' ');
  var parent = node.parentNode;
  if (parent !== null && parent !== undefined) {
    var siblings = parent.childNodes;
    var hasBefore = false,
      hasAfter = false;
    for (var i = 0; i < siblings.length; i++) {
      var sibling = siblings[i]!;
      if (sibling === node) continue;
      if (sibling.nodeType === 3) {
        if (
          String(
            (sibling as CharacterData).data === undefined
              ? sibling.textContent
              : (sibling as CharacterData).data,
          ) !== ''
        ) {
          if (i < indexOfNode(siblings, node)) hasBefore = true;
          else hasAfter = true;
        }
      } else if (
        sibling.nodeType === 1 &&
        (SKIP_CHARS as Record<string, boolean>)[String((sibling as Element).localName)] !== true
      ) {
        if (i < indexOfNode(siblings, node)) hasBefore = true;
        else hasAfter = true;
      }
    }
    if (!hasBefore) text = text.replace(/^ +/, '');
    if (!hasAfter) text = text.replace(/ +$/, '');
  }
  return text;
}
export function indexOfNode(list: ArrayLike<Node>, node: Node): number {
  for (var i = 0; i < list.length; i++) if (list[i] === node) return i;
  return -1;
}
export function layoutPathChildren(
  parent: Element,
  fontContext: FontContext,
  pathContext: PathContext,
  runs: TextRun[],
  ctx: TextContext,
  rotateList: number[] | null,
  counter: LayoutCounter,
): void {
  var font = fontOf(parent, fontContext.font);
  var children = parent.childNodes;
  if (children === null || children === undefined) return;
  for (var index = 0; index < children.length; index++) {
    var node = children[index]!;
    if (node.nodeType === 3) {
      var text = normalizeTextNode(parent, node);
      if (text === '') continue;
      var ascent = font.size * 0.8;
      var descent = font.size * 0.2;
      var chars: TextChar[] = [];
      var run: TextRun = {
        node: node,
        text: text,
        element: parent,
        chars: chars,
        font: font,
        onPath: true,
      };
      for (var c = 0; c < text.length; c++) {
        var distance = pathContext.distance;
        var glyphAdvance =
          pathContext.advances !== undefined && counter.index < pathContext.advances.length
            ? pathContext.advances[counter.index]!
            : pathContext.glyphAdvance !== undefined
              ? pathContext.glyphAdvance
              : pathContext.advance;
        var start = geometryPointAt(pathContext.geometry!, distance);
        var end = geometryPointAt(pathContext.geometry!, distance + glyphAdvance);
        if (start === null) start = { x: 0, y: 0 };
        if (end === null) end = start;
        if (pathContext.total <= 0) end = start;
        var pathAngle =
          pathContext.total > 0 ? geometryRotationAt(pathContext.geometry!, distance) : 0;
        var rotateValue =
          rotateList !== null && counter.index < rotateList.length ? rotateList[counter.index]! : 0;
        var rotation = pathAngle + rotateValue + pathRotationDelta(text.charAt(c), ctx);
        counter.index++;
        var box = glyphBox(start, end, rotation, ascent, descent);
        var pathSpacing = spacingAfter(parent, text.charAt(c), font);
        var step = glyphAdvance + pathSpacing + (pathContext.gap || 0);
        chars.push({
          char: text.charAt(c),
          x: start.x,
          y: start.y,
          endX: end.x,
          endY: end.y,
          rotation: rotation,
          advance: glyphAdvance,
          length: step,
          box: box,
          run: run,
        });
        pathContext.distance += step;
      }
      runs.push(run);
    } else if (node.nodeType === 1 && (node as Element).namespaceURI === SVG_NS) {
      layoutPathChildren(
        node as Element,
        { font: font },
        pathContext,
        runs,
        ctx,
        rotateList,
        counter,
      );
    }
  }
}
export function applyTextLength(
  clusters: TextCluster[],
  ctx: TextContext,
  state: PositionState,
  rawLength: string | null | undefined,
  rawAdjust: string | null | undefined,
): void {
  if (clusters.length === 0) return;
  var natural = 0;
  for (var index = 0; index < clusters.length; index++) natural += clusters[index]!.advance;
  if (!(natural > 0)) return;
  var target = parseNumberText(String(rawLength).trim(), natural);
  if (target === null || !(target >= 0)) return;
  var glyphs = String(rawAdjust || '').trim() === 'spacingAndGlyphs';
  var directionVector = baseDirection(ctx.writingMode, ctx.direction);
  if (glyphs) {
    var scale = target / natural;
    var offset = 0;
    for (var g = 0; g < clusters.length; g++) {
      var cluster = clusters[g]!;
      var shift = offset * (scale - 1);
      cluster.x = cluster.x! + directionVector.x * shift;
      cluster.y = cluster.y! + directionVector.y * shift;
      offset += cluster.advance;
      cluster.advance *= scale;
    }
  } else if (clusters.length > 1) {
    var gap = (target - natural) / (clusters.length - 1);
    var moved = 0;
    for (var s = 0; s < clusters.length; s++) {
      if (s > 0) moved += gap;
      clusters[s]!.x = clusters[s]!.x! + directionVector.x * moved;
      clusters[s]!.y = clusters[s]!.y! + directionVector.y * moved;
    }
  }
  var delta = target - natural;
  state.x += directionVector.x * delta;
  state.y += directionVector.y * delta;
}

export function layoutChildren(
  element: Element,
  parentCtx: TextContext | null,
  state: PositionState,
  runs: TextRun[],
): TextCluster[] {
  var font = fontOf(element, parentCtx ? parentCtx.font : null);
  var ctx = {
    font: font,
    writingMode: writingModeOf(element, parentCtx),
    direction: directionOf(element, parentCtx),
    orientation: orientationOf(element, parentCtx),
  };
  var fontSize = font.size;
  var lists = {
    x: numberList(element, 'x', fontSize),
    y: numberList(element, 'y', fontSize),
    dx: numberList(element, 'dx', fontSize),
    dy: numberList(element, 'dy', fontSize),
    rotate: numberList(element, 'rotate', fontSize),
  };
  if (lists.x !== null) state.x = lists.x[0]!;
  if (lists.y !== null) state.y = lists.y[0]!;
  var localChars = 0;
  var clusters: TextCluster[] = [];
  var children = element.childNodes;
  if (children !== null && children !== undefined) {
    for (var index = 0; index < children.length; index++) {
      var node = children[index]!;
      if (node.nodeType === 3) {
        var text = normalizeTextNode(element, node);
        if (text === '') continue;
        var groups = textClusters(text, font);
        var run: TextRun = {
          node: node,
          text: text,
          element: element,
          font: font,
          chars: [],
          onPath: false,
        };
        for (var g = 0; g < groups.length; g++) {
          var cluster = groups[g]!;
          var ci = localChars + cluster.start;
          if (lists.x !== null && ci < lists.x.length) state.x = lists.x[ci]!;
          if (lists.y !== null && ci < lists.y.length) state.y = lists.y[ci]!;
          if (lists.dx !== null && ci < lists.dx.length) state.x += lists.dx[ci]!;
          if (lists.dy !== null && ci < lists.dy.length) state.y += lists.dy[ci]!;
          var rotation = lists.rotate !== null && ci < lists.rotate.length ? lists.rotate[ci]! : 0;
          cluster.x = state.x;
          cluster.y = state.y;
          cluster.character = text.charAt(cluster.start);
          cluster.rotation = rotation;
          cluster.orientationRotation = orientationRotationFor(text.charAt(cluster.start), ctx);
          cluster.spacing = spacingAfter(element, text.charAt(cluster.start), font);
          cluster.element = element;
          cluster.font = font;
          cluster.writingMode = ctx.writingMode;
          cluster.direction = ctx.direction;
          cluster.orientation = ctx.orientation;
          cluster.run = run;
          var directionVector = baseDirection(ctx.writingMode, ctx.direction);
          var step = cluster.advance + cluster.spacing!;
          state.x += directionVector.x * step;
          state.y += directionVector.y * step;
          for (var inside = cluster.start + 1; inside < cluster.end; inside++) {
            var innerIndex = localChars + inside;
            if (lists.dx !== null && innerIndex < lists.dx.length) state.x += lists.dx[innerIndex]!;
            if (lists.dy !== null && innerIndex < lists.dy.length) state.y += lists.dy[innerIndex]!;
          }
          clusters.push(cluster);
          run.chars.push(cluster as unknown as TextChar);
        }
        localChars += text.length;
        runs.push(run);
      } else if (node.nodeType === 1 && (node as Element).namespaceURI === SVG_NS) {
        if ((node as Element).localName === 'textPath') {
          var geometry = resolveTextPathGeometry(node as Element);
          var total = geometry === null || !API.geometryTotal ? 0 : API.geometryTotal(geometry);
          var startRaw = attributeValue(node as Element, 'startOffset');
          var startOffset = 0;
          if (startRaw !== null && startRaw !== undefined && String(startRaw).trim() !== '') {
            var offsetText = String(startRaw).trim();
            var parsedOffset = parseNumberText(offsetText, total);
            if (parsedOffset !== null) {
              if (offsetText.charAt(offsetText.length - 1) !== '%') {
                var declaredLength =
                  geometry !== null && geometry !== undefined
                    ? (geometry as { declaredPathLength?: number }).declaredPathLength
                    : undefined;
                if (declaredLength! > 0) {
                  parsedOffset = (parsedOffset * total) / declaredLength!;
                } else if (declaredLength! === 0 && parsedOffset !== 0) {
                  parsedOffset = total;
                }
              }
              startOffset = parsedOffset;
            }
          }
          var pathFont = fontOf(node as Element, font);
          var pathText = collectTextContent(node as Element);
          var charCount = pathText.length;
          var naturalAdvance = pathFont.advance;
          var shaped = textClusters(pathText, pathFont);
          var advances: number[] = [];
          for (var pc = 0; pc < charCount; pc++) advances.push(0);
          for (var sc = 0; sc < shaped.length; sc++) {
            advances[shaped[sc]!.start]! += shaped[sc]!.advance;
          }
          var naturalWidth = 0;
          for (var pw = 0; pw < advances.length; pw++) naturalWidth += advances[pw]!;
          var textLengthRaw = attributeValue(node as Element, 'textLength');
          var textLength =
            textLengthRaw === null || textLengthRaw === undefined
              ? null
              : parseNumberText(String(textLengthRaw).trim(), naturalWidth);
          var hasTextLength = textLength !== null && textLength >= 0;
          var adjust = String(attributeValue(node as Element, 'lengthAdjust') || 'spacing').trim();
          var gap = 0;
          var renderedWidth = naturalWidth;
          if (hasTextLength) {
            if (adjust === 'spacingAndGlyphs') {
              var scale = naturalWidth > 0 ? textLength! / naturalWidth : 1;
              for (var ps = 0; ps < advances.length; ps++) advances[ps]! *= scale;
              renderedWidth = textLength!;
            } else if (charCount > 1) {
              gap = (textLength! - naturalWidth) / (charCount - 1);
              renderedWidth = textLength!;
            }
          }
          var anchor = inheritedAttribute(node as Element, 'text-anchor', 'start');
          var rtl = ctx.direction === 'rtl';
          if (anchor === 'middle') startOffset -= renderedWidth / 2;
          else if (anchor === 'start') {
            if (rtl) startOffset -= renderedWidth;
          } else if (anchor === 'end') {
            if (!rtl) startOffset -= renderedWidth;
          }
          var pathContext: PathContext = {
            geometry: geometry,
            total: total,
            distance: startOffset,
            advance: naturalAdvance!,
            advances: advances,
            gap: gap,
          };
          layoutPathChildren(
            node as Element,
            { font: pathFont },
            pathContext,
            runs,
            ctx,
            lists.rotate,
            { index: localChars },
          );
          localChars += charCount;
        } else {
          var childClusters = layoutChildren(node as Element, ctx, state, runs);
          clusters = clusters.concat(childClusters);
          for (var cc = 0; cc < childClusters.length; cc++) {
            localChars += childClusters[cc]!.end - childClusters[cc]!.start;
          }
        }
      }
    }
  }
  if (element.localName !== 'textPath') {
    var lengthRaw = attributeValue(element, 'textLength');
    if (lengthRaw !== null && lengthRaw !== undefined && String(lengthRaw).trim() !== '') {
      applyTextLength(clusters, ctx, state, lengthRaw, attributeValue(element, 'lengthAdjust'));
    }
  }
  return clusters;
}
export function finalizeCluster(cluster: TextCluster): void {
  var font = cluster.font!;
  if (
    cluster.writingMode === 'horizontal-tb' &&
    cluster.visualStart !== undefined &&
    !cluster.rotation
  ) {
    cluster.x = cluster.visualStart;
    cluster.endX = cluster.visualEnd;
    cluster.endY = cluster.y;
    var bidiShift = baselineOffset(cluster.element!, font);
    cluster.box = {
      x: Math.min(cluster.x!, cluster.endX!),
      y: cluster.y! + bidiShift - font.size * 0.8,
      width: cluster.advance,
      height: font.size,
    };
    return;
  }
  var base = baseDirection(cluster.writingMode!, cluster.direction!);
  var radians = ((cluster.rotation || 0) * Math.PI) / 180;
  var cos = Math.cos(radians),
    sin = Math.sin(radians);
  var dirX = base.x * cos - base.y * sin;
  var dirY = base.x * sin + base.y * cos;
  cluster.endX = cluster.x! + dirX * cluster.advance;
  cluster.endY = cluster.y! + dirY * cluster.advance;
  var ascent = font.size * 0.8;
  var descent = font.size * 0.2;
  if (cluster.rotation) {
    var angle = (Math.atan2(dirY, dirX) * 180) / Math.PI;
    cluster.box = glyphBox(
      { x: cluster.x!, y: cluster.y! },
      { x: cluster.endX, y: cluster.endY! },
      angle,
      ascent,
      descent,
    );
    return;
  }
  var shift = baselineOffset(cluster.element!, font);
  if (cluster.writingMode === 'horizontal-tb') {
    cluster.box = {
      x: Math.min(cluster.x!, cluster.endX!),
      y: cluster.y! + shift - ascent,
      width: cluster.advance,
      height: ascent + descent,
    };
  } else {
    cluster.box = {
      x: cluster.x!,
      y: Math.min(cluster.y!, cluster.endY!),
      width: font.size,
      height: cluster.advance,
    };
  }
}
export function finalizeRuns(runs: TextRun[]): void {
  for (var r = 0; r < runs.length; r++) {
    var run = runs[r]!;
    if (run.onPath) continue;
    var chars: TextChar[] = [];
    var text = run.text;
    for (var g = 0; g < run.chars.length; g++) {
      var cluster = run.chars[g]! as unknown as TextCluster;
      finalizeCluster(cluster);
      for (var ci = cluster.start; ci < cluster.end; ci++) {
        chars.push({
          char: text.charAt(ci),
          x: cluster.x!,
          y: cluster.y!,
          endX: cluster.endX!,
          endY: cluster.endY!,
          rotation: (cluster.orientationRotation || 0) + (cluster.rotation || 0),
          advance: cluster.advance,
          length: ci === cluster.start ? cluster.advance! + (cluster.spacing || 0) : 0,
          box: cluster.box!,
          run: run,
        });
      }
    }
    run.chars = chars;
  }
}
export function textAnchorOf(element: Element): string {
  var value =
    computedStyleValue(element, 'text-anchor') ||
    styleValue(element, 'text-anchor') ||
    inheritedAttribute(element, 'text-anchor', 'start');
  return String(value || 'start')
    .trim()
    .toLowerCase();
}
export function finishTextLayout(root: Element, clusters: TextCluster[]): void {
  if (clusters.length === 0) return;
  var total = 0;
  var anyRtl = false;
  var horizontal = true;
  for (var i = 0; i < clusters.length; i++) {
    total += clusters[i]!.advance + (clusters[i]!.spacing || 0);
    var character = clusters[i]!.character !== undefined ? clusters[i]!.character! : '';
    if (isRtlCharacter(character)) anyRtl = true;
    if (clusters[i]!.writingMode !== 'horizontal-tb') horizontal = false;
  }
  if (!horizontal) return;
  var baseRtl = directionOf(root, null) === 'rtl';
  var anchor = textAnchorOf(root);
  var shift = 0;
  if (anchor === 'middle') shift = baseRtl ? total / 2 : -total / 2;
  else if (anchor === 'end') shift = baseRtl ? total : -total;
  if (baseRtl || anyRtl) {
    var firstX = clusters[0]!.x!;
    var lineLeft = baseRtl ? firstX - total : firstX;
    var synthetic = '';
    for (var c = 0; c < clusters.length; c++) {
      synthetic += clusters[c]!.character !== undefined ? clusters[c]!.character! : ' ';
    }
    assignVisualPositions(clusters, synthetic, baseRtl, lineLeft);
    for (var b = 0; b < clusters.length; b++) {
      clusters[b]!.visualStart = clusters[b]!.visualStart! + shift;
      clusters[b]!.visualEnd = clusters[b]!.visualEnd! + shift;
      clusters[b]!.visualLeft = clusters[b]!.visualLeft! + shift;
    }
  } else if (shift !== 0) {
    for (var s = 0; s < clusters.length; s++) clusters[s]!.x = clusters[s]!.x! + shift;
  }
}
export function buildTextLayout(element: Element): TextLayout {
  var root = element;
  if (element.localName !== 'text') {
    var ancestor: Element | null | undefined = element.parentNode as Element | null | undefined;
    while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1) {
      if (ancestor.localName === 'text') {
        root = ancestor;
        break;
      }
      ancestor = ancestor.parentNode as Element | null | undefined;
    }
  }
  var signature = textLayoutSignatureOf(root);
  var cached = TEXT_LAYOUT_CACHE.get(root);
  if (cached !== undefined && cached.signature === signature) return cached.layout;
  var runs: TextRun[] = [];
  var state: PositionState = { x: 0, y: 0 };
  var clusters = layoutChildren(root, null, state, runs);
  finishTextLayout(root, clusters);
  finalizeRuns(runs);
  var layout = { root: root, runs: runs };
  TEXT_LAYOUT_CACHE.set(root, { signature: signature, layout: layout });
  return layout;
}
export function runsFor(element: Element): { layout: TextLayout; runs: TextRun[] } {
  var layout = buildTextLayout(element);
  var selected: TextRun[] = [];
  for (var index = 0; index < layout.runs.length; index++) {
    var run = layout.runs[index]!;
    if (isInside(run.node, element) || isInside(run.element, element)) {
      selected.push(run);
    }
  }
  return { layout: layout, runs: selected };
}
export function textBox(element: Element): BoxRect | null {
  var selected = runsFor(element).runs;
  var result: BoxRect | null = null;
  for (var index = 0; index < selected.length; index++) {
    var chars = selected[index]!.chars;
    for (var c = 0; c < chars.length; c++) {
      result = unionBox(result, chars[c]!.box) as BoxRect | null;
    }
  }
  return result;
}
export function textChars(element: Element): TextChar[] {
  var selected = runsFor(element).runs;
  var chars: TextChar[] = [];
  for (var index = 0; index < selected.length; index++) {
    for (var c = 0; c < selected[index]!.chars.length; c++) {
      chars.push(selected[index]!.chars[c]!);
    }
  }
  return chars;
}
