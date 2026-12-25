import { sourceSizeValue } from './css-math';
import { cssTokens, splitCommaList, trimTokens, viewportSize } from './css-tokens';
import { mediaQueryListMatches, parseMediaConditionTokens } from './media';
import {
  LAST_AUTO_WIDTH,
  allowsAutoSizes,
  concreteWidth,
  isBeingRendered,
  viewportSizeGlobal,
} from './sizes';
import { parseSrcsetAttribute } from './srcset';
import type { ImageElement, ImageView, SrcsetCandidate } from './types';
import { asciiLower, trimAsciiWhitespace } from './util';

export function parseSizesAttribute(sizes: unknown, img: ImageElement | null | undefined): number {
  var globalViewport = viewportSizeGlobal();
  if (sizes === null || sizes === undefined) return globalViewport.width;
  var tokens = cssTokens(String(sizes));
  var entries = splitCommaList(tokens);
  if (entries.length === 0) return globalViewport.width;
  var size: number | null = null;
  var lastAutoWidth: number | null = null;
  for (var index = 0; index < entries.length; index++) {
    var entry = trimTokens(entries[index]!);
    if (entry.length === 0) continue;
    if (
      entry.length === 1 &&
      entry[0]!.kind === 'ident' &&
      asciiLower(entry[0]!.value!) === 'auto'
    ) {
      if (img === null || img === undefined || !allowsAutoSizes(img)) continue;
      if (img.isConnected !== true) {
        LAST_AUTO_WIDTH.delete(img);
        continue;
      }
      if (!isBeingRendered(img)) {
        if (LAST_AUTO_WIDTH.has(img)) {
          lastAutoWidth = LAST_AUTO_WIDTH.get(img)!;
          return lastAutoWidth;
        }
        continue;
      }
      // `auto` as the first entry uses the concrete object size; otherwise it
      // is still processed after the parse error the specification notes.
      var width = concreteWidth(img);
      if (width === null) continue;
      lastAutoWidth = width;
      LAST_AUTO_WIDTH.set(img, width);
      return width;
    }
    var value = sourceSizeValue([entry[entry.length - 1]!], globalViewport);
    if (value === null) continue;
    var conditionTokens = trimTokens(entry.slice(0, entry.length - 1));
    if (conditionTokens.length === 0) return value;
    var condition = parseMediaConditionTokens(conditionTokens, globalViewport);
    if (!condition.valid || condition.value !== true) continue;
    return value;
  }
  return globalViewport.width;
}

// --- the source set ---

export function normalizeSourceDensities(
  sourceSet: SrcsetCandidate[],
  sourceSize: number,
): SrcsetCandidate[] {
  for (var index = 0; index < sourceSet.length; index++) {
    var candidate = sourceSet[index]!;
    if (candidate.density !== null) continue;
    if (candidate.width !== null) {
      candidate.density = candidate.width / sourceSize;
    } else {
      candidate.density = 1;
    }
  }
  return sourceSet;
}

export function imageSourcesSupportedType(value: unknown): boolean {
  var text = trimAsciiWhitespace(String(value));
  if (text === '') return true;
  var semi = text.indexOf(';');
  var essence = trimAsciiWhitespace(semi < 0 ? text : text.slice(0, semi));
  if (!/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(essence)) return false;
  var lower = asciiLower(essence);
  return (
    lower === 'image/gif' ||
    lower === 'image/png' ||
    lower === 'image/apng' ||
    lower === 'image/jpeg' ||
    lower === 'image/svg+xml' ||
    lower === 'image/x-icon'
  );
}

export function createSourceSet(
  defaultSource: string | null | undefined,
  srcset: string | null | undefined,
  sizes: unknown,
  img: ImageElement | null | undefined,
): SrcsetCandidate[] {
  var sourceSet: SrcsetCandidate[] = [];
  if (srcset !== null && srcset !== '') {
    sourceSet = parseSrcsetAttribute(srcset);
    for (var index = 0; index < sourceSet.length; index++) {
      sourceSet[index]!.fromSrcset = true;
    }
  }
  var sourceSize = parseSizesAttribute(sizes, img);
  if (
    defaultSource !== '' &&
    sourceSet.every(function (candidate: SrcsetCandidate) {
      return candidate.density !== 1 && candidate.width === null;
    })
  ) {
    sourceSet.push({
      url: defaultSource as string,
      width: null,
      density: 1,
      height: null,
      fromSrcset: false,
    });
  }
  return normalizeSourceDensities(sourceSet, sourceSize);
}

