import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { SVG, XHTML } from './parse-state';
import { corsRequestInit } from './parser-scripts';
import { report } from './report';
import { walk } from './tree';
import type { ConnDocument, ConnNode, ConnView } from './types';

export var IMAGE_STATE = new WeakMap<
  object,
  { url: string; complete: boolean; document: ConnDocument | null | undefined; epoch: number }
>();
export var IMAGE_CURRENT_SRC = new WeakMap<object, string>();
export var IMAGE_PENDING = new WeakSet<object>();

export function fireImageEvent(node: ConnNode, type: string): void {
  var document = (node.ownerDocument || globalThis.document) as ConnDocument;
  var view =
    document === null || document === undefined
      ? null
      : (document.defaultView as unknown as ConnView | null);
  if (typeof node.dispatchEvent === 'function') {
    node.dispatchEvent(new Event(type));
  }
  if (type === 'load') {
    var handler = node.onload;
    if (typeof handler === 'function') {
      try {
        var invokeHandler = windowState(globalThis)['invokeEventHandler'] as
          | ((handler: unknown, node: unknown, event: Event) => void)
          | undefined;
        if (typeof invokeHandler === 'function') {
          invokeHandler(handler, node, new Event('load'));
        } else {
          (handler as (...args: unknown[]) => unknown).call(node, new Event('load'));
        }
      } catch (error) {
        report(error, view);
      }
    }
  }
}
// Reports whether a `loading=lazy` image is not rendered or lies below the
// viewport, so its request waits for a later scroll or render change.
export function lazyImageDeferred(node: ConnNode): boolean {
  var loading = node.getAttribute('loading');
  if (loading === null || String(loading).trim().toLowerCase() !== 'lazy') {
    return false;
  }
  // A disconnected lazy image waits until a later connection or scroll.
  if (node.isConnected !== true) {
    return true;
  }
  var document = (node.ownerDocument || globalThis.document) as ConnDocument;
  var view = (document && document.defaultView
    ? document.defaultView
    : globalThis) as unknown as ConnView;
  function styleOf(el: ConnNode): CSSStyleDeclaration | null {
    try {
      var getter =
        view && typeof view.getComputedStyle === 'function'
          ? view.getComputedStyle
          : globalThis.getComputedStyle;
      return typeof getter === 'function'
        ? (getter as (this: unknown, el: ConnNode) => CSSStyleDeclaration | null).call(view, el)
        : null;
    } catch (error) {
      return null;
    }
  }
  function notRendered(el: ConnNode | null | undefined): boolean {
    if (el === null || el === undefined || el.nodeType !== 1) return false;
    var style = styleOf(el);
    return style !== null && String(style.display).toLowerCase() === 'none';
  }
  var current: ConnNode | null | undefined = node;
  while (current && current.nodeType === 1) {
    if (notRendered(current)) return true;
    current = current.parentElement;
  }
  var frame = view && view.frameElement;
  while (frame && frame.nodeType === 1) {
    var frameView = (frame.ownerDocument &&
      frame.ownerDocument.defaultView) as unknown as ConnView | null;
    if (frameView && frameView !== view && typeof frameView.getComputedStyle === 'function') {
      var frameStyle: CSSStyleDeclaration | null = null;
      try {
        frameStyle = frameView.getComputedStyle(frame);
      } catch (error) {}
      if (frameStyle !== null && String(frameStyle.display).toLowerCase() === 'none') {
        return true;
      }
    }
    if (notRendered(frame)) return true;
    frame = frameView && frameView.frameElement;
  }
  var offset = 0;
  var element: ConnNode | null | undefined = node;
  while (element && element.nodeType === 1) {
    var sibling = element.previousElementSibling;
    while (sibling) {
      var style = styleOf(sibling);
      if (style !== null) {
        var display = String(style.display || '').toLowerCase();
        // Inline-level siblings share lines rather than stacking, so their
        // heights do not push the image past the viewport.
        if (
          display !== 'inline' &&
          display !== 'inline-block' &&
          display !== 'inline-flex' &&
          display !== 'inline-grid'
        ) {
          var height = parseFloat(style.height);
          if (height > 0) offset += height;
        }
      }
      sibling = sibling.previousElementSibling;
    }
    element = element.parentElement;
  }
  var viewport = view && typeof view.innerHeight === 'number' ? view.innerHeight : 768;
  return offset > viewport;
}
export function loadedImageMap(): Record<string, Uint8Array> {
  var root: unknown = globalThis;
  try {
    if (
      (globalThis as unknown as { top?: unknown }).top &&
      (globalThis as unknown as { top?: typeof globalThis }).top !== globalThis
    ) {
      root = (globalThis as unknown as { top: typeof globalThis }).top;
    }
  } catch (error) {}
  var rootState = windowState(root);
  var map = rootState['loadedImages'] as Record<string, Uint8Array> | null | undefined;
  if (map === undefined || map === null || typeof map !== 'object') {
    map = Object.create(null);
    try {
      rootState['loadedImages'] = map;
    } catch (error) {}
  }
  return map as Record<string, Uint8Array>;
}
// SVG `use` external references: a local `#id` reference reports nothing,
// while an external SVG that parses reports `load` and a missing or broken
// one reports `error`.
export var USE_STATE = new WeakMap<object, number>();
export var USE_SEQ = 0;
export function svgUseHref(node: ConnNode): string | null {
  var href = null;
  try {
    href = node.getAttribute('href');
  } catch (error) {
    href = null;
  }
  if (href === null || href === undefined) {
    try {
      href = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    } catch (error) {
      href = null;
    }
  }
  if (href === null || href === undefined) {
    try {
      href = node.getAttribute('xlink:href');
    } catch (error) {
      href = null;
    }
  }
  if (href === null || href === undefined) return null;
  return String(href).trim();
}
export function fireUseEvent(node: ConnNode, type: string): void {
  var document_ = (node.ownerDocument || globalThis.document) as ConnDocument;
  var view =
    document_ === null || document_ === undefined
      ? null
      : (document_.defaultView as unknown as ConnView | null);
  try {
    if (typeof node.dispatchEvent === 'function') {
      node.dispatchEvent(new Event(type));
    }
  } catch (error) {
    report(error, view);
  }
  var handler = (node as unknown as Record<string, unknown>)['on' + type];
  if (typeof handler === 'function') {
    try {
      var invokeHandler = windowState(globalThis)['invokeEventHandler'] as
        | ((handler: unknown, node: unknown, event: Event) => void)
        | undefined;
      if (typeof invokeHandler === 'function') {
        invokeHandler(handler, node, new Event(type));
      } else {
        (handler as (...args: unknown[]) => unknown).call(node, new Event(type));
      }
    } catch (error) {
      report(error, view);
    }
  }
}
export function startUseLoad(node: ConnNode): void {
  if (
    node === null ||
    typeof node !== 'object' ||
    node.nodeType !== 1 ||
    node.localName !== 'use' ||
    node.namespaceURI !== SVG
  ) {
    return;
  }
  if (node.isConnected !== true) return;
  var href = svgUseHref(node);
  USE_SEQ += 1;
  var seq = USE_SEQ;
  USE_STATE.set(node, seq);
  function current() {
    return USE_STATE.get(node) === seq;
  }
  if (href === null || href === '' || href.charAt(0) === '#') {
    return;
  }
  var document_ = (node.ownerDocument || globalThis.document) as ConnDocument;
  var base =
    document_ && document_.baseURI
      ? document_.baseURI
      : globalThis.location && globalThis.location.href
        ? globalThis.location.href
        : '';
  function scheduleEvent(type: string): void {
    // A document that changes the reference in the same task cancels the
    // event of the request that was in flight.
    setTimeout(function () {
      if (current()) fireUseEvent(node, type);
    }, 0);
  }
  var url: string | null = null;
  try {
    url = new URL(href, base).href;
  } catch (error) {
    scheduleEvent('error');
    return;
  }
  if (url!.indexOf('data:') === 0) {
    void Promise.resolve().then(function () {
      scheduleEvent('error');
    });
    return;
  }
  if (typeof globalThis.fetch !== 'function') {
    scheduleEvent('error');
    return;
  }
  try {
    fetch(url as string).then(
      function (response): void | Promise<void> {
        if (!current()) return;
        if (!response || !response.ok) {
          scheduleEvent('error');
          return;
        }
        var contentType = '';
        try {
          contentType =
            response.headers && typeof response.headers.get === 'function'
              ? String(response.headers.get('content-type') || '')
              : '';
        } catch (error) {
          contentType = '';
        }
        if (contentType.toLowerCase().indexOf('image/svg+xml') < 0) {
          scheduleEvent('error');
          return;
        }
        if (typeof response.text === 'function') {
          return response.text().then(
            function (text) {
              if (!current()) return;
              if (String(text).indexOf('<svg') < 0) scheduleEvent('error');
              else scheduleEvent('load');
            },
            function () {
              if (current()) scheduleEvent('error');
            },
          );
        }
        scheduleEvent('load');
      },
      function () {
        if (current()) scheduleEvent('error');
      },
    );
  } catch (error) {
    if (current()) scheduleEvent('error');
  }
}

