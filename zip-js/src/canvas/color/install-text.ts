import { CONTEXTS, domError, ensureSurface, ownerSize } from './canvas-state';
import type { ImageSourceData } from './canvas-state';
import type { CanvasContextLike, CanvasOwner, CanvasPaint, SubPath } from './color-base';
import { matApply } from './color-input';
import { defineMethod } from './context';
import { paintCoverage, translateSubs } from './effects-pen';
import type { CoverageContext } from './effects-pen';
import {
  elementImageEntry,
  isCanvasLike,
  multiplyShadowAlpha,
  newCoverage,
  paintShadowCoverage,
  shadowActive,
  snapshotSource,
} from './element-image';
import { hasOpenLayer, isImageSource } from './filter-layer';
import { rasterizeInto } from './geometry';
import { alignOffset, drawText, matScaleMatrix } from './text-path';
import { fontBoxes, fontMetrics, textLayout } from './text';

export function installText(): void {
  defineMethod('measureText', function measureText(text: unknown) {
    var data = ensureSurface(this);
    var state = data.state;
    var metrics = fontMetrics(this);
    var content = String(text);
    var layout = textLayout(metrics, state, content);
    var width = layout.width;
    var size = metrics.size;
    var boxes = fontBoxes(metrics);
    var hasContent = content.length > 0;
    var ascent = boxes.fontAscent;
    var descent = boxes.fontDescent;
    var hanging = metrics.canvastest ? size * 0.5 : size * 0.8;
    var ideographic = metrics.canvastest ? size * 0.125 : -size * 0.2;
    var offset = alignOffset(this, state, width);
    var hasInk = layout.inkLeft !== null;
    var left = hasInk ? -(offset + (layout.inkLeft as number)) : 0;
    var right = hasInk ? offset + (layout.inkRight as number) : 0;
    var actualAscent = hasInk ? (layout.inkAscent as number) : 0;
    var actualDescent = hasInk ? (layout.inkDescent as number) : 0;
    return {
      width: width,
      actualBoundingBoxLeft: left,
      actualBoundingBoxRight: right,
      actualBoundingBoxAscent: actualAscent,
      actualBoundingBoxDescent: actualDescent,
      fontBoundingBoxAscent: ascent,
      fontBoundingBoxDescent: descent,
      emHeightAscent: boxes.emAscent,
      emHeightDescent: boxes.emDescent,
      hangingBaseline: hanging,
      alphabeticBaseline: 0,
      ideographicBaseline: ideographic,
      xHeight: metrics.ahem ? size : size * 0.5,
      renderedText: content,
      renderedTextContentType: hasContent ? 'text' : 'text',
      selectionStart: 0,
      selectionEnd: content.length,
    };
  });

  defineMethod(
    'fillText',
    function fillText(text: unknown, x: unknown, y: unknown, maxWidth: unknown) {
      drawText(this, text, x, y, maxWidth, 'fill');
    },
  );

  defineMethod(
    'strokeText',
    function strokeText(text: unknown, x: unknown, y: unknown, maxWidth: unknown) {
      drawText(this, text, x, y, maxWidth, 'stroke');
    },
  );

  // --- Images ---

  defineMethod(
    'drawImage',
    function drawImage(image: unknown, dx: unknown, dy: unknown, dw: unknown, dh: unknown) {
      var data = ensureSurface(this);
      if (!isImageSource(image)) throw new TypeError('the image is not an image source');
      if (isCanvasLike(image as CanvasOwner)) {
        if (hasOpenLayer(image as CanvasOwner)) {
          throw domError('InvalidStateError', 'the source canvas has an open layer');
        }
        var canvasSize = ownerSize(image as CanvasOwner);
        if (canvasSize[0]! === 0 || canvasSize[1]! === 0) {
          throw domError('InvalidStateError', 'the source canvas is empty');
        }
      }
      var isElement =
        image !== null &&
        typeof image === 'object' &&
        ((image as CanvasOwner).localName === 'img' ||
          (image as CanvasOwner).localName === 'image' ||
          (image as CanvasOwner).localName === 'video');
      var source: ImageSourceData | null;
      var clean = true;
      if (isElement) {
        var elementEntry = elementImageEntry(image as CanvasOwner);
        if (elementEntry.status === 'broken') {
          throw domError('InvalidStateError', 'the source image could not be decoded');
        }
        clean = elementEntry.clean !== false;
        source =
          elementEntry.status === 'ready'
            ? {
                width: (elementEntry.image as ImageSourceData).width,
                height: (elementEntry.image as ImageSourceData).height,
                data: new Uint8ClampedArray((elementEntry.image as ImageSourceData).data),
              }
            : null;
      } else {
        if (isCanvasLike(image as CanvasOwner)) {
          var sourceContext = CONTEXTS.get(image as CanvasOwner) as CanvasContextLike | undefined;
          var sourceData = sourceContext && sourceContext.__zipData;
          if (sourceData && sourceData.surface && sourceData.surface.tainted) clean = false;
        }
        source = snapshotSource(image);
        if (source !== null && source.clean === false) clean = false;
      }
      if (!clean) data.surface.tainted = true;
      var args: number[] = [];
      for (var i = 1; i < arguments.length; i++) {
        var value = Number(arguments[i]!);
        if (!isFinite(value)) return;
        args.push(value);
      }
      var width = source === null ? 0 : source.width;
      var height = source === null ? 0 : source.height;
      var sx: number,
        sy: number,
        sw: number,
        sh: number,
        destX: number,
        destY: number,
        destW: number,
        destH: number;
      if (args.length === 2) {
        destX = args[0]!;
        destY = args[1]!;
        destW = width;
        destH = height;
        sx = 0;
        sy = 0;
        sw = width;
        sh = height;
      } else if (args.length === 4) {
        destX = args[0]!;
        destY = args[1]!;
        destW = args[2]!;
        destH = args[3]!;
        sx = 0;
        sy = 0;
        sw = width;
        sh = height;
      } else if (args.length === 8) {
        sx = args[0]!;
        sy = args[1]!;
        sw = args[2]!;
        sh = args[3]!;
        destX = args[4]!;
        destY = args[5]!;
        destW = args[6]!;
        destH = args[7]!;
      } else {
        return;
      }
      if (sw === 0 || sh === 0 || destW === 0 || destH === 0) return;
      // A negative size names a rectangle that starts at the other corner.
      // It does not turn the image around.
      if (sw < 0) {
        sx += sw;
        sw = -sw;
      }
      if (sh < 0) {
        sy += sh;
        sh = -sh;
      }
      if (destW < 0) {
        destX += destW;
        destW = -destW;
      }
      if (destH < 0) {
        destY += destH;
        destH = -destH;
      }
      var matrix = data.matrix;
      var corners = [
        matApply(matrix, destX, destY),
        matApply(matrix, destX + destW, destY),
        matApply(matrix, destX + destW, destY + destH),
        matApply(matrix, destX, destY + destH),
      ];
      var pts: number[] = [];
      for (var c = 0; c < 4; c++) pts.push(corners[c]![0]!, corners[c]![1]!);
      if (data.surface.invalid) return;
      var coverage = newCoverage(data);
      var polygon: SubPath[] = [{ closed: true, pts: pts }];
      rasterizeInto(polygon, 'nonzero', coverage, data.surface.width, data.surface.height, 'add');
      if (source === null) {
        source = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
      }
      var scaleX = destW === 0 ? 0 : sw / destW;
      var scaleY = destH === 0 ? 0 : sh / destH;
      var paint: CanvasPaint = {
        kind: 'pattern',
        pattern: {
          source: source,
          repetition: 'no-repeat',
          smooth: data.state.imageSmoothingEnabled !== false,
          clampEdges: data.state.imageSmoothingEnabled !== false,
          sampleInverse: matScaleMatrix(scaleX, scaleY, sx - destX * scaleX, sy - destY * scaleY),
        },
      };
      if (shadowActive(data.state)) {
        var shadowPolygon = translateSubs(
          polygon,
          data.state.shadowOffsetX,
          data.state.shadowOffsetY,
        );
        var shadowCoverage = newCoverage(data);
        rasterizeInto(
          shadowPolygon,
          'nonzero',
          shadowCoverage,
          data.surface.width,
          data.surface.height,
          'add',
        );
        multiplyShadowAlpha(
          this,
          shadowCoverage,
          paint,
          data.state.shadowOffsetX,
          data.state.shadowOffsetY,
        );
        paintShadowCoverage(this, shadowCoverage);
      }
      paintCoverage(this as unknown as CoverageContext, coverage, paint);
    },
  );
}
