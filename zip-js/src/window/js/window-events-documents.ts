var view = globalThis;

// The text of a `data:text/html` address, or null for any other address.

function dataText(href: unknown): string | null {
  var text = String(href);
  if (text.slice(0, 5).toLowerCase() !== 'data:') return null;
  var comma = text.indexOf(',');
  if (comma < 0) return null;
  var meta = text.slice(5, comma).toLowerCase();
  if (meta.indexOf('text/html') < 0) return null;
  var body = text.slice(comma + 1);
  try {
    if (meta.slice(-7) === ';base64') {
      var raw = atob(body);
      var bytes = new Uint8Array(raw.length);
      for (var index = 0; index < raw.length; index++) {
        bytes[index] = raw.charCodeAt(index);
      }
      return new TextDecoder().decode(bytes);
    }
    return decodeURIComponent(body);
  } catch (error) {
    return null;
  }
}

// The document of a window that the engine did not make: `about:blank` and a
// `data:text/html` address parse here, in the realm that opened it. Another
// address gives no document, as a cross-origin window does.
export function windowDocument(href: unknown): Document | null {
  var page = globalThis.document;
  if (page === null || page === undefined) return null;
  var text = dataText(href);
  if (text === null) {
    var lowered = String(href).toLowerCase();
    if (lowered !== '' && lowered !== 'about:blank') {
      var path = lowered.split('#')[0]!.split('?')[0]!;
      if (path.length > 4 && path.slice(-4) === '.svg') {
        try {
          return page.implementation.createDocument('http://www.w3.org/2000/svg', 'svg', null);
        } catch (error) {
          return null;
        }
      }
      return null;
    }
    try {
      return page.implementation.createHTMLDocument('');
    } catch (error) {
      return null;
    }
  }
  if (typeof DOMParser !== 'function') return null;
  try {
    return new DOMParser().parseFromString(text, 'text/html');
  } catch (error) {
    return null;
  }
}

export function popupDocument(href: unknown, referrer: unknown, policy: unknown): Document | null {
  var lowered = String(href).toLowerCase();
  var path = lowered.split('#')[0]!.split('?')[0]!;
  if (path !== '' && path !== 'about:blank') return null;
  var page = globalThis.document;
  if (page === null || page === undefined || typeof page.createElement !== 'function') {
    return null;
  }
  var host = page.body || page.documentElement;
  if (host === null || host === undefined || typeof host.appendChild !== 'function') {
    return null;
  }
  try {
    var frame = page.createElement('iframe');
    (frame as unknown as { __zipPopup?: boolean }).__zipPopup = true;
    (frame as unknown as { __zipPopupOpener?: unknown }).__zipPopupOpener = view;
    if (typeof referrer === 'string')
      (frame as unknown as { __zipPopupReferrer?: string }).__zipPopupReferrer = referrer;
    if (typeof policy === 'string')
      (frame as unknown as { __zipPopupPolicy?: string }).__zipPopupPolicy = policy;
    host.appendChild(frame);
    return frame.contentDocument;
  } catch (error) {
    return null;
  }
}

export function count(value: unknown): number {
  var number = Number(value);
  return number === number && number > 0 ? number : 0;
}

// A window a page opened, as far as this realm can see it: its name, whether
// it is closed, and the window that opened it. The engine owns its documents.
