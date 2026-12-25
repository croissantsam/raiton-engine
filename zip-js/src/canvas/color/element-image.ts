import {
  CONTEXTS,
  IMAGEBITMAP_DATA,
  IMAGE_DATA,
  base64ToBytes,
  contextData,
  decodeImageBytes,
  drawablePaint,
  ensureSurface,
  ownerSize,
} from './canvas-state';
import type { ImageSourceConstructor, ImageSourceData } from './canvas-state';
import { ImageBitmap, OffscreenCanvas, bitmapPresentation } from './canvases';
import type {
  CanvasContextLike,
  CanvasData,
  CanvasOwner,
  CanvasPaint,
  CanvasState,
  ColorValue,
  SubPath,
} from './color-base';
import { matApply, matInverse } from './color-input';
import { evaluateGradient } from './composite';
import type { PaintGradient, PaintPattern } from './composite';
import { windowState } from '../../shared/window-state';
import {
  blurCoverage,
  evaluatePattern,
  paintCoverage,
  transformSubs,
  translateSubs,
} from './effects-pen';
import type { CoverageContext } from './effects-pen';
import { rasterizeInto } from './geometry';
import { ImageData } from './image-data';
import { rasterizeStroke } from './stroke';

// The image of an `img`, `image` or `video` element: its state and, when the
// state is 'ready', its pixels. The harness fetches the images that the markup
// names before it fires load: a source it could not fetch is 'broken', and a
// source that the page set later and the harness never saw is 'unavailable'.
export function imageSourceAttribute(element: CanvasOwner | null | undefined): string {
  var src = null;
  try {
    if (element && typeof element.getAttribute === 'function') {
      src = element.getAttribute('src');
      if ((src === null || src === '') && element.localName === 'image') {
        src = element.getAttribute('href');
        if ((src === null || src === '') && typeof element.getAttributeNS === 'function') {
          try {
            src = element.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
          } catch (error) {
            src = null;
          }
        }
        if (src === null || src === '') src = element.getAttribute('xlink:href');
      }
    }
  } catch (error) {
    src = null;
  }
  return typeof src === 'string' ? src : '';
}

export function isImageOriginClean(element: CanvasOwner | null | undefined, src: string): boolean {
  if (/^data:/i.test(src)) return true;
  if (element && typeof element.getAttribute === 'function') {
    try {
      if (element.getAttribute('crossorigin') !== null) return true;
    } catch (error) {}
  }
  var base = globalThis.location && globalThis.location.href;
  try {
    if (element && element.ownerDocument && typeof element.ownerDocument.baseURI === 'string') {
      base = element.ownerDocument.baseURI || base;
    }
  } catch (error) {}
  try {
    var url = new URL(src, base);
    if (globalThis.location && url.origin === globalThis.location.origin && url.origin !== 'null') {
      return true;
    }
  } catch (error) {}
  return false;
}

export interface ImageEntry {
  src: string;
  status: string;
  image: ImageSourceData | null;
  clean: boolean;
}

// A video element whose source is a live `MediaStream` draws the current
// pixels of its video track source (the captured canvas of the loopback media
// model). The frame is read live on every draw and is never cached, because
// the source canvas keeps changing.
function videoSrcObjectEntry(element: CanvasOwner): ImageEntry | null {
  if (element.localName !== 'video') return null;
  var raw: unknown = null;
  try {
    raw = (element as unknown as { srcObject?: unknown }).srcObject;
  } catch (error) {
    return null;
  }
  if (raw === null || raw === undefined) return null;
  var stream = raw as { getVideoTracks?: () => unknown[] };
  if (typeof stream.getVideoTracks !== 'function') return null;
  var tracks = stream.getVideoTracks();
  var track = tracks && (tracks[0] as { _source?: unknown } | undefined);
  var source = track && track._source;
  if (source === null || source === undefined) return null;
  var snapshot = snapshotSource(source);
  if (snapshot === null || snapshot.width <= 0 || snapshot.height <= 0) return null;
  return {
    src: '',
    status: 'ready',
    image: {
      width: snapshot.width,
      height: snapshot.height,
      data: new Uint8ClampedArray(snapshot.data),
    },
    clean: true,
  };
}