export function updateSourceSetFor(img: ImageElement): SrcsetCandidate[] {
  var document = img.ownerDocument;
  var view: ImageView =
    document && document.defaultView ? document.defaultView : (globalThis as unknown as ImageView);
  var viewport = viewportSize(view);
  var parent = img.parentNode;
  var html = 'http://www.w3.org/1999/xhtml';
  if (
    parent !== null &&
    parent !== undefined &&
    parent.nodeType === 1 &&
    parent.localName === 'picture' &&
    parent.namespaceURI === html
  ) {
    var child = parent.firstChild;
    while (child !== null && child !== undefined) {
      if (child === img) break;
      if (child.nodeType === 1) {
        if (
          child.localName === 'source' &&
          child.namespaceURI === html &&
          child.hasAttribute('srcset')
        ) {
          var sourceSet = parseSrcsetAttribute(child.getAttribute('srcset'));
          for (var sourceIndex = 0; sourceIndex < sourceSet.length; sourceIndex++) {
            sourceSet[sourceIndex]!.fromSrcset = true;
          }
          if (sourceSet.length > 0) {
            var matches = true;
            if (child.hasAttribute('media')) {
              matches = mediaQueryListMatches(child.getAttribute('media'), viewport);
            }
            if (
              matches &&
              !(
                child.hasAttribute('type') && !imageSourcesSupportedType(child.getAttribute('type'))
              )
            ) {
              var childSizes = child.hasAttribute('sizes')
                ? child.getAttribute('sizes')
                : img.hasAttribute('sizes')
                  ? img.getAttribute('sizes')
                  : null;
              var size = parseSizesAttribute(childSizes, img);
              normalizeSourceDensities(sourceSet, size);
              return sourceSet;
            }
          }
        }
      }
      child = child.nextSibling;
    }
  }
  var defaultSource = img.hasAttribute('src') ? img.getAttribute('src') : '';
  var srcset = img.hasAttribute('srcset') ? img.getAttribute('srcset') : '';
  var sizes = img.hasAttribute('sizes') ? img.getAttribute('sizes') : null;
  return createSourceSet(defaultSource, srcset, sizes, img);
}

export function selectImageSource(
  img: ImageElement | null | undefined,
): { url: string; density: number | null; fromSrcset: boolean } | null {
  if (img === null || img === undefined || img.localName !== 'img') return null;
  var document = img.ownerDocument || globalThis.document;
  var sourceSet = updateSourceSetFor(img);
  if (sourceSet.length === 0) return null;
  var candidates: SrcsetCandidate[] = [];
  for (var index = 0; index < sourceSet.length; index++) {
    var entry = sourceSet[index]!;
    var seen = false;
    for (var other = 0; other < candidates.length; other++) {
      if (candidates[other]!.density === entry.density) {
        seen = true;
        break;
      }
    }
    if (!seen) candidates.push(entry);
  }
  candidates.sort(function (a: SrcsetCandidate, b: SrcsetCandidate) {
    return a.density! - b.density!;
  });
  // The device pixel ratio used for selection is internal: a page can
  // replace `window.devicePixelRatio`, and that must not move the choice.
  var ratio = 1;
  var selected: SrcsetCandidate | null = null;
  for (var at = 0; at < candidates.length; at++) {
    if (candidates[at]!.density! >= ratio) {
      selected = candidates[at]!;
      break;
    }
  }
  if (selected === null) selected = candidates[candidates.length - 1]!;
  if (selected.url === '') return null;
  var url = selected.url;
  try {
    var base: string | null =
      document && typeof document.baseURI === 'string' && document.baseURI !== ''
        ? document.baseURI
        : null;
    if (base === null) {
      base =
        globalThis.location && typeof globalThis.location.href === 'string'
          ? globalThis.location.href
          : null;
    }
    var resolved: URL | null = base === null ? null : new URL(url, base);
    if (resolved !== null) url = resolved.href;
  } catch (error) {
    // A source that cannot resolve still selects the raw URL; the loader
    // reports the error instead of treating the element as having no source.
  }
  return { url: url, density: selected.density, fromSrcset: selected.fromSrcset === true };
}
