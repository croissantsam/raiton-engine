import { host as zipHost } from 'zip:host';
import { Document } from './document-class';

export function installDocumentCollections(): void {
  // `document.images` is the live collection of the image elements.
  Object.defineProperty(Document.prototype, 'images', {
    get: function () {
      return typeof zipHost.__zipDocumentImages === 'function'
        ? zipHost.__zipDocumentImages(this)
        : null;
    },
    configurable: true,
  });
  // `document.links` is the live collection of `a` and `area` elements that
  // hold an `href` attribute.
  Object.defineProperty(Document.prototype, 'links', {
    get: function () {
      return typeof zipHost.__zipDocumentLinks === 'function'
        ? zipHost.__zipDocumentLinks(this)
        : null;
    },
    configurable: true,
  });
  // `document.embeds` and `document.plugins` are the same live collection of
  // the embed elements of the document.
  Object.defineProperty(Document.prototype, 'embeds', {
    get: function () {
      return typeof zipHost.__zipDocumentEmbeds === 'function'
        ? zipHost.__zipDocumentEmbeds(this)
        : null;
    },
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'plugins', {
    get: function () {
      return typeof zipHost.__zipDocumentEmbeds === 'function'
        ? zipHost.__zipDocumentEmbeds(this)
        : null;
    },
    configurable: true,
  });
  // `document.applets` is the live collection of obsolete applet elements.
  Object.defineProperty(Document.prototype, 'applets', {
    get: function () {
      return typeof zipHost.__zipDocumentApplets === 'function'
        ? zipHost.__zipDocumentApplets(this)
        : null;
    },
    configurable: true,
  });
  // `document.anchors` is the live collection of `a` elements that hold a
  // `name` attribute.
  Object.defineProperty(Document.prototype, 'anchors', {
    get: function () {
      return typeof zipHost.__zipDocumentAnchors === 'function'
        ? zipHost.__zipDocumentAnchors(this)
        : null;
    },
    configurable: true,
  });
}
