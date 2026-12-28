import { host as zipHost } from 'zip:host';
import { windowState } from '../../../../shared/window-state';
import { ensureSmilLazy } from '../../../../shared/smil-lazy';
import {
  COMPUTED,
  LINK_SHEETS,
  SHEETS,
  LINK_STATE,
  PI_SHEETS,
  PREFETCH_STARTED,
  RULE_DECL_RULES,
  S,
} from './state';
import {
  dashedName,
  declarationElement,
  find,
  isName,
  parse,
  put,
  serialize,
  toUnsignedLong,
  cssTrim,
} from './properties';
import {
  CSSStyleSheet,
  isAlternateLink,
  isStylesheetLink,
  linkCssText,
  makeSheet,
  relTokens,
  setDefaultStyleTitle,
} from './stylesheets';
import { ruleState } from './cssom-state';
import { expandPageMargin, preparePageSizeDescriptor } from './page';
import {
  cssPageInfo,
  cssResolve,
  dispatchLinkEvent,
  dispatchLinkLoad,
  decodeXmlEntities,
  dispatchStyleEvent,
  loadCssSheet,
  loadCssSheetSync,
  triggerCssText,
  triggerStyleAttribute,
} from './sheet-loading';
import type { StyleElement, StyleProcessingInstruction } from './sheet-loading';
import { documentHasAnimations, previousAttributeSet, previousAttributeSetNS } from './trees';
import { commit, computedFallbackValue, itemsOf, listingItemsOf } from './computed-items';
import {
  CSSStyleDeclaration,
  accessor,
  assignDeclaration,
  markerFromItems,
  method,
  normalizeDeclarationValue,
} from './declaration';
import { canonicalProperty, isShorthand, shorthandFromValues } from './shorthands';

