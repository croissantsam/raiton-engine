// The `DOMParser` interface.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface ParserHost {
    __zipRealmGlobalOf?: (
      target: unknown,
    ) => { DOMParser?: { prototype: unknown } } | null | undefined;
    __zipParseHTML: (text: string) => unknown;
    __zipParseXML: (text: string, xhtml: boolean) => unknown;
    __zipParseXMLError: () => unknown;
    __zipDocumentObject: (parsed: unknown) => Record<string, unknown>;
    __zipDetailsParse?: (document: unknown) => void;
  }

  var host = zipHost as unknown as ParserHost;
  var HTML_TYPES = ['text/html'];
  var XML_TYPES = ['text/xml', 'application/xml', 'application/xhtml+xml', 'image/svg+xml'];

  function DOMParser(this: unknown) {
    if (new.target === undefined) {
      throw new TypeError("DOMParser is not a function without 'new'");
    }
    // The object takes the prototype of NewTarget. A bad prototype falls back
    // to the interface prototype object of the realm of NewTarget, following
    // bound functions and proxies to their target realm.
    var target = new.target as unknown as { prototype?: unknown };
    var prototype = target.prototype;
    if (prototype === null || (typeof prototype !== 'object' && typeof prototype !== 'function')) {
      var realm =
        typeof host.__zipRealmGlobalOf === 'function'
          ? host.__zipRealmGlobalOf(new.target)
          : globalThis;
      var ctor = realm && realm.DOMParser ? realm.DOMParser : DOMParser;
      prototype = ctor.prototype;
    }
    var self = Object.create(prototype as object) as Record<string, unknown>;
    // The URL of the result is the one of the realm that made the parser, not
    // the one of the realm that calls the method: a parser of a frame gives the
    // URL of that frame, also when the page calls the method of the frame.
    var page = (globalThis as unknown as { document?: { URL?: unknown } }).document;
    Object.defineProperty(self, '__zipParserURL', {
      value: page && typeof page.URL === 'string' ? page.URL : '',
      configurable: true,
    });
    return self;
  }
  Object.defineProperty(DOMParser.prototype, Symbol.toStringTag, {
    value: 'DOMParser',
    configurable: true,
  });
  Object.defineProperty(DOMParser.prototype, 'parseFromString', {
    value: function (this: unknown, text: unknown, type: unknown) {
      var kind = String(type);
      var parsed;
      if (HTML_TYPES.indexOf(kind) !== -1) {
        parsed = host.__zipParseHTML(String(text));
      } else if (XML_TYPES.indexOf(kind) !== -1) {
        var xml = host.__zipParseXML(String(text), kind === 'application/xhtml+xml');
        parsed = xml === null ? host.__zipParseXMLError() : xml;
      } else {
        throw new TypeError("'" + kind + "' is not a valid content type");
      }
      var document_ = host.__zipDocumentObject(parsed);
      // The new document has no browsing context, so its URL is the URL the
      // parser recorded when it was made. `document.URL` of the page does not
      // follow, because the engine builds its URL from the navigation URL of
      // the realm.
      var url = (this as { __zipParserURL?: unknown }).__zipParserURL;
      if (typeof url !== 'string') {
        var page = (globalThis as unknown as { document?: { URL?: unknown } }).document;
        url = page && typeof page.URL === 'string' ? page.URL : '';
      }
      Object.defineProperty(document_, '__zipDocumentURL', {
        value: url,
        configurable: true,
      });
      // The result reports the type the caller asked for, not the namespace of
      // its element: a `parsererror` element is in the parsererror namespace.
      Object.defineProperty(document_, '__zipContentType', {
        value: kind,
        configurable: true,
      });
      if (HTML_TYPES.indexOf(kind) !== -1) {
        // A parsed HTML text with no doctype is in quirks mode, however simple
        // it is. The store makes standards-mode documents only, so the parser
        // notes the mode the parse gives.
        Object.defineProperty(document_, '__zipCompatMode', {
          value: document_['doctype'] === null ? 'BackCompat' : 'CSS1Compat',
          configurable: true,
        });
        if (typeof host.__zipDetailsParse === 'function') {
          host.__zipDetailsParse(document_);
        }
      }
      return document_;
    },
    writable: true,
    configurable: true,
  });

  (globalThis as unknown as { DOMParser: unknown }).DOMParser = DOMParser;
})();
