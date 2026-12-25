import { host as zipHost } from 'zip:host';
import type { ConnDocument, ConnNode } from './types';

// may name. The legacy meta value `origin-when-crossorigin` is the
// `origin-when-cross-origin` policy, as the referrer policy standard says.
import { windowState } from '../../../shared/window-state';

export var REFERRER_POLICIES = [
  'no-referrer',
  'no-referrer-when-downgrade',
  'origin',
  'origin-when-cross-origin',
  'same-origin',
  'strict-origin',
  'strict-origin-when-cross-origin',
  'unsafe-url',
];

export function parseReferrerPolicyText(text: unknown): string | null {
  if (text === null || text === undefined) return null;
  var value = String(text).trim().toLowerCase();
  if (value === 'origin-when-crossorigin') value = 'origin-when-cross-origin';
  return REFERRER_POLICIES.indexOf(value) === -1 ? null : value;
}

// One `Referrer-Policy` field is a comma separated list of tokens: the last
// recognized token wins, unknown tokens are skipped, and a token that is not
// a valid HTTP token rejects the whole field.
export function parseReferrerPolicyList(text: unknown): string | null {
  if (text === null || text === undefined) return null;
  var parts = String(text).split(',');
  var chosen: string | null = null;
  for (var index = 0; index < parts.length; index++) {
    var token = parts[index]!.trim();
    if (token === '') continue;
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(token)) return null;
    var parsed = parseReferrerPolicyText(token);
    if (parsed !== null) chosen = parsed;
  }
  return chosen;
}

export function documentReferrerPolicy(document_: ConnDocument | null | undefined): string {
  if (
    document_ &&
    typeof document_.__zipReferrerPolicy === 'string' &&
    document_.__zipReferrerPolicy !== ''
  ) {
    var parsed = parseReferrerPolicyList(document_.__zipReferrerPolicy);
    if (parsed !== null) return parsed;
  }
  return 'strict-origin-when-cross-origin';
}

export function policyPageUrl(document_: ConnDocument | null | undefined): string {
  if (
    document_ &&
    typeof document_.URL === 'string' &&
    document_.URL !== '' &&
    document_.URL !== 'about:blank' &&
    document_.URL !== 'about:srcdoc'
  ) {
    return document_.URL;
  }
  var here = globalThis.location && globalThis.location.href;
  if (
    typeof here === 'string' &&
    here !== '' &&
    here !== 'about:blank' &&
    here !== 'about:srcdoc'
  ) {
    return here;
  }
  var realm = windowState(globalThis)['realmDocumentUrl'] as unknown as string;
  if (
    typeof realm === 'string' &&
    realm !== '' &&
    realm !== 'about:blank' &&
    realm !== 'about:srcdoc'
  ) {
    return realm;
  }
  return typeof here === 'string' && here !== 'about:blank' ? here : '';
}

// The referrer policy of one request: `rel=noreferrer` sends no referrer, a
// valid `referrerpolicy` attribute of the element overrides the document
// policy, and the document policy is the header and meta state of the
// document, else the default `strict-origin-when-cross-origin`.
export function referrerPolicyFor(node: ConnNode | null | undefined): string {
  var document_ = (
    node && node.nodeType === 9 ? node : (node && node.ownerDocument) || globalThis.document
  ) as ConnDocument;
  if (node && node.nodeType === 1) {
    var tag = node.localName;
    if (tag === 'a' || tag === 'area' || tag === 'link') {
      var rel = node.getAttribute('rel');
      if (rel !== null && rel !== undefined) {
        var tokens = String(rel)
          .trim()
          .toLowerCase()
          .split(/[\t\n\f\r ]+/);
        if (tokens.indexOf('noreferrer') !== -1) return 'no-referrer';
      }
    }
    if (tag !== 'object' && tag !== 'embed' && tag !== 'frame') {
      var attr = node.getAttribute('referrerpolicy');
      if (attr !== null) {
        var own = parseReferrerPolicyText(attr);
        if (own !== null) return own;
      }
    }
  }
  return documentReferrerPolicy(document_);
}

export function processMeta(node: ConnNode): void {
  if (
    node === null ||
    typeof node !== 'object' ||
    node.nodeType !== 1 ||
    node.localName !== 'meta' ||
    node.isConnected !== true
  ) {
    return;
  }
  var equiv = node.getAttribute('http-equiv');
  var equivValue = equiv === null ? '' : String(equiv).trim().toLowerCase();
  if (equivValue === 'content-language') {
    var langContent = node.getAttribute('content');
    if (langContent !== null) {
      var langValue = String(langContent).trim();
      if (langValue !== '' && !/[\s,]/.test(langValue)) {
        var langDocument = node.ownerDocument || (globalThis.document as ConnDocument);
        if (langDocument !== null && langDocument !== undefined) {
          langDocument.__zipContentLanguage = langValue;
        }
      }
    }
  }
  if (equivValue === 'content-security-policy') {
    var cspDocument = node.ownerDocument || (globalThis.document as ConnDocument);
    var cspContent = node.getAttribute('content');
    var cspAddPolicy = windowState(globalThis)['cspAddPolicy'] as
      | ((document_: unknown, text: unknown, disposition: unknown, source?: unknown) => void)
      | undefined;
    if (
      cspContent !== null &&
      cspDocument !== null &&
      cspDocument !== undefined &&
      typeof cspAddPolicy === 'function'
    ) {
      var inHead = false;
      var ancestor = node.parentNode;
      while (ancestor !== null && ancestor !== undefined) {
        if (ancestor === (cspDocument.head as unknown as ConnNode | null)) {
          inHead = true;
          break;
        }
        ancestor = ancestor.parentNode;
      }
      if (inHead) {
        cspAddPolicy(cspDocument, String(cspContent), 'enforce');
      }
    }
    return;
  }
  if (equiv !== null && String(equiv).trim().toLowerCase() === 'default-style') {
    var document_ = node.ownerDocument || (globalThis.document as ConnDocument);
    if (document_ !== null && document_ !== undefined) {
      var title = node.getAttribute('content');
      var titleValue = title === null ? '' : String(title).trim();
      document_.__zipDefaultStyleTitle = titleValue;
      var setDefaultTitle = (
        zipHost as unknown as {
          __zipSetDefaultStyleTitle?: (document_: unknown, title: string) => void;
        }
      ).__zipSetDefaultStyleTitle;
      if (typeof setDefaultTitle === 'function') {
        setDefaultTitle(document_, titleValue);
      }
    }
    return;
  }
  var name = node.getAttribute('name');
  if (name === null || String(name).trim().toLowerCase() !== 'referrer') {
    return;
  }
  var content = node.getAttribute('content');
  if (content === null) {
    return;
  }
  var legacy = String(content).trim().toLowerCase();
  var policy =
    legacy === 'always'
      ? 'unsafe-url'
      : legacy === 'never'
        ? 'no-referrer'
        : legacy === 'default'
          ? 'strict-origin-when-cross-origin'
          : parseReferrerPolicyText(content);
  if (policy === null) {
    return;
  }
  var document = node.ownerDocument || (globalThis.document as ConnDocument);
  if (document !== null && document !== undefined) {
    document.__zipReferrerPolicy = policy;
  }
}
