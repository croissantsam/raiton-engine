// Matching of the shadow-tree selectors `::slotted()`, `::part()` and `:host`.
//
// The selector matcher of the DOM crate knows the normal selectors of a tree
// only. A style rule of a shadow tree or of an outer tree can cross a shadow
// boundary with one of these pseudo-classes, so the style engine matches them
// here over the element wrappers.
import { host as zipHost } from 'zip:host';

export type ShadowScopeKind = 'own' | 'host' | 'slotted' | 'outer';

const SHADOW_PSEUDO_PATTERN = /::slotted\s*\(|::part\s*\(|:host(?![A-Za-z0-9_-])/i;

// Reports whether `selector` holds a shadow-tree pseudo-class or pseudo-element.
export function hasShadowPseudo(selector: string): boolean {
  return SHADOW_PSEUDO_PATTERN.test(selector);
}

// Reads the shadow root attached to `host`, open or closed.
function shadowRootOfHost(host: unknown): ShadowRoot | null {
  if (host === null || host === undefined || typeof host !== 'object') return null;
  var hook = (zipHost as unknown as { __zipShadowRootOf?: unknown }).__zipShadowRootOf;
  if (typeof hook === 'function') {
    try {
      var root = (hook as (value: unknown) => unknown)(host);
      if (root !== null && root !== undefined) return root as ShadowRoot;
    } catch (error) {}
  }
  var open = (host as { shadowRoot?: ShadowRoot | null }).shadowRoot;
  return open === null || open === undefined ? null : open;
}

// Returns the host of a shadow root, or null for a document or other node.
function hostOfRoot(root: unknown): Element | null {
  if (root === null || root === undefined || typeof root !== 'object') return null;
  var host = (root as { host?: Element | null }).host;
  if (host !== null && host !== undefined) return host;
  var hook = (zipHost as unknown as { __zipShadowHost?: unknown }).__zipShadowHost;
  if (typeof hook === 'function') {
    try {
      var found = (hook as (value: unknown) => unknown)(root);
      if (found !== null && found !== undefined) return found as Element;
    } catch (error) {}
  }
  return null;
}

// Returns the root node of `node`: its shadow root or its document.
function rootNodeOf(node: unknown): Node | null {
  if (node === null || node === undefined || typeof node !== 'object') return null;
  var hook = (node as { getRootNode?: () => Node }).getRootNode;
  if (typeof hook === 'function') {
    try {
      var root = hook.call(node) as Node | null;
      if (root !== null && root !== undefined) return root;
    } catch (error) {}
  }
  var current = node as {
    parentNode?: unknown;
    host?: unknown;
  };
  var guard = 0;
  while (guard < 256) {
    if (current.host !== undefined) return current as unknown as Node;
    var parent = current.parentNode;
    if (parent === null || parent === undefined || typeof parent !== 'object') break;
    current = parent as typeof current;
    guard++;
  }
  return current as unknown as Node;
}

function matchesBase(element: Element, selector: string): boolean {
  var trimmed = selector.trim();
  if (trimmed === '') return true;
  try {
    return typeof element.matches === 'function' && element.matches(trimmed) === true;
  } catch (error) {
    return false;
  }
}

// Reads the argument of a functional pseudo-class that starts at `open`.
function readCall(selector: string, open: number): { inner: string; end: number } | null {
  if (selector.charAt(open) !== '(') return null;
  var depth = 0;
  var quote = '';
  var index = open;
  while (index < selector.length) {
    var ch = selector.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      index++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      index++;
      continue;
    }
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) {
        return { inner: selector.slice(open + 1, index), end: index + 1 };
      }
    }
    index++;
  }
  return null;
}

// Reads a call-shaped pseudo at the start of `text`, e.g. `:host(.a)`.
function readPseudoCall(text: string, name: string): { inner: string; rest: string } | null {
  var lower = text.toLowerCase();
  var prefix = ':' + name;
  if (lower.indexOf(prefix) !== 0) return null;
  var after = prefix.length;
  if (text.charAt(after) === '(') {
    var call = readCall(text, after);
    if (call === null) return null;
    return { inner: call.inner.trim(), rest: text.slice(call.end).trim() };
  }
  if (text.charAt(after) === ':' || /[A-Za-z0-9_-]/.test(text.charAt(after))) return null;
  return { inner: '', rest: text.slice(after).trim() };
}