export function elementImageEntry(element: CanvasOwner): ImageEntry {
  var liveVideo = videoSrcObjectEntry(element);
  if (liveVideo !== null) return liveVideo;
  var src = imageSourceAttribute(element);
  if (src === '') {
    return { src: '', status: 'unavailable', image: null, clean: true };
  }
  var clean = isImageOriginClean(element, src);
  var cached = IMAGE_DATA.get(element) as ImageEntry | undefined;
  // An earlier lookup before the image arrived is not final: ask the loaded
  // bytes again so a later read sees the real size.
  if (
    cached !== undefined &&
    cached.src === src &&
    cached.clean === clean &&
    cached.status !== 'unavailable'
  ) {
    return cached;
  }
  var entry: ImageEntry = { src: src, status: 'unavailable', image: null, clean: clean };
  var bytes: Uint8Array | null = null;
  if (src.indexOf('data:') === 0) {
    var comma = src.indexOf(',');
    if (comma < 0) {
      entry.status = 'broken';
      IMAGE_DATA.set(element, entry);
      return entry;
    }
    var meta = src.slice(5, comma).toLowerCase();
    if (meta.indexOf(';base64') < 0) {
      entry.status = 'broken';
      IMAGE_DATA.set(element, entry);
      return entry;
    }
    try {
      bytes = base64ToBytes(src.slice(comma + 1));
    } catch (error) {
      bytes = null;
    }
    if (bytes === null) {
      entry.status = 'broken';
      IMAGE_DATA.set(element, entry);
      return entry;
    }
  } else {
    var preloaded = windowState(globalThis)['preloadedImages'] as
      | Record<string, unknown>
      | null
      | undefined;
    var hasPreloaded =
      preloaded !== undefined &&
      preloaded !== null &&
      typeof preloaded === 'object' &&
      Object.prototype.hasOwnProperty.call(preloaded, src);
    if (hasPreloaded) {
      bytes = (preloaded as Record<string, unknown>)[src] as Uint8Array | null;
    } else {
      var loaded = windowState(globalThis)['loadedImages'] as
        | Record<string, unknown>
        | undefined
        | null;
      if (
        (loaded === undefined ||
          loaded === null ||
          !Object.prototype.hasOwnProperty.call(loaded, src)) &&
        globalThis.top &&
        (globalThis.top as unknown) !== globalThis
      ) {
        loaded = windowState(globalThis.top)['loadedImages'] as
          | Record<string, unknown>
          | undefined
          | null;
      }
      if (
        loaded === undefined ||
        loaded === null ||
        typeof loaded !== 'object' ||
        !Object.prototype.hasOwnProperty.call(loaded, src)
      ) {
        IMAGE_DATA.set(element, entry);
        return entry;
      }
      bytes = loaded[src] as Uint8Array;
    }
    if (bytes === null || bytes === undefined) {
      entry.status = 'broken';
      IMAGE_DATA.set(element, entry);
      return entry;
    }
  }
  try {
    var decoded = decodeImageBytes(bytes) as ImageSourceData | null;
    if (decoded === null) {
      entry.status = 'broken';
    } else {
      entry.status = 'ready';
      entry.image = decoded;
    }
  } catch (error) {
    entry.status = 'broken';
  }
  IMAGE_DATA.set(element, entry);
  return entry;
}

export function elementImageSource(element: CanvasOwner): ImageSourceData | null {
  var entry = elementImageEntry(element);
  return entry.status === 'ready' ? entry.image : null;
}

