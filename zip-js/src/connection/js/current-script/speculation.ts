import { host as zipHost } from 'zip:host';
import { report } from './report';
import { fireScriptErrorLater, scriptText } from './script-support';
import type { ConnDocument, ConnNode } from './types';

// Speculation rules: `<script type="speculationrules">`.
//
// The browser side owns the full preloading lifecycle. This module holds the
// parts a page script can observe: the script type check, the inline JSON
// parse, the error report for invalid JSON, basic list and document rules for
// prefetch, and the `HTMLScriptElement.supports` query.

var RULE_KEYS: Record<string, boolean> = {
  source: true,
  urls: true,
  where: true,
  eagerness: true,
  referrer_policy: true,
  requires: true,
  tag: true,
  target_hint: true,
};

var EAGERNESS: Record<string, boolean> = {
  immediate: true,
  eager: true,
  moderate: true,
  conservative: true,
};

interface DocumentRule {
  where: unknown;
  root: Document | null;
  eagerness: string;
}

interface ListCandidate {
  url: string;
  eagerness: string;
  document: ConnDocument | null;
}

var DOCUMENT_RULES: DocumentRule[] = [];
var LIST_CANDIDATES: ListCandidate[] = [];

// URLs already asked for as a prefetch, by URL without its fragment.
var PREFETCHED: Record<string, boolean> = Object.create(null);

export function speculationScriptType(node: ConnNode): boolean {
  var type = node.getAttribute('type');
  if (type === null || type === undefined) return false;
  var name = String(type)
    .replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '')
    .toLowerCase();
  return name === 'speculationrules';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function wellFormed(value: string): string {
  return value.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    '\uFFFD',
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function patternSource(pattern: string): string {
  var out = '';
  for (var index = 0; index < pattern.length; index++) {
    var ch = pattern.charAt(index);
    if (ch === '\\' && index + 1 < pattern.length) {
      index += 1;
      out += escapeRegExp(pattern.charAt(index));
      continue;
    }
    if (ch === '*') {
      out += '.*';
      continue;
    }
    out += escapeRegExp(ch);
  }
  return '^' + out + '$';
}

function wildcardMatch(pattern: string, value: string): boolean {
  var regex: RegExp;
  try {
    regex = new RegExp(patternSource(wellFormed(pattern)));
  } catch (error) {
    return false;
  }
  if (regex.test(value)) return true;
  try {
    return regex.test(decodeURIComponent(value));
  } catch (error) {
    return false;
  }
}

function matchesUrlPattern(pattern: unknown, target: URL, base: string): boolean {
  if (typeof pattern === 'string') {
    var candidate = pattern;
    if (
      !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate) &&
      candidate.charAt(0) !== '*' &&
      candidate.slice(0, 2) !== '//' &&
      base !== ''
    ) {
      try {
        candidate = new URL(candidate, base).href;
      } catch (error) {}
    }
    return wildcardMatch(candidate, target.href);
  }
  if (!isObject(pattern)) return false;
  var components: Record<string, string> = {
    protocol: target.protocol,
    hostname: target.hostname,
    port: target.port,
    pathname: target.pathname,
    search: target.search,
    hash: target.hash,
    username: target.username,
    password: target.password,
    href: target.href,
  };
  for (var key in pattern) {
    if (!Object.prototype.hasOwnProperty.call(components, key)) return false;
    var value = pattern[key];
    if (typeof value !== 'string') return false;
    if (!wildcardMatch(value, components[key]!)) return false;
  }
  return true;
}