type ZipImageNode = ConnNode;
export function startImageLoad(node: ConnNode, retried?: boolean, reuse?: boolean): void {
  if (node === null || typeof node !== 'object' || node.nodeType !== 1) {
    return;
  }
  var space = node.namespaceURI;
  var svgImage = node.localName === 'image' && space === SVG;
  if (node.localName !== 'img' && !svgImage) {
    return;
  }
  if (space !== XHTML && space !== SVG) {
    return;
  }
  var ownerDocument = node.ownerDocument;
  if (
    ownerDocument === null ||
    ownerDocument === undefined ||
    ownerDocument.defaultView === null ||
    ownerDocument.defaultView === undefined
  ) {
    return;
  }
  if (typeof node.getRootNode === 'function') {
    var root = node.getRootNode();
    if (root !== null && root !== undefined && root.nodeType === 11) {
      return;
    }
  }
  var selected: { url: string; fromSrcset?: boolean } | null | undefined = null;
  if (reuse === true) {
    var kept = IMAGE_CURRENT_SRC.get(node);
    if (typeof kept === 'string' && kept !== '') {
      selected = { url: kept };
    }
  }
  if (selected === null && svgImage) {
    var svgHref = node.getAttribute('href');
    if (svgHref === null || svgHref === undefined) {
      try {
        svgHref = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      } catch (error) {
        svgHref = null;
      }
    }
    if (svgHref === null || svgHref === undefined) {
      svgHref = node.getAttribute('xlink:href');
    }
    if (svgHref !== null && svgHref !== undefined && String(svgHref).trim() !== '') {
      selected = { url: String(svgHref).trim() };
    }
  }
  if (selected === null && typeof zipHost.__zipImageSelectSource === 'function') {
    selected = zipHost.__zipImageSelectSource(node) as
      | { url: string; fromSrcset?: boolean }
      | null
      | undefined;
  }
  if (
    selected === null ||
    selected === undefined ||
    typeof selected.url !== 'string' ||
    selected.url === ''
  ) {
    IMAGE_CURRENT_SRC.set(node, '');
    if (IMAGE_STATE.get(node) !== undefined) IMAGE_STATE.delete(node);
    return;
  }
  var source = selected.url;
  var fromSrcset = selected.fromSrcset === true;
  var rawSource: string | null = null;
  try {
    rawSource = node.getAttribute('src');
  } catch (error) {
    rawSource = null;
  }
  var cspStack: unknown = null;
  try {
    cspStack = new Error().stack;
  } catch (error) {
    cspStack = null;
  }
  IMAGE_CURRENT_SRC.set(node, source);
  // A source set on a detached element waits one microtask, so a script can
  // set `loading=lazy` or attach listeners before the request starts.
  if (node.isConnected !== true && retried !== true) {
    node.__zipCSPPendingStack = cspStack;
    if (!IMAGE_PENDING.has(node)) {
      IMAGE_PENDING.add(node);
      var pendingDocument = node.ownerDocument;
      var pendingEpoch =
        pendingDocument && typeof pendingDocument.__zipLoadEpoch === 'number'
          ? pendingDocument.__zipLoadEpoch
          : 0;
      void Promise.resolve().then(function () {
        IMAGE_PENDING.delete(node);
        var owner = (node.ownerDocument || globalThis.document) as ConnDocument;
        var epoch = owner && typeof owner.__zipLoadEpoch === 'number' ? owner.__zipLoadEpoch : 0;
        if (owner !== pendingDocument || epoch !== pendingEpoch) return;
        startImageLoad(node, true);
      });
    }
    return;
  }
  var url = source;
  try {
    var document = (node.ownerDocument || globalThis.document) as ConnDocument;
    var base: string | null | undefined =
      document === null || document === undefined ? undefined : document.baseURI;
    if (typeof base !== 'string' || base === '') {
      base = globalThis.location && globalThis.location.href;
    }
    if (typeof URL === 'function' && typeof base === 'string' && base !== '') {
      url = new URL(source, base).href;
    }
  } catch (error) {}
  var existing = IMAGE_STATE.get(node);
  if (existing !== undefined && existing.url === url) {
    return;
  }
  if (lazyImageDeferred(node)) {
    return;
  }
  var document = (node.ownerDocument || globalThis.document) as ConnDocument;
  var fetchUrl = url;
  var srcsetBlocked = false;
  if (fromSrcset && typeof zipHost.__zipMixedContentURL === 'function') {
    var mixedSrcset = zipHost.__zipMixedContentURL(url, 'image-srcset', document) as string | null;
    if (mixedSrcset === null) {
      srcsetBlocked = true;
    } else {
      fetchUrl = mixedSrcset;
    }
  } else if (
    /^http:\/\//i.test(url) &&
    document &&
    document.__zipUpgradeInsecureRequests === true
  ) {
    fetchUrl = 'https://' + url.slice(7);
  } else if (
    /^http:\/\//i.test(url) &&
    document &&
    typeof document.querySelectorAll === 'function'
  ) {
    var upgradeMetas = document.querySelectorAll('meta');
    for (var upgradeIndex = 0; upgradeIndex < upgradeMetas.length; upgradeIndex++) {
      var upgradeMeta = upgradeMetas[upgradeIndex]!;
      var upgradeEquiv = upgradeMeta.getAttribute('http-equiv');
      if (
        upgradeEquiv === null ||
        String(upgradeEquiv).trim().toLowerCase() !== 'content-security-policy'
      )
        continue;
      var upgradeContent = upgradeMeta.getAttribute('content');
      if (
        upgradeContent !== null &&
        /(^|;|\s)upgrade-insecure-requests(;|\s|$)/i.test(String(upgradeContent))
      ) {
        fetchUrl = 'https://' + url.slice(7);
        break;
      }
    }
  }
  var epoch = document && typeof document.__zipLoadEpoch === 'number' ? document.__zipLoadEpoch : 0;
  var state = {
    url: url,
    complete: false,
    document: document as ConnDocument | null | undefined,
    epoch: epoch,
  };
  IMAGE_STATE.set(node, state);
  function current(): boolean {
    if (IMAGE_STATE.get(node) !== state) return false;
    var owner = (node.ownerDocument || globalThis.document) as ConnDocument;
    if (state.document !== null && state.document !== undefined && owner !== state.document)
      return false;
    var now = owner && typeof owner.__zipLoadEpoch === 'number' ? owner.__zipLoadEpoch : 0;
    return now === state.epoch;
  }
  if (srcsetBlocked) {
    state.complete = true;
    if (current()) fireImageEvent(node, 'error');
    return;
  }
  if (node.__zipCSPPendingStack) {
    cspStack = node.__zipCSPPendingStack;
    delete node.__zipCSPPendingStack;
  }
  if (
    typeof zipHost.__zipCSPAllowFetch === 'function' &&
    zipHost.__zipCSPAllowFetch(document, 'img-src', url, {
      element: node,
      stack: cspStack,
    }) === false
  ) {
    state.complete = true;
    if (current()) fireImageEvent(node, 'error');
    return;
  }
  if (typeof globalThis.fetch !== 'function') {
    state.complete = true;
    if (current()) fireImageEvent(node, 'error');
    return;
  }
  // A detached image also delays the window load event, like one in the
  // document. The harness reads `pendingImageLoads` while it waits.
  var detachedPending = node.isConnected !== true;
  function adjustPendingImageLoads(delta: number): void {
    var root = windowState(globalThis);
    var count = root['pendingImageLoads'];
    var current = typeof count === 'number' ? count : 0;
    root['pendingImageLoads'] = Math.max(0, current + delta);
  }
  if (detachedPending) adjustPendingImageLoads(1);
  var released = false;
  function releasePending(): void {
    if (released) return;
    released = true;
    if (detachedPending) adjustPendingImageLoads(-1);
  }
  try {
    var fetcher: (target: string, init: unknown) => Promise<Response> =
      typeof zipHost.__zipFetchImage === 'function'
        ? function (target, init) {
            return zipHost.__zipFetchImage(target, init, node, cspStack) as Promise<Response>;
          }
        : typeof windowState(globalThis)['fetchReadable'] === 'function'
          ? (windowState(globalThis)['fetchReadable'] as unknown as (
              target: string,
              init: unknown,
            ) => Promise<Response>)
          : (globalThis.fetch as unknown as (target: string, init: unknown) => Promise<Response>);
    var finished = fetcher(fetchUrl, corsRequestInit(node)).then(
      function (response: Response): void | Promise<void> {
        if (!current()) return;
        var loaded = response && (response.ok || response.type === 'opaque');
        if (!loaded) {
          state.complete = true;
          fireImageEvent(node, 'error');
          return;
        }
        if (typeof response.arrayBuffer === 'function') {
          return response.arrayBuffer().then(
            function (buffer: ArrayBuffer) {
              if (!current()) return;
              state.complete = true;
              try {
                var bytes = new Uint8Array(buffer);
                var map = loadedImageMap();
                map[source] = bytes;
                map[url] = bytes;
                if (typeof rawSource === 'string' && rawSource !== '') map[rawSource] = bytes;
              } catch (error) {}
              fireImageEvent(node, 'load');
            },
            function () {
              if (!current()) return;
              state.complete = true;
              fireImageEvent(node, 'error');
            },
          );
        }
        state.complete = true;
        fireImageEvent(node, 'load');
      },
      function () {
        if (!current()) return;
        state.complete = true;
        fireImageEvent(node, 'error');
      },
    );
    finished.then(releasePending, releasePending);
  } catch (error) {
    releasePending();
    state.complete = true;
    if (current()) fireImageEvent(node, 'error');
  }
}