export function snapshotSource(image: unknown): ImageSourceData | null {
  if (image instanceof (ImageData as unknown as ImageSourceConstructor)) {
    return { width: image.width, height: image.height, data: image.data };
  }
  if (
    image !== null &&
    typeof image === 'object' &&
    ((image as CanvasOwner).localName === 'img' ||
      (image as CanvasOwner).localName === 'image' ||
      (image as CanvasOwner).localName === 'video')
  ) {
    var elementEntry = elementImageEntry(image as CanvasOwner);
    if (elementEntry.status !== 'ready' || elementEntry.image === null) return null;
    var elementImage = elementEntry.image;
    return {
      width: elementImage.width,
      height: elementImage.height,
      data: new Uint8ClampedArray(elementImage.data),
      clean: elementEntry.clean !== false,
    };
  }
  if (image instanceof (ImageBitmap as unknown as ImageSourceConstructor)) {
    var bitmapInfo = IMAGEBITMAP_DATA.get(image);
    if (bitmapInfo === undefined) return null;
    return {
      width: bitmapInfo.width,
      height: bitmapInfo.height,
      data: bitmapInfo.data,
      clean: bitmapInfo.clean !== false,
    };
  }
  if (isCanvasLike(image as CanvasOwner)) {
    var size = ownerSize(image as CanvasOwner);
    if (size[0]! <= 0 || size[1]! <= 0) return null;
    var ctx = CONTEXTS.get(image as CanvasOwner) as CanvasContextLike | undefined;
    if (ctx === undefined) {
      var presented = bitmapPresentation(image as CanvasOwner);
      if (presented !== null) {
        return {
          width: presented.width,
          height: presented.height,
          data: new Uint8ClampedArray(presented.data),
          clean: presented.clean !== false,
        };
      }
      return {
        width: size[0]!,
        height: size[1]!,
        data: new Uint8ClampedArray(size[0]! * size[1]! * 4),
        clean: true,
      };
    }
    var data = ensureSurface(ctx);
    if (data.surface.invalid) return null;
    return {
      width: data.surface.width,
      height: data.surface.height,
      data: data.surface.data.slice(),
      clean: data.surface.tainted !== true,
    };
  }
  return null;
}

export function isCanvasLike(object: CanvasOwner): boolean {
  if (object === null || typeof object !== 'object') return false;
  if (object instanceof OffscreenCanvas) return true;
  return typeof object.getContext === 'function' && object.localName === 'canvas';
}

export function paintCoverageWith(ctx: CanvasContextLike, coverage: Float32Array) {
  var data = contextData(ctx);
  var paint = drawablePaint(data, 'fill');
  if (paint !== null) paintCoverage(ctx as unknown as CoverageContext, coverage, paint);
}

export function paintStrokeWith(ctx: CanvasContextLike, coverage: Float32Array) {
  var data = contextData(ctx);
  var paint = drawablePaint(data, 'stroke');
  if (paint !== null) paintCoverage(ctx as unknown as CoverageContext, coverage, paint);
}

export function newCoverage(data: CanvasData) {
  return new Float32Array(data.surface.width * data.surface.height);
}

export function shadowActive(state: CanvasState): boolean {
  var color = state.shadowColorValue;
  return (
    color !== undefined &&
    color.a > 0 &&
    (state.shadowBlur > 0 || state.shadowOffsetX !== 0 || state.shadowOffsetY !== 0)
  );
}

export function paintShadowCoverage(ctx: CanvasContextLike, coverage: Float32Array) {
  var data = contextData(ctx);
  var state = data.state;
  if (state.shadowBlur > 0) {
    coverage = blurCoverage(coverage, data.surface.width, data.surface.height, state.shadowBlur);
  }
  paintCoverage(
    ctx as unknown as CoverageContext,
    coverage,
    { kind: 'color', color: state.shadowColorValue },
    true,
  );
}

// A shadow has the alpha of the paint at the place the shape covers, so a
// transparent paint casts no shadow. The coverage already sits at the shadow
// offset; the paint is read back at the place the shape itself covers.
export function multiplyShadowAlpha(
  ctx: CanvasContextLike,
  coverage: Float32Array,
  paint: CanvasPaint | null,
  offsetX: number,
  offsetY: number,
) {
  if (paint === null || paint === undefined) {
    coverage.fill(0);
    return;
  }
  var data = contextData(ctx);
  var surface = data.surface;
  var width = surface.width,
    height = surface.height;
  var constant = paint.kind === 'color' ? (paint.color as ColorValue).a : null;
  var inverse = null;
  if (constant === null) {
    inverse = matInverse(data.matrix);
    if (inverse === null) {
      coverage.fill(0);
      return;
    }
  }
  for (var y = 0; y < height; y++) {
    for (var x = 0; x < width; x++) {
      var index = y * width + x;
      var cover = coverage[index]!;
      if (cover <= 0) continue;
      var alpha = constant;
      if (alpha === null) {
        var user = matApply(inverse as number[], x - offsetX + 0.5, y - offsetY + 0.5);
        var color =
          paint.kind === 'gradient'
            ? evaluateGradient(paint.gradient as PaintGradient, user[0]!, user[1]!)
            : evaluatePattern(paint.pattern as PaintPattern, user[0]!, user[1]!);
        alpha = color === null ? 0 : color.a;
      }
      coverage[index] = cover * (alpha as number);
    }
  }
}