function predicateMatches(
  predicate: unknown,
  link: Element | null,
  url: URL,
  base: string,
): boolean {
  if (predicate === undefined || predicate === null) return true;
  if (!isObject(predicate)) return false;
  for (var key in predicate) {
    if (!Object.prototype.hasOwnProperty.call(predicate, key)) continue;
    var value = predicate[key];
    if (key === 'href_matches') {
      if (!matchesUrlPattern(value, url, base)) return false;
    } else if (key === 'selector_matches') {
      if (typeof value !== 'string' || link === null) return false;
      var document_ = link.ownerDocument;
      var found = false;
      var matchesSelector = function (selector: string): boolean {
        try {
          return (
            document_ !== null &&
            document_ !== undefined &&
            typeof document_.querySelectorAll === 'function' &&
            Array.prototype.indexOf.call(document_.querySelectorAll(selector), link) >= 0
          );
        } catch (error) {
          return false;
        }
      };
      found = matchesSelector(value);
      if (!found && value.indexOf(':scope') >= 0) {
        found = matchesSelector(value.replace(/:scope\b/g, ':root'));
        if (!found) found = matchesSelector(value.replace(/:scope\b/g, 'html'));
      }
      if (!found) return false;
    } else if (key === 'and') {
      if (!Array.isArray(value)) return false;
      for (var index = 0; index < value.length; index++) {
        if (!predicateMatches(value[index], link, url, base)) return false;
      }
    } else if (key === 'or') {
      if (!Array.isArray(value) || value.length === 0) return false;
      var any = false;
      for (var o = 0; o < value.length; o++) {
        if (predicateMatches(value[o], link, url, base)) {
          any = true;
          break;
        }
      }
      if (!any) return false;
    } else if (key === 'not') {
      if (!isObject(value)) return false;
      if (predicateMatches(value, link, url, base)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function potentiallyTrustworthy(url: URL): boolean {
  if (url.protocol === 'https:') return true;
  if (url.protocol !== 'http:') return false;
  var host = url.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function documentUrl(document_: ConnDocument | null): string {
  var page = '';
  try {
    if (document_ !== null && document_ !== undefined && document_.URL) {
      page = String(document_.URL);
    } else if (typeof globalThis.location === 'object' && globalThis.location.href) {
      page = String(globalThis.location.href);
    }
  } catch (error) {}
  return page;
}

function danglingMarkup(text: string): boolean {
  return /[\r\n][\s\S]*</.test(text);
}

function baseMarkupTainted(document_: ConnDocument | null): boolean {
  if (document_ === null || document_ === undefined) return false;
  try {
    if (typeof document_.querySelector !== 'function') return false;
    var base = document_.querySelector('base[href]');
    if (base === null || base === undefined) return false;
    var raw = base.getAttribute('href');
    return raw !== null && raw !== undefined && danglingMarkup(String(raw));
  } catch (error) {
    return false;
  }
}

function withoutFragment(href: string): string {
  var index = href.indexOf('#');
  return index < 0 ? href : href.slice(0, index);
}

function prefetchUrl(url: URL, document_: ConnDocument | null): void {
  if (!potentiallyTrustworthy(url)) return;
  if (url.username !== '' || url.password !== '') return;
  // A fragment of the current document is not a prefetch.
  var hasFragment = url.href.indexOf('#') >= 0;
  var target = withoutFragment(url.href);
  var current = withoutFragment(documentUrl(document_));
  if (hasFragment && current !== '' && target === current) return;
  try {
    if (
      hasFragment &&
      typeof globalThis.location === 'object' &&
      globalThis.location.href &&
      target === withoutFragment(String(globalThis.location.href))
    ) {
      return;
    }
  } catch (error) {}
  if (PREFETCHED[target] === true) return;
  PREFETCHED[target] = true;
  var host = zipHost as unknown as {
    __zipSpeculationPrefetch?: (url: string, page: string, policy: string) => void;
  };
  if (typeof host.__zipSpeculationPrefetch !== 'function') return;
  var page = documentUrl(document_);
  var policy = '';
  try {
    if (
      document_ !== null &&
      document_ !== undefined &&
      typeof (document_ as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy ===
        'string'
    ) {
      policy = String(
        (document_ as unknown as { __zipReferrerPolicy: string }).__zipReferrerPolicy,
      );
    }
  } catch (error) {}
  try {
    host.__zipSpeculationPrefetch(target, page, policy);
  } catch (error) {}
}

function baseUrlOf(document_: ConnDocument | null): string {
  var fallback = '';
  try {
    if (document_ !== null && document_ !== undefined && typeof document_.baseURI === 'string') {
      fallback = document_.baseURI;
    }
    var override = '';
    var globalOverride = (globalThis as unknown as { __zipBaseURLOverride?: unknown })
      .__zipBaseURLOverride;
    if (typeof globalOverride === 'string' && globalOverride !== '') {
      override = globalOverride;
    } else if (
      document_ !== null &&
      document_ !== undefined &&
      typeof (document_ as unknown as { __zipBaseURLOverride?: unknown }).__zipBaseURLOverride ===
        'string'
    ) {
      override = String(
        (document_ as unknown as { __zipBaseURLOverride: string }).__zipBaseURLOverride,
      );
    }
    if (fallback !== '') return override !== '' ? override : fallback;
    var locationHref =
      typeof globalThis.location === 'object' && globalThis.location.href
        ? String(globalThis.location.href)
        : '';
    if (
      document_ !== null &&
      document_ !== undefined &&
      typeof document_.querySelector === 'function'
    ) {
      var baseElement = document_.querySelector('base[href]');
      if (baseElement !== null && baseElement !== undefined) {
        var raw = baseElement.getAttribute('href');
        if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
          var resolveBase = locationHref !== '' ? locationHref : fallback;
          if (resolveBase !== '') {
            return new URL(String(raw), resolveBase).href;
          }
          return String(raw);
        }
      }
    }
    if (locationHref !== '') return locationHref;
  } catch (error) {}
  return fallback;
}

function scanDocumentRule(rule: DocumentRule): void {
  if (rule.eagerness !== 'immediate') return;
  var document_ = rule.root;
  if (document_ === null || document_ === undefined) return;
  var links: ArrayLike<Element>;
  try {
    links = document_.querySelectorAll('a[href], area[href]');
  } catch (error) {
    return;
  }
  var base = baseUrlOf(document_ as unknown as ConnDocument);
  for (var index = 0; index < links.length; index++) {
    checkRuleLink(rule, links[index]!);
  }
  return void base;
}

function displayInDeclaration(text: string): string {
  if (/(?:^|;)\s*content-visibility\s*:\s*hidden\b/i.test(text)) return 'none';
  var match = /(?:^|;)\s*display\s*:\s*([^;!]+)/i.exec(text);
  return match === null ? '' : match[1]!.trim().toLowerCase();
}

function selectorMatchesElement(element: Element, selector: string): boolean {
  var cleaned = selector.trim();
  if (cleaned === '') return false;
  try {
    if (cleaned === '*') return true;
    return typeof element.matches === 'function' && element.matches(cleaned);
  } catch (error) {
    return false;
  }
}

function computedDisplay(element: Element, document_: ConnDocument | null): string {
  try {
    if (typeof element.getAttribute === 'function') {
      var inline = element.getAttribute('style');
      if (inline !== null && inline !== undefined) {
        var inlineDisplay = displayInDeclaration(String(inline));
        if (inlineDisplay !== '') return inlineDisplay;
      }
    }
    if (document_ === null || document_ === undefined) return '';
    if (typeof document_.querySelectorAll !== 'function') return '';
    var styles = document_.querySelectorAll('style');
    var result = '';
    for (var index = 0; index < styles.length; index++) {
      var style = styles[index] as Element;
      var text = String(style.textContent || '');
      var block = /([^{}]+)\{([^{}]*)\}/g;
      var match: RegExpExecArray | null;
      while ((match = block.exec(text)) !== null) {
        var display = displayInDeclaration(match[2]!);
        if (display !== '' && selectorMatchesElement(element, match[1]!)) {
          result = display;
        }
      }
    }
    return result;
  } catch (error) {
    return '';
  }
}

function hasRenderedContent(node: Node | null, document_: ConnDocument | null): boolean {
  if (node === null || node === undefined) return false;
  if (node.nodeType === 3) {
    return String(node.nodeValue || '').trim() !== '';
  }
  if (node.nodeType !== 1) return false;
  var element = node as Element;
  var display = computedDisplay(element, document_);
  if (display === 'none') return false;
  if (display !== 'contents') return true;
  for (var child = element.firstChild; child !== null; child = child.nextSibling) {
    if (hasRenderedContent(child, document_)) return true;
  }
  return false;
}

function hasStyleHints(element: Element): boolean {
  try {
    if (typeof element.hasAttribute !== 'function') return false;
    return (
      element.hasAttribute('hidden') ||
      element.hasAttribute('style') ||
      element.hasAttribute('class')
    );
  } catch (error) {
    return false;
  }
}

function potentiallyRenderable(link: Element, document_: ConnDocument | null): boolean {
  var current: Node | null = link;
  while (current !== null && current !== undefined) {
    if (current.nodeType === 1) {
      var element = current as Element;
      if (
        element.localName === 'details' &&
        (element as unknown as { open?: unknown }).open !== true
      ) {
        var summary: Element | null = null;
        for (var child = element.firstChild; child !== null; child = child.nextSibling) {
          if (child.nodeType === 1 && (child as Element).localName === 'summary') {
            summary = child as Element;
            break;
          }
        }
        if (
          summary === null ||
          (summary !== link && typeof summary.contains === 'function' && !summary.contains(link))
        ) {
          return false;
        }
      }
      if (element === link || hasStyleHints(element)) {
        var display = computedDisplay(element, document_);
        if (display === 'none') return false;
        if (element === link && display === 'contents') {
          return hasRenderedContent(link, document_);
        }
      }
      // A light-DOM child of a shadow host is rendered only when a slot of
      // the shadow tree assigns it.
      var parent = current.parentNode;
      if (parent !== null && parent !== undefined && parent.nodeType === 1) {
        var host = parent as Element & { shadowRoot?: unknown };
        if (host.shadowRoot !== null && host.shadowRoot !== undefined) {
          var assigned = (current as Element & { assignedSlot?: unknown }).assignedSlot;
          if (assigned === null || assigned === undefined) return false;
        }
      }
    }
    current = current.parentNode;
  }
  return true;
}

function rescanDocumentRules(): void {
  for (var index = 0; index < DOCUMENT_RULES.length; index++) {
    scanDocumentRule(DOCUMENT_RULES[index]!);
  }
}

function ensureDocumentObserver(document_: ConnDocument): void {
  var marked = document_ as unknown as { __zipSpeculationObserver?: boolean };
  if (marked.__zipSpeculationObserver === true) return;
  try {
    marked.__zipSpeculationObserver = true;
    var view = (
      document_ as unknown as { defaultView?: { MutationObserver?: typeof MutationObserver } }
    ).defaultView;
    var Ctor =
      view !== undefined && view !== null && typeof view.MutationObserver === 'function'
        ? view.MutationObserver
        : typeof MutationObserver === 'function'
          ? MutationObserver
          : null;
    if (Ctor === null) return;
    var observer = new Ctor(function () {
      rescanDocumentRules();
    });
    observer.observe(document_ as unknown as Node, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  } catch (error) {}
}

function matchRuleLink(rule: DocumentRule, link: Element | null): URL | null {
  if (link === null || link === undefined) return null;
  if (link.isConnected === false) {
    var root: Node | null = null;
    try {
      if (typeof link.getRootNode === 'function') root = link.getRootNode() as Node;
    } catch (error) {}
    var inShadow =
      root !== null &&
      root.nodeType === 11 &&
      (root as unknown as { host?: { isConnected?: boolean } }).host !== undefined &&
      (root as unknown as { host?: { isConnected?: boolean } }).host!.isConnected !== false;
    if (!inShadow) return null;
  }
  if (!potentiallyRenderable(link, link.ownerDocument)) return null;
  var raw: string | null = null;
  try {
    raw = typeof link.getAttribute === 'function' ? link.getAttribute('href') : null;
  } catch (error) {}
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  var document_ = (link.ownerDocument || globalThis.document || null) as ConnDocument | null;
  var base = baseUrlOf(document_);
  // A newline followed by `<` in the raw URL or in the base URL can leak
  // markup when the URL is serialized, so such a link is not prefetched.
  if (danglingMarkup(String(raw)) || danglingMarkup(base)) return null;
  if (baseMarkupTainted(document_) && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(String(raw).trim())) return null;
  var url: URL;
  try {
    url = new URL(String(raw), base);
  } catch (error) {
    return null;
  }
  if (!predicateMatches(rule.where, link, url, base)) return null;
  if (!potentiallyTrustworthy(url)) return null;
  return url;
}

function checkRuleLink(rule: DocumentRule, link: Element | null): void {
  var url = matchRuleLink(rule, link);
  if (url === null) return;
  var document_ = ((link && link.ownerDocument) || globalThis.document || null) as ConnDocument | null;
  prefetchUrl(url, document_);
}

function pointerLink(targetNode: unknown): Element | null {
  var current: unknown = targetNode;
  for (var depth = 0; depth < 32 && current !== null && current !== undefined; depth++) {
    if (typeof current === 'object' && (current as ConnNode).nodeType === 1) {
      var element = current as Element;
      if (element.localName === 'a' || element.localName === 'area') return element;
      current = (current as { parentNode?: unknown }).parentNode;
    } else {
      break;
    }
  }
  return null;
}

function handlePointerTarget(targetNode: unknown, kind: string): void {
  var link = pointerLink(targetNode);
  if (link === null) return;
  var document_ = (link.ownerDocument || globalThis.document || null) as ConnDocument | null;
  var base = baseUrlOf(document_);
  var raw: string | null = null;
  try {
    raw = typeof link.getAttribute === 'function' ? link.getAttribute('href') : null;
  } catch (error) {}
  if (raw === null || raw === undefined || String(raw).trim() === '') return;
  var url: URL;
  try {
    url = new URL(String(raw), base);
  } catch (error) {
    return;
  }
  var href = withoutFragment(url.href);
  for (var index = 0; index < LIST_CANDIDATES.length; index++) {
    var candidate = LIST_CANDIDATES[index]!;
    if (withoutFragment(candidate.url) !== href) continue;
    if (candidate.eagerness === 'conservative' && kind !== 'down') continue;
    prefetchUrl(url, candidate.document);
  }
  for (var ruleIndex = 0; ruleIndex < DOCUMENT_RULES.length; ruleIndex++) {
    var rule = DOCUMENT_RULES[ruleIndex]!;
    if (rule.eagerness === 'immediate') continue;
    if (rule.eagerness === 'conservative' && kind !== 'down') continue;
    var matched = matchRuleLink(rule, link);
    if (matched !== null) prefetchUrl(matched, document_);
  }
}

function ensurePointerListeners(document_: ConnDocument): void {
  var marked = document_ as unknown as { __zipSpeculationPointer?: boolean };
  if (marked.__zipSpeculationPointer === true) return;
  try {
    marked.__zipSpeculationPointer = true;
    var target = document_ as unknown as EventTarget;
    if (typeof target.addEventListener !== 'function') return;
    var hover = function (event: Event): void {
      handlePointerTarget((event as unknown as { target?: unknown }).target, 'hover');
    };
    var down = function (event: Event): void {
      handlePointerTarget((event as unknown as { target?: unknown }).target, 'down');
    };
    target.addEventListener('pointerover', hover, true);
    target.addEventListener('pointermove', hover, true);
    target.addEventListener('pointerdown', down, true);
    // Input that a capturing listener stops still primes a candidate, as the
    // preloading pipeline of a browser is outside the event path.
    var view = (document_ as unknown as { defaultView?: Record<string, unknown> }).defaultView;
    if (view !== null && view !== undefined && typeof view === 'object') {
      view['__zipSpeculationPointer'] = function (targetNode: unknown, kind: string): void {
        handlePointerTarget(targetNode, kind);
      };
    }
  } catch (error) {}
}

export function speculationNodeAdded(node: ConnNode | null | undefined): void {
  if (
    node === null ||
    node === undefined ||
    typeof node !== 'object' ||
    node.nodeType !== 1 ||
    (node.localName !== 'a' && node.localName !== 'area')
  ) {
    return;
  }
  if (DOCUMENT_RULES.length === 0) return;
  for (var index = 0; index < DOCUMENT_RULES.length; index++) {
    checkRuleLink(DOCUMENT_RULES[index]!, node as unknown as Element);
  }
}

export function speculationAttributeChanged(node: ConnNode | null | undefined): void {
  speculationNodeAdded(node);
}

function applyRule(action: string, rule: unknown, root: Document | null): void {
  if (!isObject(rule)) return;
  for (var key in rule) {
    if (!Object.prototype.hasOwnProperty.call(rule, key)) continue;
    if (RULE_KEYS[key] !== true) return;
  }
  var source = rule['source'];
  if (source === undefined) {
    source =
      Object.prototype.hasOwnProperty.call(rule, 'urls') ||
      Object.prototype.hasOwnProperty.call(rule, 'where')
        ? Object.prototype.hasOwnProperty.call(rule, 'urls')
          ? 'list'
          : 'document'
        : 'list';
  }
  if (source !== 'list' && source !== 'document') return;
  var eagerness = rule['eagerness'];
  if (eagerness !== undefined) {
    if (typeof eagerness !== 'string' || EAGERNESS[wellFormed(eagerness)] !== true) return;
  } else {
    eagerness = 'immediate';
  }
  var where = rule['where'];
  if (where !== undefined && where !== null && !isObject(where)) return;
  var document_ = (root || globalThis.document || null) as ConnDocument | null;
  if (source === 'list') {
    var urls = rule['urls'];
    if (!Array.isArray(urls)) return;
    if (action !== 'prefetch') return;
    var base = baseUrlOf(document_);
    for (var index = 0; index < urls.length; index++) {
      var entry = urls[index];
      if (typeof entry !== 'string') continue;
      var url: URL;
      try {
        url = new URL(entry, base);
      } catch (error) {
        continue;
      }
      if (eagerness === 'immediate') {
        prefetchUrl(url, document_);
      } else {
        LIST_CANDIDATES.push({ url: url.href, eagerness: String(eagerness), document: document_ });
        if (document_ !== null) ensurePointerListeners(document_);
      }
    }
    return;
  }
  // Document rules.
  if (action !== 'prefetch') return;
  var document__ = (root || globalThis.document || null) as Document | null;
  if (document__ === null || document__ === undefined) return;
  ensureDocumentObserver(document__ as unknown as ConnDocument);
  if (eagerness !== 'immediate' && document_ !== null) ensurePointerListeners(document_);
  var documentRule: DocumentRule = { where: where, root: document__, eagerness: String(eagerness) };
  DOCUMENT_RULES.push(documentRule);
  scanDocumentRule(documentRule);
}

function processRules(text: string, node: ConnNode, document_: ConnDocument | null): void {
  var view = document_ && document_.defaultView ? (document_.defaultView as unknown) : null;
  var parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    var message =
      error && (error as { message?: unknown }).message !== undefined
        ? String((error as { message?: unknown }).message)
        : String(error);
    report(
      new TypeError('Failed to parse speculation rules: ' + message),
      view as Parameters<typeof report>[1],
    );
    return;
  }
  if (!isObject(parsed)) {
    report(
      new TypeError('Speculation rules must be a JSON object.'),
      view as Parameters<typeof report>[1],
    );
    return;
  }
  var root = (document_ || globalThis.document || null) as Document | null;
  var actions = ['prefetch', 'prerender'];
  for (var a = 0; a < actions.length; a++) {
    var action = actions[a]!;
    if (!Object.prototype.hasOwnProperty.call(parsed, action)) continue;
    var list = (parsed as Record<string, unknown>)[action];
    if (!Array.isArray(list)) continue;
    for (var index = 0; index < list.length; index++) {
      applyRule(action, list[index], root);
    }
  }
}

export function prepareSpeculationRules(node: ConnNode, fromParser?: boolean): void {
  if (node === null || typeof node !== 'object' || node.nodeType !== 1) return;
  if (node.localName !== 'script') return;
  if (zipHost.__zipScriptHasStarted(node) === true) return;
  if (fromParser !== true && node.isConnected !== true) return;
  zipHost.__zipScriptMarkStarted(node);
  var src = node.getAttribute('src');
  if (src !== null && src !== undefined && String(src).trim() !== '') {
    // Speculation rules scripts cannot be external.
    fireScriptErrorLater(node);
    return;
  }
  var document_ = (node.ownerDocument || globalThis.document || null) as ConnDocument | null;
  var text = scriptText(node);
  if (
    typeof zipHost.__zipCSPAllowScript === 'function' &&
    text.trim() !== '' &&
    zipHost.__zipCSPAllowScript(node, null, text) === false
  ) {
    fireScriptErrorLater(node);
    return;
  }
  if (text.trim() === '') return;
  processRules(text, node, document_);
}

export function installSpeculation(): void {
  try {
    (globalThis as unknown as Record<string, unknown>)['__zipSpeculationRescan'] = function () {
      rescanDocumentRules();
    };
  } catch (error) {}
  try {
    var scriptElement = (globalThis as unknown as { HTMLScriptElement?: unknown })
      .HTMLScriptElement;
    if (typeof scriptElement === 'function') {
      var supports = function (type: unknown): boolean {
        if (arguments.length === 0) {
          throw new TypeError(
            "Failed to execute 'supports' on 'HTMLScriptElement': 1 argument required, but only 0 present.",
          );
        }
        var value = String(type);
        return (
          value === 'classic' ||
          value === 'module' ||
          value === 'importmap' ||
          value === 'speculationrules'
        );
      };
      Object.defineProperty(supports, 'length', { value: 1, configurable: true });
      Object.defineProperty(supports, 'name', { value: 'supports', configurable: true });
      Object.defineProperty(scriptElement, 'supports', {
        value: supports,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
  } catch (error) {}
  // A document in this engine is never prerendering, so the attribute is
  // always false. The property exists so feature checks see it.
  try {
    var documentCtor = (globalThis as unknown as { Document?: { prototype?: object } }).Document;
    if (
      documentCtor !== undefined &&
      documentCtor.prototype !== undefined &&
      !('prerendering' in documentCtor.prototype)
    ) {
      Object.defineProperty(documentCtor.prototype, 'prerendering', {
        get: function () {
          return false;
        },
        enumerable: true,
        configurable: true,
      });
    }
  } catch (error) {}
  void report;
}