// Reports whether a `:host` or `:host-context` condition holds for `host`.
function hostConditionMatches(host: Element, condition: string): boolean {
  var text = condition.trim();
  if (/^:host$/i.test(text)) return true;
  var hostCall = readPseudoCall(text, 'host');
  if (hostCall !== null) {
    if (hostCall.rest !== '') return false;
    return hostCall.inner === '' ? true : matchesBase(host, hostCall.inner);
  }
  var contextCall = readPseudoCall(text, 'host-context');
  if (contextCall !== null) {
    if (contextCall.rest !== '') return false;
    if (contextCall.inner === '') return false;
    var node: unknown = host;
    var guard = 0;
    while (node !== null && node !== undefined && guard < 128) {
      if (
        typeof node === 'object' &&
        (node as { nodeType?: number }).nodeType === 1 &&
        matchesBase(node as Element, contextCall.inner)
      ) {
        return true;
      }
      var parent = (node as { parentElement?: Element | null; parentNode?: unknown }).parentElement;
      if (parent === null || parent === undefined) {
        var parentNode = (node as { parentNode?: unknown }).parentNode;
        parent =
          parentNode !== null &&
          parentNode !== undefined &&
          (parentNode as { nodeType?: number }).nodeType === 11
            ? hostOfRoot(parentNode)
            : (parentNode as Element | null | undefined) || null;
      }
      node = parent;
      guard++;
    }
    return false;
  }
  return false;
}

// Returns the part tokens of `element`.
function partTokens(element: Element): string[] {
  var value = typeof element.getAttribute === 'function' ? element.getAttribute('part') : null;
  if (value === null || value === undefined) return [];
  return String(value)
    .trim()
    .split(/\s+/)
    .filter(function (token) {
      return token !== '';
    });
}

// Maps part tokens through the `exportparts` attribute of `host`.
function exportTokens(host: Element, tokens: string[]): string[] {
  var value = typeof host.getAttribute === 'function' ? host.getAttribute('exportparts') : null;
  if (value === null || value === undefined) return [];
  var mapping: Record<string, string> = Object.create(null);
  var entries = String(value).split(',');
  for (var index = 0; index < entries.length; index++) {
    var entry = entries[index]!.trim();
    if (entry === '') continue;
    var colon = entry.indexOf(':');
    var inner = (colon === -1 ? entry : entry.slice(0, colon)).trim();
    var outer = (colon === -1 ? entry : entry.slice(colon + 1)).trim();
    if (inner === '' || outer === '') continue;
    mapping[inner] = outer;
  }
  var out: string[] = [];
  for (var tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
    var mapped = mapping[tokens[tokenIndex]!];
    if (mapped !== undefined && out.indexOf(mapped) === -1) out.push(mapped);
  }
  return out;
}

// Reports whether `element` exposes one of `wanted` as a part of the shadow
// tree of `targetHost`, crossing inner hosts through `exportparts`.
function partExposed(element: Element, targetHost: Element, wanted: string[]): boolean {
  var tokens = partTokens(element);
  if (tokens.length === 0) return false;
  var targetRoot = shadowRootOfHost(targetHost);
  if (targetRoot === null) return false;
  var root = rootNodeOf(element);
  var node: unknown = element;
  var guard = 0;
  while (root !== targetRoot && guard < 64) {
    var host = hostOfRoot(root);
    if (host === null) return false;
    tokens = exportTokens(host, tokens);
    if (tokens.length === 0) return false;
    node = host;
    root = rootNodeOf(node);
    guard++;
  }
  if (root !== targetRoot) return false;
  for (var index = 0; index < wanted.length; index++) {
    if (tokens.indexOf(wanted[index]!) === -1) return false;
  }
  return true;
}

// Reports whether `element` is assigned to a slot of the shadow root `scope`.
function assignedToScope(element: Element, scope: ShadowRoot): boolean {
  var slot: Element | null | undefined = (element as Element & { assignedSlot?: Element | null })
    .assignedSlot;
  if (slot === null || slot === undefined) {
    var hook = (zipHost as unknown as { __zipAssignedSlotInternal?: unknown })
      .__zipAssignedSlotInternal;
    if (typeof hook === 'function') {
      try {
        slot = (hook as (value: unknown) => Element | null)(element);
      } catch (error) {
        slot = null;
      }
    }
  }
  if (slot === null || slot === undefined) return false;
  return rootNodeOf(slot) === scope;
}