export function fillSubs(ctx: CanvasContextLike, subs: SubPath[], rule: string) {
  var data = ensureSurface(ctx);
  if (data.surface.invalid) return;
  var state = data.state;
  var paint = drawablePaint(data, 'fill');
  if (shadowActive(state)) {
    var shifted = translateSubs(subs, state.shadowOffsetX, state.shadowOffsetY);
    var shadowCoverage = rasterizeInto(
      shifted,
      rule,
      newCoverage(data),
      data.surface.width,
      data.surface.height,
      'add',
    );
    multiplyShadowAlpha(ctx, shadowCoverage, paint, state.shadowOffsetX, state.shadowOffsetY);
    paintShadowCoverage(ctx, shadowCoverage);
  }
  var coverage = rasterizeInto(
    subs,
    rule,
    newCoverage(data),
    data.surface.width,
    data.surface.height,
    'add',
  );
  if (paint !== null) paintCoverage(ctx as unknown as CoverageContext, coverage, paint);
}

export function strokeSubs(ctx: CanvasContextLike, subs: SubPath[]) {
  var data = ensureSurface(ctx);
  if (data.surface.invalid) return;
  var matrix = data.matrix;
  var inverse = matInverse(matrix);
  if (inverse === null) return;
  var state = data.state;
  var paint = drawablePaint(data, 'stroke');
  if (shadowActive(state)) {
    var shiftedDevice = translateSubs(subs, state.shadowOffsetX, state.shadowOffsetY);
    var shiftedUser = transformSubs(shiftedDevice, inverse);
    var shadowCoverage = newCoverage(data);
    rasterizeStroke(
      shiftedUser,
      state.lineWidth,
      state.lineCap,
      state.lineJoin,
      state.miterLimit,
      matrix,
      shadowCoverage,
      data.surface.width,
      data.surface.height,
    );
    multiplyShadowAlpha(ctx, shadowCoverage, paint, state.shadowOffsetX, state.shadowOffsetY);
    paintShadowCoverage(ctx, shadowCoverage);
  }
  var coverage = newCoverage(data);
  var userSubs = transformSubs(subs, inverse);
  rasterizeStroke(
    userSubs,
    state.lineWidth,
    state.lineCap,
    state.lineJoin,
    state.miterLimit,
    matrix,
    coverage,
    data.surface.width,
    data.surface.height,
  );
  if (paint !== null) paintCoverage(ctx as unknown as CoverageContext, coverage, paint);
}

export function clearSubs(ctx: CanvasContextLike, subs: SubPath[]) {
  var data = ensureSurface(ctx);
  if (data.surface.invalid) return;
  var coverage = newCoverage(data);
  rasterizeInto(subs, 'nonzero', coverage, data.surface.width, data.surface.height, 'add');
  var surface = data.surface;
  var clip = data.clip;
  var bytes = surface.data;
  for (var i = 0; i < coverage.length; i++) {
    var cover = coverage[i]!;
    if (cover <= 0) continue;
    if (clip !== null) cover *= clip[i]! / 255;
    if (cover <= 0) continue;
    var factor = 1 - cover;
    var offset = i * 4;
    bytes[offset] = Math.round(bytes[offset]! * factor);
    bytes[offset + 1] = Math.round(bytes[offset + 1]! * factor);
    bytes[offset + 2] = Math.round(bytes[offset + 2]! * factor);
    bytes[offset + 3] = Math.round(bytes[offset + 3]! * factor);
  }
}
