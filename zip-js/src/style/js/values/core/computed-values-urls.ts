export function absolutizeCssUrls(value: string, element: Element): string {
  if (typeof value !== 'string' || value.toLowerCase().indexOf('url(') === -1) return value;
  var base = '';
  try {
    var document_ = element.ownerDocument || globalThis.document;
    base =
      document_ && typeof document_.baseURI === 'string'
        ? document_.baseURI
        : globalThis.location
          ? globalThis.location.href
          : '';
  } catch (error) {
    base = '';
  }
  if (base === '' || typeof globalThis.URL !== 'function') return value;
  return value.replace(
    /url\(\s*([\"']?)([^\"')]*)\1\s*\)/gi,
    function (whole: string, quote: string, href: string): string {
      if (href === '' || href.charAt(0) === '#') return whole;
      try {
        return 'url(\"' + new globalThis.URL(href, base).href + '\")';
      } catch (error) {
        return whole;
      }
    },
  );
}

export function absolutizeUrlValue(value: string, element: Element): string {
  if (typeof value !== 'string' || value.indexOf('url(') !== 0) return value;
  var match = /^url\(\s*(['"]?)([^'")]*)\1\s*\)/i.exec(value);
  if (match === null) return value;
  var href = match[2];
  if (href === '') return value;
  try {
    var document_ = element.ownerDocument || globalThis.document;
    var base =
      document_ && typeof document_.baseURI === 'string'
        ? document_.baseURI
        : globalThis.location
          ? globalThis.location.href
          : '';
    if (base !== '' && typeof globalThis.URL === 'function') {
      var resolved = new globalThis.URL(href!, base).href;
      return 'url("' + resolved + '")' + value.slice(match[0].length);
    }
  } catch (error) {}
  return value;
}
