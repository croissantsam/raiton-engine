import { host as zipHost } from 'zip:host';
import { CMS_KEYWORDS, MATHML_NS } from './state';
import { namedColorToRgb, normalizeColor, parseRelativeRgbColor } from './normalize-color';
import { mathmlAttribute } from './trees';
import { elementRaw } from './computed-values-raw';
import { resolveEnvFunctions } from './env';

var META_COLOR_SCHEME = new WeakMap<object, { revision: number; value: string }>();

export function metaColorSchemeValue(element: Element): string {
  var document_ = element && element.ownerDocument ? element.ownerDocument : globalThis.document;
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  )
    return 'light';
  var revisionHook = (zipHost as unknown as { __zipDocumentRevision?: () => number })
    .__zipDocumentRevision;
  var revision = typeof revisionHook === 'function' ? revisionHook() : -1;
  var cached = revision !== -1 ? META_COLOR_SCHEME.get(document_ as object) : undefined;
  if (cached !== undefined && cached.revision === revision) return cached.value;
  var value = readMetaColorScheme(document_);
  if (revision !== -1)
    META_COLOR_SCHEME.set(document_ as object, { revision: revision, value: value });
  return value;
}

function readMetaColorScheme(document_: Document): string {
  var metas: NodeListOf<Element>;
  try {
    metas = document_.querySelectorAll('meta');
  } catch (error) {
    return 'light';
  }
  for (var index = 0; index < metas.length; index++) {
    var meta = metas[index];
    if (meta === null || meta === undefined || meta.nodeType !== 1) continue;
    if (meta.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
    var name = meta.getAttribute('name');
    if (name === null || name === undefined) continue;
    if (String(name).trim().toLowerCase() !== 'color-scheme') continue;
    var content = meta.getAttribute('content');
    if (content === null || content === undefined) continue;
    var tokens = String(content)
      .trim()
      .toLowerCase()
      .split(/[\t\n\f\r ]+/);
    var valid = tokens.length > 0;
    var hasLight = false;
    var hasDark = false;
    for (var at = 0; at < tokens.length; at++) {
      var token = tokens[at];
      if (token === 'light') hasLight = true;
      else if (token === 'dark') hasDark = true;
      else if (token !== 'only' && token !== 'normal') {
        valid = false;
        break;
      }
    }
    if (!valid || (!hasLight && !hasDark && tokens.indexOf('normal') === -1)) continue;
    return hasDark && !hasLight ? 'dark' : 'light';
  }
  return 'light';
}

export function colorSchemeOf(element: Element): string {
  var node: Node | null = element;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    var found = elementRaw(node as Element, 'color-scheme', false);
    if (found !== null) {
      var lower = String(found.raw).trim().toLowerCase();
      if (lower === 'normal') return metaColorSchemeValue(node as Element);
      if (lower.indexOf('dark') !== -1 && lower.indexOf('light') === -1) return 'dark';
      if (lower.indexOf('light') !== -1) return 'light';
    }
    node = node.parentNode;
  }
  return metaColorSchemeValue(element);
}

export function canvasTextColor(element: Element): string {
  return colorSchemeOf(element) === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
}

export function canvasColor(element: Element): string {
  return colorSchemeOf(element) === 'dark' ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)';
}

export function computedColorOf(element: Element | null | undefined, depth: number): string {
  if (element === null || element === undefined || element.nodeType !== 1 || depth > 64) {
    return 'rgb(0, 0, 0)';
  }
  var found = elementRaw(element, 'color', true);
  if (found !== null && /env\(/i.test(String(found.raw))) {
    var envRaw = resolveEnvFunctions(String(found.raw), globalThis);
    found = envRaw === null ? null : { raw: envRaw, source: found.source };
  }
  if (found !== null) {
    var lower = String(found.raw).trim().toLowerCase();
    if (lower === 'canvastext') return canvasTextColor(element);
    if (lower === 'initial') return 'rgb(0, 0, 0)';
    if (
      lower === 'inherit' ||
      lower === 'unset' ||
      lower === 'revert' ||
      lower === 'currentcolor'
    ) {
      return computedColorOf(element.parentNode as Element | null, depth + 1);
    }
    if (/\bfrom\b/i.test(String(found.raw))) {
      var inlineRelative = parseRelativeRgbColor(String(found.raw));
      if (inlineRelative !== null) return inlineRelative;
    }
    if (
      typeof zipHost.__zipParseColorValue === 'function' &&
      typeof zipHost.__zipSerializeCssColor === 'function' &&
      /\bfrom\b/i.test(String(found.raw))
    ) {
      var relative = zipHost.__zipParseColorValue(String(found.raw), element);
      if (relative !== null) {
        return zipHost.__zipSerializeCssColor(relative, true) as string;
      }
    }
    var normalized = normalizeColor(found.raw, true, element);
    if (normalized !== null && normalized !== 'currentcolor' && CMS_KEYWORDS[normalized] !== true) {
      var named = namedColorToRgb(normalized);
      if (named !== null) return named;
      return normalized;
    }
  }
  if (element.namespaceURI === MATHML_NS) {
    var mathcolor = mathmlAttribute(element, 'mathcolor');
    if (mathcolor !== null && mathcolor !== '') {
      var mathNormalized = normalizeColor(mathcolor);
      if (
        mathNormalized !== null &&
        mathNormalized !== 'currentcolor' &&
        CMS_KEYWORDS[mathNormalized] !== true
      ) {
        var mathNamed = namedColorToRgb(mathNormalized);
        if (mathNamed !== null) return mathNamed;
        return mathNormalized;
      }
    }
  }
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'hr') {
    return 'gray';
  }
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'dialog') {
    return canvasTextColor(element);
  }
  var parentColorNode = element.parentNode;
  if (parentColorNode === null || parentColorNode === undefined || parentColorNode.nodeType !== 1) {
    return canvasTextColor(element);
  }
  return computedColorOf(parentColorNode as Element, depth + 1);
}