export function installImageBridges(): void {
  (
    zipHost as unknown as { __zipImageSourceChanged: (node: ConnNode) => void }
  ).__zipImageSourceChanged = function (node: ConnNode) {
    startImageLoad(node);
  };
  (
    zipHost as unknown as { __zipUseSourceChanged: (node: ConnNode) => void }
  ).__zipUseSourceChanged = function (node: ConnNode) {
    startUseLoad(node);
  };
  (zipHost as unknown as { __zipImageResume: (node: ConnNode) => void }).__zipImageResume =
    function (node: ConnNode) {
      startImageLoad(node, true, true);
    };
  (
    zipHost as unknown as {
      __zipImageStoredCurrentSrc: (node: object) => string | null | undefined;
    }
  ).__zipImageStoredCurrentSrc = function (node: object) {
    return IMAGE_CURRENT_SRC.has(node) ? IMAGE_CURRENT_SRC.get(node) : null;
  };
  (zipHost as unknown as { __zipImageReload: (node: ConnNode) => void }).__zipImageReload =
    function (node: ConnNode) {
      startImageLoad(node);
    };
  (
    windowState(globalThis) as unknown as {
      imageComplete: (node: ZipImageNode | null) => boolean;
    }
  ).imageComplete = function (node: ZipImageNode | null) {
    if (node === null || typeof node !== 'object' || node.localName !== 'img') {
      return true;
    }
    var src = node.getAttribute('src');
    var srcset = node.getAttribute('srcset');
    var hasSrc = src !== null && String(src).trim() !== '';
    var hasSrcset = srcset !== null && String(srcset).trim() !== '';
    if (!hasSrc && !hasSrcset) return true;
    var state = IMAGE_STATE.get(node);
    return state === undefined ? false : state.complete === true;
  };
  (
    zipHost as unknown as {
      __zipImageConnected: (nodes: ArrayLike<ZipImageNode> | null | undefined) => void;
    }
  ).__zipImageConnected = function (nodes: ArrayLike<ZipImageNode> | null | undefined) {
    if (nodes === null || nodes === undefined) return;
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index], function (child) {
        if (
          child.nodeType === 1 &&
          (child.localName === 'img' || (child.localName === 'image' && child.namespaceURI === SVG))
        ) {
          startImageLoad(child);
        }
        if (child.nodeType === 1 && child.localName === 'use' && child.namespaceURI === SVG) {
          startUseLoad(child);
        }
        if (
          child.nodeType === 1 &&
          child.localName === 'track' &&
          typeof zipHost.__zipStartTrackLoad === 'function'
        ) {
          zipHost.__zipStartTrackLoad(child);
        }
      });
    }
  };
  (
    zipHost as unknown as {
      __zipDocumentConnected: (document_: ConnDocument | null | undefined) => void;
    }
  ).__zipDocumentConnected = function (document_: ConnDocument | null | undefined) {
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_.querySelectorAll !== 'function'
    ) {
      return;
    }
    if (typeof zipHost.__zipDetailsParse === 'function') {
      zipHost.__zipDetailsParse(document_);
    }
    var nodes: ArrayLike<ConnNode>;
    try {
      nodes = document_.querySelectorAll(
        'iframe,frame,object,embed',
      ) as unknown as ArrayLike<ConnNode>;
    } catch (error) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      var child = nodes[index]!;
      if (child.nodeType !== 1) continue;
      var name = child.localName;
      var styleValue =
        typeof child.getAttribute === 'function' ? child.getAttribute('style') : null;
      if (
        styleValue !== null &&
        styleValue !== undefined &&
        typeof zipHost.__zipStyleAttributeSet === 'function' &&
        child.__zipCSPBlockedStyleAttr !== String(styleValue) &&
        child.__zipCSSOMStyleAttr !== String(styleValue)
      ) {
        zipHost.__zipStyleAttributeSet(child, 'style', String(styleValue));
      }
      if (name === 'style') {
        if (typeof zipHost.__zipProcessStyle === 'function') {
          zipHost.__zipProcessStyle(child);
        }
      } else if (name === 'link') {
        if (typeof zipHost.__zipProcessLink === 'function') {
          zipHost.__zipProcessLink(child);
        }
      } else if (name === 'iframe' || name === 'frame' || name === 'object' || name === 'embed') {
        if (typeof zipHost.__zipFrameInsert === 'function') {
          zipHost.__zipFrameInsert(child);
        }
      } else {
        if (
          (name === 'audio' || name === 'video') &&
          typeof zipHost.__zipStartMediaLoad === 'function'
        ) {
          zipHost.__zipStartMediaLoad(child);
        }
        startImageLoad(child);
      }
    }
  };
  // `document.open` replaces the document contents and cancels its pending
  // image requests, so a request started before the call fires no event.
  (
    zipHost as unknown as {
      __zipDocumentOpened: (document: (Document & { __zipLoadEpoch?: number }) | null) => void;
    }
  ).__zipDocumentOpened = function (document: (Document & { __zipLoadEpoch?: number }) | null) {
    if (document !== null && typeof document === 'object') {
      var epoch = document.__zipLoadEpoch;
      document.__zipLoadEpoch = (typeof epoch === 'number' ? epoch : 0) + 1;
    }
  };

  // `moveBefore` moves a node without the insertion steps of `insertBefore`,
  // so the host sets this flag around the tree writes of a move.
}
