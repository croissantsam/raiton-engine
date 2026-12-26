import { host as zipHost } from 'zip:host';
import { startImageLoad, startUseLoad } from './images';
import { SVG } from './parse-state';
import { externalSource, prepare, run } from './parser-scripts';
import { processMeta } from './referrer';
import { walk } from './tree';
import type { ConnNode } from './types';

type ZipConnectionNode = ConnNode;
type ZipConnectionNodeList = ArrayLike<ConnNode>;
type ZipConnectionGlobals = {
  __zipSuppressConnection?: boolean;
  __zipCustomElementsActive?: boolean;
};

export function installConnectionBridges(): void {
  (zipHost as unknown as ZipConnectionGlobals).__zipSuppressConnection = false;

  // Prepares the scripts under `nodes` after an insertion other than a plain
  // tree write. A disconnected script waits for its connection.
  (
    zipHost as unknown as {
      __zipPrepareScripts: (nodes: ZipConnectionNodeList | null | undefined) => void;
    }
  ).__zipPrepareScripts = function (nodes: ZipConnectionNodeList | null | undefined) {
    if (nodes === null || nodes === undefined) return;
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index], function (child) {
        if (child.nodeType === 1 && child.localName === 'script') {
          prepare(child);
        }
      });
    }
  };

  (
    zipHost as unknown as {
      __zipPostConnection: (
        parent: ZipConnectionNode | null | undefined,
        nodes: ZipConnectionNodeList | null | undefined,
      ) => void;
    }
  ).__zipPostConnection = function (
    parent: ZipConnectionNode | null | undefined,
    nodes: ZipConnectionNodeList | null | undefined,
  ) {
    if ((zipHost as unknown as ZipConnectionGlobals).__zipSuppressConnection === true) {
      return;
    }
    if (
      parent !== null &&
      parent !== undefined &&
      parent.nodeType === 1 &&
      parent.localName === 'script'
    ) {
      prepare(parent);
    }
    if (
      parent !== null &&
      parent !== undefined &&
      parent.nodeType === 1 &&
      parent.localName === 'style' &&
      typeof zipHost.__zipProcessStyle === 'function'
    ) {
      zipHost.__zipProcessStyle(parent, true);
    }
    if (nodes === null || nodes === undefined) {
      return;
    }
    var selectedContentInserted = (
      zipHost as unknown as {
        __zipSelectedContentInserted?: (nodes: ZipConnectionNodeList) => void;
      }
    ).__zipSelectedContentInserted;
    if (typeof selectedContentInserted === 'function') {
      selectedContentInserted(nodes);
    }
    var selectedContentPostConnection = (
      zipHost as unknown as {
        __zipSelectedContentPostConnection?: (node: ZipConnectionNode) => void;
      }
    ).__zipSelectedContentPostConnection;
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index], function (child) {
        if (typeof selectedContentPostConnection === 'function') {
          selectedContentPostConnection(child);
        }
        if (child.nodeType === 1) {
          var styleValue =
            typeof child.getAttribute === 'function' ? child.getAttribute('style') : null;
          if (
            styleValue !== null &&
            styleValue !== undefined &&
            typeof zipHost.__zipStyleAttributeSet === 'function' &&
            child.__zipCSPBlockedStyleAttr !== String(styleValue) &&
            child.__zipCSSOMStyleAttr !== String(styleValue)
          ) {
            zipHost.__zipStyleAttributeSet(child, 'style', String(styleValue));
          }
        }
        if (
          child.nodeType === 1 &&
          (child.localName === 'iframe' ||
            child.localName === 'frame' ||
            child.localName === 'object' ||
            child.localName === 'embed') &&
          typeof zipHost.__zipFrameInsert === 'function'
        ) {
          zipHost.__zipFrameInsert(child);
        }
        if (child.nodeType === 1 && child.localName === 'meta') {
          processMeta(child);
        }
        if (
          child.nodeType === 1 &&
          child.localName === 'link' &&
          typeof zipHost.__zipProcessLink === 'function'
        ) {
          zipHost.__zipProcessLink(child);
        }
        if (
          child.nodeType === 1 &&
          child.localName === 'style' &&
          typeof zipHost.__zipProcessStyle === 'function'
        ) {
          zipHost.__zipProcessStyle(child, true);
        }
        if (child.nodeType === 7 && typeof zipHost.__zipProcessStylesheetPI === 'function') {
          zipHost.__zipProcessStylesheetPI(child);
        }
        if (child.nodeType === 1 && child.localName === 'script') {
          prepare(child);
        }
        if (child.nodeType === 1 && typeof zipHost.__zipCSPCheckElementHandlers === 'function') {
          zipHost.__zipCSPCheckElementHandlers(child, false);
        }
        if (
          child.nodeType === 1 &&
          (child.localName === 'img' ||
            (child.localName === 'image' && child.namespaceURI === 'http://www.w3.org/2000/svg'))
        ) {
          startImageLoad(child);
        }
        if (child.nodeType === 1 && (child.localName === 'audio' || child.localName === 'video')) {
          if (typeof zipHost.__zipStartMediaLoad === 'function') {
            zipHost.__zipStartMediaLoad(child);
          }
        } else if (
          child.nodeType === 1 &&
          child.localName === 'track' &&
          typeof zipHost.__zipStartTrackLoad === 'function'
        ) {
          zipHost.__zipStartTrackLoad(child);
        } else if (
          child.nodeType === 1 &&
          child.localName === 'source' &&
          child.parentNode !== null &&
          child.parentNode !== undefined &&
          (child.parentNode.localName === 'audio' || child.parentNode.localName === 'video') &&
          typeof zipHost.__zipStartMediaLoad === 'function'
        ) {
          zipHost.__zipStartMediaLoad(child.parentNode);
        }
        if (
          child.nodeType === 1 &&
          child.localName === 'use' &&
          child.namespaceURI === 'http://www.w3.org/2000/svg'
        ) {
          startUseLoad(child);
        }
      });
    }
    // Elements that became connected upgrade and run `connectedCallback`.
    if (
      (zipHost as unknown as ZipConnectionGlobals).__zipCustomElementsActive === true &&
      typeof zipHost.__zipCustomElementConnected === 'function'
    ) {
      zipHost.__zipCustomElementConnected(nodes);
    }
  };

  // An attribute change of a script element can make it runnable: removing a
  // data-block `type` turns a connected script with a source into a classic
  // one, and the standard prepares that script now.
  (
    zipHost as unknown as {
      __zipScriptAttributeChanged: (node: ConnNode, name?: unknown) => void;
    }
  ).__zipScriptAttributeChanged = function (node: ConnNode, name?: unknown) {
    var attribute = name === undefined || name === null ? '' : String(name).toLowerCase();
    if ((attribute === 'type' || attribute === 'language') && externalSource(node) === null) {
      // An inline script waits for a text write before it runs: changing its
      // type alone does not prepare it.
      return;
    }
    prepare(node);
  };

  // Changing `name` or `content` of a connected referrer meta updates the
  // policy of its own document, as a new insertion does.
  (
    zipHost as unknown as { __zipMetaAttributeChanged: (node: ZipConnectionNode | null) => void }
  ).__zipMetaAttributeChanged = function (node: ZipConnectionNode | null) {
    if (
      node !== null &&
      typeof node === 'object' &&
      node.nodeType === 1 &&
      node.localName === 'meta' &&
      node.isConnected === true
    ) {
      processMeta(node);
    }
  };

  // `script.text` reflects the child text content of the script element, as
  // the HTML standard says. A parsed script keeps `Element.prototype`, so the
  // accessor goes there and checks the tag. Another element's `text` (the
  // obsolete `body.text`, for example) comes from the attribute reflection
  // module, which installed its accessor first; this one keeps it reachable
  // for every tag that is not a script.
  // (The accessor is installed after the node surface, so it reads the
  // `textContent` accessor that the bindings installed.)
  var previousText = Object.getOwnPropertyDescriptor(Element.prototype, 'text');
  var scriptTextDescriptor: PropertyDescriptor = {
    get: function (this: ConnNode) {
      if (this.localName !== 'script') {
        if (previousText !== undefined && typeof previousText.get === 'function') {
          return previousText.get.call(this);
        }
        return undefined;
      }
      var text = zipHost.__zipNodeRead(this, 'textContent');
      return typeof text === 'string' ? text : '';
    },
    set: function (this: ConnNode, value: unknown) {
      if (this.localName !== 'script') {
        if (previousText !== undefined && typeof previousText.set === 'function') {
          previousText.set.call(this, value);
        }
        return;
      }
      zipHost.__zipSetTextContent(this, value === null || value === undefined ? '' : String(value));
    },
    configurable: true,
    enumerable: true,
  };
  // `text` belongs to script and body, not to every Element: SVG elements
  // keep `Element.prototype`, so the accessor sits on the HTML prototypes.
  if (typeof globalThis.HTMLScriptElement === 'function') {
    Object.defineProperty(globalThis.HTMLScriptElement.prototype, 'text', scriptTextDescriptor);
  }
  if (previousText !== undefined && typeof globalThis.HTMLBodyElement === 'function') {
    Object.defineProperty(globalThis.HTMLBodyElement.prototype, 'text', previousText);
  }
  // The option element keeps its own `text` accessor on Element.prototype,
  // which returns undefined for every other tag.
}
