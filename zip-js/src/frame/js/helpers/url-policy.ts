// The URL of the document that asks for a frame or a subresource, even when
// that document is a `srcdoc` or empty frame: such a document uses the
// address of the page that embeds it.
import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
export function upgradesInsecureRequests(
  document_: (Document & { __zipUpgradeInsecureRequests?: boolean }) | null | undefined,
): boolean {
  if (!document_ || typeof document_ !== 'object') return false;
  if (document_.__zipUpgradeInsecureRequests === true) return true;
  if (typeof document_.querySelectorAll !== 'function') return false;
  var metas = document_.querySelectorAll('meta');
  for (var index = 0; index < metas.length; index++) {
    var meta = metas[index]!;
    var equiv = meta.getAttribute('http-equiv');
    if (equiv === null || String(equiv).trim().toLowerCase() !== 'content-security-policy') {
      continue;
    }
    var content = meta.getAttribute('content');
    if (content !== null && /(^|;|\s)upgrade-insecure-requests(;|\s|$)/i.test(String(content))) {
      return true;
    }
  }
  return false;
}

export function referrerPageUrl() {
  if ((windowState(globalThis)['opaqueOrigin'] as unknown) === true) return '';
  var here = globalThis.location && globalThis.location.href;
  if (
    typeof here === 'string' &&
    here !== '' &&
    here !== 'about:blank' &&
    here !== 'about:srcdoc'
  ) {
    return here;
  }
  var realm = windowState(globalThis)['realmDocumentUrl'];
  if (
    typeof realm === 'string' &&
    realm !== '' &&
    realm !== 'about:blank' &&
    realm !== 'about:srcdoc'
  ) {
    return realm;
  }
  if (
    typeof document !== 'undefined' &&
    typeof document.URL === 'string' &&
    document.URL !== '' &&
    document.URL !== 'about:blank' &&
    document.URL !== 'about:srcdoc'
  ) {
    return document.URL;
  }
  try {
    if (
      globalThis.parent &&
      (globalThis.parent as unknown) !== globalThis &&
      (globalThis.parent as unknown as { location?: { href?: unknown } }).location
    ) {
      var parentHere = (globalThis.parent as unknown as { location: { href?: unknown } }).location
        .href;
      if (
        typeof parentHere === 'string' &&
        parentHere !== '' &&
        parentHere !== 'about:blank' &&
        parentHere !== 'about:srcdoc'
      ) {
        return parentHere;
      }
    }
  } catch (error) {}
  if (typeof here === 'string' && here !== '') return here;
  return '';
}

// The referrer policy of a frame navigation: the policy of the element that
// started a navigation to it, else the `referrerpolicy` attribute of the
// frame, else the policy of the document that holds the frame.
export function frameRequestPolicy(frame: Element): string {
  var pending: unknown = null;
  try {
    pending = (frame as unknown as { __zipNavigationReferrerPolicy?: unknown })
      .__zipNavigationReferrerPolicy;
    delete (frame as unknown as { __zipNavigationReferrerPolicy?: unknown })
      .__zipNavigationReferrerPolicy;
  } catch (error) {}
  if (typeof pending === 'string' && pending !== '') return pending;
  if (typeof zipHost.__zipReferrerPolicyOf === 'function') {
    return zipHost.__zipReferrerPolicyOf(frame) as string;
  }
  return 'strict-origin-when-cross-origin';
}

// Reports whether a `javascript:` URL passes the inline script check of the
// document that navigates. The hash and sample cover the whole URL text.
export function javascriptUrlAllowed(
  document_: Document | null | undefined,
  element: Element | null | undefined,
  urlText: string,
): boolean {
  if (document_ === null || document_ === undefined) return true;
  if (typeof zipHost.__zipCSPAllowInline !== 'function') return true;
  try {
    return (
      zipHost.__zipCSPAllowInline(document_, 'javascript', element, urlText, {
        element: element,
        sample: urlText,
      }) !== false
    );
  } catch (error) {
    return true;
  }
}