export function installPart2(): void {
  (
    zipHost as unknown as {
      __zipSetDefaultStyleTitle?: (document_: object, title: string) => void;
    }
  ).__zipSetDefaultStyleTitle = function (document_: object, title: string) {
    setDefaultStyleTitle(document_, title);
  };
  // The MIME type of a `data:` stylesheet address, or `text/plain` when the
  // header names no valid media type.
  function linkDataMimeEssence(href: string): string {
    var comma = href.indexOf(',');
    var header = comma === -1 ? href.slice(5) : href.slice(5, comma);
    var semicolon = header.indexOf(';');
    if (semicolon !== -1) header = header.slice(0, semicolon);
    var essence = header.trim().toLowerCase();
    if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(essence)) return 'text/plain';
    return essence;
  }
  // A non-CSS stylesheet applies in quirks mode only when it is same-origin.
  function dataSheetAllowed(link: StyleElement, href: string, page: string): boolean {
    var essence = linkDataMimeEssence(href);
    if (essence === 'text/css') return true;
    var owner = link.ownerDocument;
    if (owner === null || owner === undefined || owner.compatMode !== 'BackCompat') return false;
    var pageOrigin = '';
    var sheetOrigin = '';
    try {
      pageOrigin = new globalThis.URL(page).origin;
    } catch (error) {}
    try {
      sheetOrigin = new globalThis.URL(href).origin;
    } catch (error) {}
    return pageOrigin !== '' && pageOrigin !== 'null' && pageOrigin === sheetOrigin;
  }
  zipHost.__zipProcessLink = function (link: StyleElement) {
    if (
      link === null ||
      typeof link !== 'object' ||
      link.nodeType !== 1 ||
      link.localName !== 'link' ||
      link.isConnected !== true
    ) {
      return;
    }
    if (isStylesheetLink(link) && isAlternateLink(link)) {
      var alternateTitle = link.getAttribute('title');
      if (
        alternateTitle === null ||
        alternateTitle === undefined ||
        String(alternateTitle).trim() === ''
      ) {
        return;
      }
    }
    if (!isStylesheetLink(link)) {
      var rel = relTokens(link);
      if (rel.indexOf('prefetch') !== -1) {
        var prefetchOwner = link.ownerDocument;
        if (
          prefetchOwner === null ||
          prefetchOwner === undefined ||
          prefetchOwner.defaultView === null ||
          prefetchOwner.defaultView === undefined
        ) {
          return;
        }
        if (PREFETCH_STARTED.has(link)) {
          return;
        }
        PREFETCH_STARTED.add(link);
        var prefetchHref =
          typeof link.getAttribute === 'function' ? link.getAttribute('href') : null;
        var prefetchInfo = cssPageInfo(link);
        var prefetchUrl =
          prefetchHref === null || prefetchHref === undefined
            ? ''
            : cssResolve(prefetchHref, prefetchInfo.base);
        if (prefetchUrl === null || prefetchUrl === '' || typeof globalThis.fetch !== 'function') {
          void Promise.resolve().then(function () {
            dispatchLinkEvent(link, 'error');
          });
          return;
        }
        Promise.resolve()
          .then(function () {
            return globalThis.fetch(prefetchUrl as string, {
              method: 'GET',
              mode: 'no-cors',
              credentials: 'omit',
            });
          })
          .then(
            function () {
              dispatchLinkEvent(link, 'load');
            },
            function () {
              dispatchLinkEvent(link, 'error');
            },
          );
        return;
      }
      if (rel.indexOf('preload') !== -1) {
        var asValue = typeof link.getAttribute === 'function' ? link.getAttribute('as') : null;
        if (asValue !== null && asValue !== undefined) {
          var asName = String(asValue).trim().toLowerCase();
          var preloadDirective =
            asName === 'font'
              ? 'font-src'
              : asName === 'image'
                ? 'img-src'
                : asName === 'script'
                  ? 'script-src'
                  : asName === 'style'
                    ? 'style-src'
                    : asName === 'audio' || asName === 'video' || asName === 'track'
                      ? 'media-src'
                      : asName === 'document' || asName === 'iframe'
                        ? 'frame-src'
                        : asName === 'fetch'
                          ? 'connect-src'
                          : asName === 'manifest'
                            ? 'manifest-src'
                            : 'default-src';
          var preloadOwner = link.ownerDocument;
          var preloadInfo = cssPageInfo(link);
          var preloadHref =
            typeof link.getAttribute === 'function' ? link.getAttribute('href') : null;
          var preloadUrl =
            preloadHref === null || preloadHref === undefined
              ? ''
              : cssResolve(preloadHref, preloadInfo.base);
          var preloadAllowed = true;
          if (
            preloadUrl !== null &&
            preloadUrl !== '' &&
            preloadOwner !== null &&
            preloadOwner !== undefined &&
            typeof zipHost.__zipCSPAllowFetch === 'function'
          ) {
            preloadAllowed =
              zipHost.__zipCSPAllowFetch(preloadOwner, preloadDirective, preloadUrl, {
                element: link,
                effective: preloadDirective,
              }) !== false;
          }
          if (
            preloadAllowed &&
            preloadUrl !== null &&
            preloadUrl !== '' &&
            typeof globalThis.fetch === 'function'
          ) {
            // The preload request follows the same cross-origin rules as the
            // request of the resource it names, so a blocked one fails here.
            try {
              void globalThis.fetch(preloadUrl, { mode: 'no-cors', credentials: 'omit' }).then(
                function () {
                  dispatchLinkEvent(link, 'load');
                },
                function () {
                  dispatchLinkEvent(link, 'error');
                },
              );
            } catch (error) {
              void Promise.resolve().then(function () {
                dispatchLinkEvent(link, 'error');
              });
            }
            return;
          }
          void Promise.resolve().then(function () {
            dispatchLinkEvent(link, preloadAllowed ? 'load' : 'error');
          });
        }
      }
      return;
    }
    var owner = link.ownerDocument;
    if (
      owner === null ||
      owner === undefined ||
      owner.defaultView === null ||
      owner.defaultView === undefined
    ) {
      return;
    }
    if (LINK_STATE.has(link)) {
      return;
    }
    var state: { scheduled: boolean; sheet: CSSStyleSheet | null; done: boolean } = {
      scheduled: true,
      sheet: null,
      done: false,
    };
    LINK_STATE.set(link, state);
    var info = cssPageInfo(link);
    var href = typeof link.getAttribute === 'function' ? link.getAttribute('href') : null;
    var url = href === null || href === undefined ? '' : cssResolve(href, info.base);
    if (url === null) url = '';
    var policy = info.policy;
    if (typeof zipHost.__zipReferrerPolicyOf === 'function') {
      var own = zipHost.__zipReferrerPolicyOf(link);
      if (typeof own === 'string' && own !== '') policy = own;
    }
    if (
      url !== '' &&
      typeof zipHost.__zipCSPAllowStyle === 'function' &&
      zipHost.__zipCSPAllowStyle(link, url, null) === false
    ) {
      state.done = true;
      var emptySheet = makeSheet('');
      state.sheet = emptySheet;
      LINK_SHEETS.set(link, emptySheet);
      var linkedState = SHEETS.get(emptySheet);
      if (linkedState !== undefined) {
        linkedState.ownerNode = link;
        linkedState.href = link.getAttribute('href') || null;
        linkedState.title = link.getAttribute('title') || '';
        linkedState.mediaValue = link.getAttribute('media') || 'all';
      }
      S.LINK_EPOCH += 1;
      try {
        var denied = new Event('error');
        if (typeof link.dispatchEvent === 'function') link.dispatchEvent(denied);
      } catch (error) {}
      return;
    }
    var finish = function (text: unknown, finalUrl: string, sheetPolicy: string) {
      if (state.done) return;
      state.done = true;
      if (link.isConnected !== true) return;
      var sheet = makeSheet(text);
      state.sheet = sheet;
      LINK_SHEETS.set(link, sheet);
      var linkedState = SHEETS.get(sheet);
      if (linkedState !== undefined) {
        linkedState.ownerNode = link;
        linkedState.href = link.getAttribute('href') || null;
        linkedState.title = link.getAttribute('title') || '';
        linkedState.mediaValue = link.getAttribute('media') || 'all';
      }
      S.LINK_EPOCH += 1;
      void triggerCssText(text, finalUrl, finalUrl, sheetPolicy, 0).then(function () {
        if (link.isConnected === true) dispatchLinkLoad(link);
      });
    };
    if (
      url === '' ||
      (href !== null && String(href).trim().slice(0, 5).toLowerCase() === 'data:')
    ) {
      var isDataUrl = href !== null && String(href).trim().slice(0, 5).toLowerCase() === 'data:';
      if (isDataUrl && !dataSheetAllowed(link, String(href).trim(), info.page)) {
        state.done = true;
        var blockedSheet = makeSheet('');
        state.sheet = blockedSheet;
        LINK_SHEETS.set(link, blockedSheet);
        S.LINK_EPOCH += 1;
        try {
          var dataBlockedError = new Event('error');
          if (typeof link.dispatchEvent === 'function') link.dispatchEvent(dataBlockedError);
        } catch (error) {}
        return;
      }
      if (link.__zipParserInserted === true) {
        finish(linkCssText(link), info.base, info.policy);
        return;
      }
      void Promise.resolve().then(function () {
        finish(linkCssText(link), info.base, info.policy);
      });
      return;
    }
    var parsingNow =
      typeof zipHost.__zipIsParsing === 'function' && zipHost.__zipIsParsing() === true;
    if (
      (link.__zipParserInserted === true || parsingNow) &&
      typeof zipHost.__zipFetchSync === 'function'
    ) {
      var syncLoaded = loadCssSheetSync(url, info.page, policy, link);
      if (syncLoaded !== null) {
        finish(syncLoaded.text, syncLoaded.url, syncLoaded.policy);
        return;
      }
      state.done = true;
      var syncFailed = makeSheet('');
      state.sheet = syncFailed;
      LINK_SHEETS.set(link, syncFailed);
      var linkedState = SHEETS.get(syncFailed);
      if (linkedState !== undefined) {
        linkedState.ownerNode = link;
        linkedState.href = link.getAttribute('href') || null;
        linkedState.title = link.getAttribute('title') || '';
        linkedState.mediaValue = link.getAttribute('media') || 'all';
      }
      S.LINK_EPOCH += 1;
      try {
        var syncError = new Event('error');
        if (typeof link.dispatchEvent === 'function') link.dispatchEvent(syncError);
      } catch (error) {}
      return;
    }
    void loadCssSheet(url, info.page, policy, link).then(function (loaded) {
      if (loaded !== null) {
        finish(loaded.text, loaded.url, loaded.policy);
        return;
      }
      if (state.done) return;
      state.done = true;
      var failedSheet = makeSheet('');
      state.sheet = failedSheet;
      LINK_SHEETS.set(link, failedSheet);
      var linkedState = SHEETS.get(failedSheet);
      if (linkedState !== undefined) {
        linkedState.ownerNode = link;
        linkedState.href = link.getAttribute('href') || null;
        linkedState.title = link.getAttribute('title') || '';
        linkedState.mediaValue = link.getAttribute('media') || 'all';
      }
      S.LINK_EPOCH += 1;
      try {
        var failure = new Event('error');
        if (typeof link.dispatchEvent === 'function') link.dispatchEvent(failure);
      } catch (error) {}
    });
  } as unknown as (...args: unknown[]) => unknown;

  zipHost.__zipTriggerInlineStyle = function (element: StyleElement, text: string) {
    if (element === null || typeof element !== 'object') return;
    var info = cssPageInfo(element);
    void triggerCssText(String(text), info.base, info.page, info.policy, 0);
  } as unknown as (...args: unknown[]) => unknown;

  var STYLE_PROCESSED = new WeakMap<object, string>();
  function styleImportUrls(text: string, base: string): string[] {
    var urls: string[] = [];
    var pattern =
      /@import\s+(?:url\(\s*(?:'([^']*)'|"([^"]*)"|([^)\s]*))\s*\)|'([^']*)'|"([^"]*)")/gi;
    var match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      var raw = match[1] || match[2] || match[3] || match[4] || match[5] || '';
      var resolved = cssResolve(raw, base);
      if (resolved !== null) urls.push(resolved);
    }
    return urls;
  }
  function deliverStyleOutcome(element: StyleElement, failed: boolean): void {
    var type = failed ? 'error' : 'load';
    var fire = function () {
      if (element.isConnected === true) dispatchStyleEvent(element, type);
    };
    var isParsing = (zipHost as unknown as { __zipIsParsing?: () => boolean }).__zipIsParsing;
    if (typeof isParsing === 'function' && isParsing() === true) {
      var parseState = windowState(globalThis);
      var pending = parseState['__zipDeferredStyleEvents'];
      if (!Array.isArray(pending)) {
        pending = [];
        parseState['__zipDeferredStyleEvents'] = pending;
      }
      (pending as Array<() => void>).push(fire);
      return;
    }
    setTimeout(fire, 0);
  }
  (zipHost as unknown as { __zipFlushStyleLoads?: () => void }).__zipFlushStyleLoads = function () {
    var parseState = windowState(globalThis);
    var pending = parseState['__zipDeferredStyleEvents'];
    if (!Array.isArray(pending)) return;
    var list = (pending as Array<() => void>).splice(0);
    for (var index = 0; index < list.length; index++) list[index]!();
  };
  zipHost.__zipProcessStyle = function (element: StyleElement) {
    if (
      element === null ||
      typeof element !== 'object' ||
      element.nodeType !== 1 ||
      element.localName !== 'style' ||
      element.isConnected !== true
    ) {
      return;
    }
    var text = typeof element.textContent === 'string' ? element.textContent : '';
    if (STYLE_PROCESSED.get(element) === text) return;
    STYLE_PROCESSED.set(element, text);
    if (
      typeof zipHost.__zipCSPAllowStyle === 'function' &&
      element.__zipCSPInlineChecked !== text
    ) {
      element.__zipCSPInlineChecked = text;
      if (zipHost.__zipCSPAllowStyle(element, null, text) === false) {
        element.__zipCSPBlockedStyle = true;
        setTimeout(function () {
          dispatchStyleEvent(element, 'error');
        }, 0);
        return;
      }
      element.__zipCSPBlockedStyle = false;
    }
    if (element.__zipCSPBlockedStyle === true) {
      setTimeout(function () {
        dispatchStyleEvent(element, 'error');
      }, 0);
      return;
    }
    zipHost.__zipTriggerInlineStyle(element, text);
    var info = cssPageInfo(element);
    var imports = styleImportUrls(text, info.base);
    if (imports.length === 0) {
      deliverStyleOutcome(element, false);
      return;
    }
    void Promise.all(
      imports.map(function (url) {
        return loadCssSheet(url, info.page, info.policy).then(
          function (sheet) {
            return sheet !== null;
          },
          function () {
            return false;
          },
        );
      }),
    ).then(function (results) {
      if (element.isConnected !== true) return;
      var failed = false;
      for (var index = 0; index < results.length; index++) {
        if (results[index] !== true) failed = true;
      }
      dispatchStyleEvent(element, failed ? 'error' : 'load');
    });
  } as unknown as (...args: unknown[]) => unknown;

  zipHost.__zipProcessStylesheetPI = function (node: StyleProcessingInstruction) {
    if (
      node === null ||
      typeof node !== 'object' ||
      node.nodeType !== 7 ||
      node.target !== 'xml-stylesheet'
    ) {
      return;
    }
    var data =
      node.nodeValue === null || node.nodeValue === undefined ? '' : String(node.nodeValue);
    var hrefMatch = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/i.exec(data);
    if (hrefMatch === null) return;
    var href = decodeXmlEntities(
      hrefMatch[1] !== undefined
        ? hrefMatch[1]
        : hrefMatch[2] !== undefined
          ? hrefMatch[2]
          : hrefMatch[3],
    );
    var info = cssPageInfo(node.ownerDocument || globalThis.document);
    var url = cssResolve(href, info.base);
    if (url === null) return;
    var charsetMatch = /charset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s;]+))/i.exec(data);
    var piCharset =
      charsetMatch === null
        ? ''
        : charsetMatch[1] !== undefined
          ? charsetMatch[1]
          : charsetMatch[2] !== undefined
            ? charsetMatch[2]
            : charsetMatch[3] || '';
    var ownerDocument = node.ownerDocument || globalThis.document;
    function installPiSheet(text: string, sheetUrl: string): void {
      var sheet = makeSheet(text);
      var sheetState = SHEETS.get(sheet);
      if (sheetState !== undefined) {
        sheetState.ownerNode = node;
        sheetState.href = sheetUrl;
      }
      var entries = PI_SHEETS.get(ownerDocument);
      if (entries === undefined) {
        entries = [];
        PI_SHEETS.set(ownerDocument, entries);
      }
      var replaced = false;
      for (var entryIndex = 0; entryIndex < entries.length; entryIndex++) {
        if (entries[entryIndex].node === node) {
          entries[entryIndex].sheet = sheet;
          entries[entryIndex].text = text;
          entries[entryIndex].href = sheetUrl;
          replaced = true;
          break;
        }
      }
      if (!replaced) entries.push({ node: node, sheet: sheet, text: text, href: sheetUrl });
      S.CSSOM_EPOCH += 1;
    }
    var parsingNow =
      typeof zipHost.__zipIsParsing === 'function' &&
      (zipHost.__zipIsParsing as () => boolean)() === true;
    if (parsingNow && typeof zipHost.__zipFetchSync === 'function') {
      var syncLoaded = loadCssSheetSync(
        url,
        info.page,
        info.policy,
        undefined,
        piCharset,
        ownerDocument,
      );
      if (syncLoaded !== null) {
        installPiSheet(syncLoaded.text, syncLoaded.url);
        void triggerCssText(syncLoaded.text, syncLoaded.url, syncLoaded.url, syncLoaded.policy, 0);
        return;
      }
    }
    void loadCssSheet(url, info.page, info.policy, undefined, piCharset, ownerDocument).then(
      function (loaded) {
        if (loaded === null) return;
        installPiSheet(loaded.text, loaded.url);
        void triggerCssText(loaded.text, loaded.url, loaded.url, loaded.policy, 0);
      },
    );
  } as unknown as (...args: unknown[]) => unknown;

  windowState(globalThis)['processDocumentStylesheets'] = function (document_: unknown) {
    if (document_ === null || document_ === undefined || typeof document_ !== 'object') {
      return;
    }
    function walk(node: Node): void {
      if (node === null || node === undefined || typeof node !== 'object') {
        return;
      }
      if (node.nodeType === 7) {
        zipHost.__zipProcessStylesheetPI(node);
        return;
      }
      if (node.nodeType === 1) {
        if ((node as Element).localName === 'style') {
          zipHost.__zipProcessStyle(node);
        } else if ((node as Element).localName === 'link' && isStylesheetLink(node as Element)) {
          zipHost.__zipProcessLink(node);
        }
      }
      for (
        var child = node.firstChild;
        child !== null && child !== undefined;
        child = child.nextSibling
      ) {
        walk(child);
      }
    }
    walk(document_ as Node);
  };

  function isSmilElement(element: Element | null | undefined): boolean {
    if (element === null || element === undefined || typeof element !== 'object') return false;
    if ((element as { nodeType?: unknown }).nodeType !== 1) return false;
    var name = element.localName;
    return (
      name === 'animate' ||
      name === 'set' ||
      name === 'animateMotion' ||
      name === 'animateTransform' ||
      name === 'animateColor'
    );
  }

  (zipHost as unknown as { __zipDocumentHasAnimations: unknown }).__zipDocumentHasAnimations =
    documentHasAnimations;
  zipHost.__zipStyleAttributeSet = triggerStyleAttribute as unknown as (
    ...args: unknown[]
  ) => unknown;
  if (typeof previousAttributeSet === 'function') {
    zipHost.__zipAttributeSet = function (element, name, value) {
      if (isSmilElement(element as Element | null | undefined)) ensureSmilLazy();
      var result = previousAttributeSet.apply(this, arguments as unknown as unknown[]);
      try {
        triggerStyleAttribute(element as Element | null | undefined, name, value);
      } catch (error) {}
      return result;
    };
  }
  if (typeof previousAttributeSetNS === 'function') {
    zipHost.__zipAttributeSetNS = function (element, namespace, prefix, localName, value) {
      if (isSmilElement(element as Element | null | undefined)) ensureSmilLazy();
      var result = previousAttributeSetNS.apply(this, arguments as unknown as unknown[]);
      try {
        triggerStyleAttribute(element as Element | null | undefined, localName, value);
      } catch (error) {}
      return result;
    };
  }

  Object.defineProperty(CSSStyleDeclaration.prototype, Symbol.toStringTag, {
    value: 'CSSStyleDeclaration',
    configurable: true,
  });

  accessor(
    'cssText',
    function () {
      return serialize(itemsOf(this));
    },
    function (text) {
      var element = declarationElement(this);
      if (COMPUTED.has(this)) return;
      var parsed = parse(String(text));
      var next: ReturnType<typeof parse> = [];
      for (var parsedIndex = 0; parsedIndex < parsed.length; parsedIndex++) {
        var parsedItem = parsed[parsedIndex]!;
        assignDeclaration(next, parsedItem.name, parsedItem.value, parsedItem.important, element);
      }
      commit(this, next);
    },
  );
  accessor('length', function () {
    return listingItemsOf(this).length;
  });
  accessor('parentRule', function () {
    declarationElement(this);
    var owner = RULE_DECL_RULES.get(this);
    return owner === undefined ? null : owner;
  });
  accessor(
    'overlay',
    function () {
      return this.getPropertyValue('overlay');
    },
    function (value) {
      this.setProperty('overlay', value as string | null);
    },
  );

  // The standard returns the property name here, not the serialized
  // declaration, and the empty string when the index is out of range.
  method('item', function (index) {
    var items = listingItemsOf(this);
    var position = toUnsignedLong(index);
    return position >= items.length ? '' : items[position]!.name;
  });

  method('getPropertyValue', function (name) {
    var items = itemsOf(this);
    var key = String(name);
    if (!key.startsWith('--')) {
      if (/[A-Z]/.test(key)) key = dashedName(key);
      key = canonicalProperty(key.toLowerCase());
    }
    if (isShorthand(key)) {
      var pendingPosition = find(items, key);
      if (pendingPosition !== -1) return items[pendingPosition]!.value;
      if (COMPUTED.has(this)) {
        var shorthandElement = declarationElement(this);
        var pseudoKey = COMPUTED.get(this);
        if (pseudoKey !== undefined && pseudoKey !== '') {
          if (key === 'list-style' && pseudoKey === '::marker') {
            return 'outside none disc';
          }
          var pseudoShorthand = shorthandFromValues(
            key,
            function (longhand) {
              var position = find(items, longhand);
              return position === -1 ? '' : items[position]!.value;
            },
            true,
          );
          if (pseudoShorthand !== '') return pseudoShorthand;
        }
        if (
          key === 'font' &&
          shorthandElement !== null &&
          find(items, 'font-size') !== -1 &&
          find(items, 'font-family') !== -1
        ) {
          return shorthandFromValues(
            'font',
            function (longhand) {
              var fontPosition = find(items, longhand);
              return fontPosition === -1 ? '' : items[fontPosition]!.value;
            },
            true,
          );
        }
        if (shorthandElement !== null) return computedFallbackValue(shorthandElement, key);
      }
      return shorthandFromValues(
        key,
        function (longhand) {
          var position = find(items, longhand);
          return position === -1 ? '' : items[position]!.value;
        },
        COMPUTED.has(this),
      );
    }
    var position = find(items, key);
    if (position === -1) {
      if (COMPUTED.has(this)) {
        var computedElement = declarationElement(this);
        if (computedElement !== null) return computedFallbackValue(computedElement, key);
      }
      if (key === 'mask-border-mode') return 'alpha';
      if (key === 'marker') return markerFromItems(items);
      return '';
    }
    return normalizeDeclarationValue(key, items[position]!.value);
  });

  method('getPropertyPriority', function (name) {
    var items = itemsOf(this);
    var rawName = String(name);
    var lookup = rawName.startsWith('--') ? rawName : canonicalProperty(rawName.toLowerCase());
    var position = find(items, lookup);
    return position !== -1 && items[position]!.important ? 'important' : '';
  });

  method('setProperty', function (name, value, priority) {
    var rawProperty = String(name);
    var property = rawProperty.startsWith('--') ? rawProperty : rawProperty.toLowerCase();
    if (!isName(property)) {
      return;
    }
    if (COMPUTED.has(this)) {
      return;
    }
    var element = declarationElement(this);
    var rawText = value === null || value === undefined ? '' : cssTrim(String(value));
    var items = itemsOf(this);
    var wanted = priority === undefined || priority === null ? '' : String(priority);
    var ownerRule = RULE_DECL_RULES.get(this);
    if (property === 'margin' && ownerRule !== undefined) {
      var ownerKind = ruleState(ownerRule).kind;
      if (ownerKind === 'page' || ownerKind === 'margin-rule') {
        if (rawText === '') {
          var marginNames = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'];
          for (var marginIndex = 0; marginIndex < marginNames.length; marginIndex++) {
            var marginPosition = find(items, marginNames[marginIndex]!);
            if (marginPosition !== -1) items.splice(marginPosition, 1);
          }
          commit(this, items);
          return;
        }
        if (wanted !== '' && wanted !== 'important') return;
        var marginTemp = [{ name: 'margin', value: rawText, important: wanted === 'important' }];
        expandPageMargin(marginTemp);
        if (marginTemp.length !== 4) return;
        var replaceNames = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'];
        for (var replaceIndex = 0; replaceIndex < replaceNames.length; replaceIndex++) {
          var replacePosition = find(items, replaceNames[replaceIndex]!);
          if (replacePosition !== -1) items.splice(replacePosition, 1);
        }
        for (var pushIndex = 0; pushIndex < marginTemp.length; pushIndex++) {
          items.push(marginTemp[pushIndex]!);
        }
        commit(this, items);
        return;
      }
    }
    if (property === 'size' && ownerRule !== undefined && ruleState(ownerRule).kind === 'page') {
      var pageSizePosition = find(items, 'size');
      if (rawText === '') {
        if (pageSizePosition !== -1) items.splice(pageSizePosition, 1);
        commit(this, items);
        return;
      }
      if (wanted !== '' && wanted !== 'important') return;
      var pageSizeValue = preparePageSizeDescriptor(rawText);
      if (pageSizeValue === null) return;
      if (pageSizePosition === -1) {
        items.push({ name: 'size', value: pageSizeValue, important: wanted === 'important' });
      } else {
        items[pageSizePosition]!.value = pageSizeValue;
        items[pageSizePosition]!.important = wanted === 'important';
      }
      commit(this, items);
      return;
    }
    if (rawText === '') {
      assignDeclaration(items, property, '', false, element);
      commit(this, items);
      return;
    }
    if (wanted !== '' && wanted !== 'important') {
      return;
    }
    if (!assignDeclaration(items, property, rawText, wanted === 'important', element)) {
      return;
    }
    commit(this, items);
  });
}
