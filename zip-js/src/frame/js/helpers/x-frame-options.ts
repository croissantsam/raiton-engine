// The `X-Frame-Options` check of a frame document response.
//
// The HTML standard parses the header with get, decode, and split: the values
// of every header line are joined, split on commas and trimmed of HTTP
// whitespace only (space, tab, LF, CR). An enforced CSP `frame-ancestors`
// directive takes precedence over the header.
import { hasOwn, parsePolicyText } from './csp-host';

function httpTrim(text: string): string {
  return text.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
}

// Reports whether an enforced CSP response policy carries `frame-ancestors`.
export function enforcedCspHasFrameAncestors(responseCsp: string | null): boolean {
  if (typeof responseCsp !== 'string' || responseCsp === '') return false;
  var policies = responseCsp.split('\n');
  for (var index = 0; index < policies.length; index++) {
    var raw = policies[index]!;
    if (raw.trim() === '') continue;
    var policy = parsePolicyText(raw);
    if (hasOwn(policy.dirs, 'frame-ancestors')) return true;
  }
  return false;
}

// Reports whether `X-Frame-Options` blocks framing `documentUrl` in a page
// with the origins of `ancestorUrls`.
export function xFrameOptionsBlocked(
  headerValues: string[],
  documentUrl: string,
  ancestorUrls: string[],
): boolean {
  if (headerValues.length === 0) return false;
  var parts = headerValues.join(', ').split(',');
  // An ordered set of the trimmed, lowercased values, as the standard says.
  var values: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    var token = httpTrim(parts[index]!).toLowerCase();
    if (values.indexOf(token) < 0) values.push(token);
  }
  if (values.length === 0) return false;
  // More than one value beside DENY, SAMEORIGIN or the legacy ALLOWALL is a
  // confused header, so the frame is blocked.
  if (
    values.length > 1 &&
    (values.indexOf('deny') >= 0 ||
      values.indexOf('allowall') >= 0 ||
      values.indexOf('sameorigin') >= 0)
  ) {
    return true;
  }
  // Several invalid values are treated as if the header were omitted.
  if (values.length > 1) return false;
  if (values[0] === 'deny') return true;
  if (values[0] !== 'sameorigin') return false;
  var documentOrigin = '';
  try {
    var parsedDocument = new URL(documentUrl);
    if (parsedDocument.origin && parsedDocument.origin !== 'null') {
      documentOrigin = parsedDocument.origin;
    }
  } catch (error) {}
  if (documentOrigin === '') return true;
  for (var ancestorIndex = 0; ancestorIndex < ancestorUrls.length; ancestorIndex++) {
    var ancestorUrl = String(ancestorUrls[ancestorIndex] || '');
    if (ancestorUrl === '' || ancestorUrl === 'null') return true;
    try {
      var parsedAncestor = new URL(ancestorUrl);
      if (
        !parsedAncestor.origin ||
        parsedAncestor.origin === 'null' ||
        parsedAncestor.origin !== documentOrigin
      ) {
        return true;
      }
    } catch (error) {
      return true;
    }
  }
  return false;
}
