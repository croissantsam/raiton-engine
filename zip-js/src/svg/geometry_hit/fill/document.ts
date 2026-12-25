import { host as zipHost } from 'zip:host';
import type { Box, HitElement } from './types';
import { API, SVG_NS } from './state';
import { flatDescendants, htmlHitTest, svgHitTest } from './hit-test';

export function backdropCatches(dialog: Element): boolean {
  var doc = dialog.ownerDocument;
  if (doc === null || doc === undefined || typeof doc.querySelectorAll !== 'function') return false;
  var styles = doc.querySelectorAll('style');
  var pointerEvents: string | null = null;
  var visibility: string | null = null;
  for (var index = 0; index < styles.length; index++) {
    var text = styles[index]!.textContent;
    if (!text) continue;
    var rulePattern = /([^{}]+)\{([^{}]*)\}/g;
    var rule = rulePattern.exec(text);
    while (rule !== null) {
      if (rule[1]!.indexOf('::backdrop') >= 0) {
        var selectors = rule[1]!.split(',');
        var matchesDialog = false;
        for (var si = 0; si < selectors.length; si++) {
          var selector = selectors[si]!.trim();
          var at = selector.indexOf('::backdrop');
          if (at < 0) continue;
          var base = selector.slice(0, at).trim();
          if (base === '' || base === '*') {
            matchesDialog = true;
          } else if (typeof dialog.matches === 'function') {
            try {
              if (dialog.matches(base) === true) matchesDialog = true;
            } catch (error) {}
          }
        }
        if (matchesDialog) {
          var declarations = rule[2]!.split(';');
          for (var di = 0; di < declarations.length; di++) {
            var colon = declarations[di]!.indexOf(':');
            if (colon < 0) continue;
            var name = declarations[di]!.slice(0, colon).trim().toLowerCase();
            var value = declarations[di]!.slice(colon + 1)
              .trim()
              .toLowerCase();
            if (name === 'pointer-events') pointerEvents = value;
            else if (name === 'visibility') visibility = value;
          }
        }
      }
      rule = rulePattern.exec(text);
    }
  }
  if (visibility !== 'visible') return false;
  if (pointerEvents === null) return true;
  return pointerEvents !== 'none' && pointerEvents !== 'hidden';
}
export function documentHitTestWithCache(
  doc: Document | null | undefined,
  x: number,
  y: number,
): Element | Document | null {
  if (doc === null || doc === undefined) return null;
  var clientX = Number(x);
  var clientY = Number(y);
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    clientX = 0;
    clientY = 0;
  }
  var root = doc.documentElement;
  if (root === null || root === undefined) return null;
  if (typeof API.layoutBoxes !== 'function') return null;
  var boxes = API.layoutBoxes(root);
  var modalLayer = zipHost.__zipDialogTopLayer;
  if (Array.isArray(modalLayer)) {
    for (var mti = modalLayer.length - 1; mti >= 0; mti--) {
      var modalDialog = modalLayer[mti] as Element | null | undefined;
      if (modalDialog === null || modalDialog === undefined || modalDialog.nodeType !== 1) continue;
      if (typeof modalDialog.matches === 'function' && modalDialog.matches(':modal') !== true)
        continue;
      var modalDialogBox = boxes.get(modalDialog);
      var insideModal =
        modalDialogBox !== undefined &&
        clientX >= modalDialogBox.x &&
        clientY >= modalDialogBox.y &&
        clientX < modalDialogBox.x + modalDialogBox.width &&
        clientY < modalDialogBox.y + modalDialogBox.height;
      if (!insideModal && typeof modalDialog.querySelectorAll === 'function') {
        var modalDescendants = flatDescendants(modalDialog, [], 0);
        for (var mdi = 0; mdi < modalDescendants.length; mdi++) {
          var modalChild = modalDescendants[mdi];
          if (modalChild === null || modalChild === undefined || modalChild.nodeType !== 1)
            continue;
          var modalChildBox = boxes.get(modalChild);
          if (modalChildBox === undefined) continue;
          if (
            clientX >= modalChildBox.x &&
            clientY >= modalChildBox.y &&
            clientX < modalChildBox.x + modalChildBox.width &&
            clientY < modalChildBox.y + modalChildBox.height
          ) {
            insideModal = true;
            break;
          }
        }
      }
      if (insideModal) break;
      if (backdropCatches(modalDialog)) return modalDialog;
      return doc;
    }
  }
  var result: Element | Document | null = null;
  if (root.namespaceURI === SVG_NS && root.localName === 'svg') {
    result = svgHitTest(root, clientX, clientY, boxes);
    if (result !== null) return result;
    return root;
  }
  var svgRoots: Element[] = [];
  if (typeof root.querySelectorAll === 'function') {
    var all = root.querySelectorAll('svg');
    for (var i = 0; i < all.length; i++) {
      var candidate = all[i]!;
      if (candidate.namespaceURI !== SVG_NS) continue;
      var parent = candidate.parentNode as Element | null | undefined;
      var nested = false;
      while (parent !== null && parent !== undefined && parent.nodeType === 1) {
        if (parent.namespaceURI === SVG_NS && parent.localName === 'svg') {
          nested = true;
          break;
        }
        parent = parent.parentNode as Element | null | undefined;
      }
      if (!nested) svgRoots.push(candidate);
    }
  }
  for (var s = 0; s < svgRoots.length; s++) {
    var hit = svgHitTest(svgRoots[s]!, clientX, clientY, boxes);
    if (hit !== null) result = hit;
  }
  if (result !== null) return result;
  var htmlHit = htmlHitTest(doc, clientX, clientY, boxes);
  if (htmlHit !== null) return htmlHit;
  if (doc.body) return doc.body;
  return root;
}
