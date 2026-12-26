// Parses the text of a frame document as HTML, text or XML.
import { host as zipHost } from 'zip:host';
import type { ParsedDocument } from './types';

export function parseFrameDocument(
  text: string,
  path: string,
  responseType: string | null,
): ParsedDocument | null {
  var parsed: ParsedDocument | null = null;
  // A text/plain resource is a text document: its markup is text, not
  // elements. The text is escaped so the HTML parser builds one text node.
  if (responseType === 'text/plain') {
    var escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    parsed = zipHost.__zipParseHTML(
      '<!doctype html><meta charset=utf-8><body><pre>' + escaped + '</pre></body>',
    ) as ParsedDocument | null;
  }
  // An XML, SVG or XHTML resource is parsed as XML, like a browser does; a
  // source that the XML parser rejects falls back to HTML, which gives the
  // document a `body` that a test can still walk.
  var xmlType = responseType !== null && /(^|\/)([a-z0-9.+-]*\+)?xml$/.test(responseType as string);
  var wantsXml = xmlType || /\.(xml|svg|xhtml)$/i.test(path);
  if (parsed === null && wantsXml) {
    parsed = zipHost.__zipParseXML(text) as ParsedDocument | null;
    if (
      (parsed === null || parsed === undefined) &&
      typeof zipHost.__zipParseXMLError === 'function'
    ) {
      parsed = zipHost.__zipParseXMLError() as ParsedDocument | null;
    }
  }
  if (parsed === null || parsed === undefined) {
    parsed = zipHost.__zipParseHTML(text) as ParsedDocument | null;
  }
  if (parsed === null || parsed === undefined) {
    return null;
  }
  return parsed;
}