// Parses a selector that ends in a `::part(...)` call.
function readPartSelector(selector: string): { prefix: string; names: string[] } | null {
  var match = /::part\s*\(/i.exec(selector);
  if (match === null) return null;
  var call = readCall(selector, match.index + match[0].length - 1);
  if (call === null) return null;
  if (selector.slice(call.end).trim() !== '') return null;
  var prefix = selector.slice(0, match.index).trim();
  var names = call.inner
    .trim()
    .split(/\s+/)
    .filter(function (name) {
      return name !== '';
    });
  if (names.length === 0) return null;
  return { prefix: prefix, names: names };
}

// Parses a selector of the form `::slotted(<compound>)`.
function readSlottedSelector(selector: string): string | null {
  var trimmed = selector.trim();
  if (!/^::slotted\s*\(/i.test(trimmed)) return null;
  var open = trimmed.indexOf('(');
  var call = readCall(trimmed, open);
  if (call === null) return null;
  if (trimmed.slice(call.end).trim() !== '') return null;
  var inner = call.inner.trim();
  return inner === '' ? null : inner;
}

function matchesPartSelector(
  element: Element,
  selector: string,
  kind: ShadowScopeKind,
  scopeRoot: Document | ShadowRoot,
): boolean {
  var parsed = readPartSelector(selector);
  if (parsed === null) return false;
  if (kind === 'own') {
    if (!(scopeRoot as ShadowRoot).host) return false;
    var ownHost = hostOfRoot(scopeRoot);
    if (ownHost === null) return false;
    if (!hostConditionMatches(ownHost, parsed.prefix)) return false;
    return partExposed(element, ownHost, parsed.names);
  }
  if (kind === 'outer') {
    var current: unknown = element;
    var root = rootNodeOf(current);
    var guard = 0;
    while (root !== null && root !== undefined && guard < 64) {
      var host = hostOfRoot(root);
      if (host === null) break;
      if (rootNodeOf(host) === scopeRoot && matchesBase(host, parsed.prefix)) {
        if (partExposed(element, host, parsed.names)) return true;
      }
      current = host;
      root = rootNodeOf(current);
      guard++;
    }
    return false;
  }
  return false;
}

// Matches a selector that holds a shadow pseudo-class or pseudo-element.
//
// Returns null when the selector holds none, so the caller uses its normal
// matcher. `kind` tells which tree scope the rule belongs to: `own` is the
// tree of the element, `host` the shadow tree of the element as host,
// `slotted` the shadow tree of the parent element, and `outer` an outer tree
// that reaches the element through `::part()`.
export function shadowSelectorMatches(
  element: Element,
  selector: string,
  kind: ShadowScopeKind,
  scopeRoot: Document | ShadowRoot,
): boolean | null {
  if (!hasShadowPseudo(selector)) return null;
  var slotted = readSlottedSelector(selector);
  if (slotted !== null) {
    if (kind !== 'slotted') return false;
    if (!(scopeRoot as ShadowRoot).host) return false;
    if (!assignedToScope(element, scopeRoot as ShadowRoot)) return false;
    return matchesBase(element, slotted);
  }
  if (/::part\s*\(/i.test(selector)) {
    return matchesPartSelector(element, selector, kind, scopeRoot);
  }
  var hostPrefix = /^:host(?![A-Za-z0-9_-])/i.exec(selector.trim());
  if (hostPrefix !== null) {
    var rest = selector.trim().slice(hostPrefix[0].length);
    var combined = rest;
    if (rest.charAt(0) === '(') {
      var hostCall = readCall(selector.trim(), ':host'.length);
      if (hostCall === null) return false;
      combined = selector.trim().slice(hostCall.end);
    }
    if (combined !== '' && /^[\s>]/.test(combined)) {
      var host = hostOfRoot(scopeRoot);
      if (host === null || kind !== 'own') return false;
      var condition = selector.trim().slice(0, selector.trim().length - combined.length);
      if (!hostConditionMatches(host, condition)) return false;
      var descendant = combined.replace(/^\s*>\s*/, '').trim();
      if (descendant === '') return false;
      return matchesBase(element, descendant);
    }
  }
  var trimmed = selector.trim();
  var hostRoot = (scopeRoot as ShadowRoot).host;
  if (hostRoot !== null && hostRoot !== undefined) {
    if (hostOfRoot(scopeRoot) === element && hostConditionMatches(element, trimmed)) {
      return true;
    }
  }
  return false;
}
