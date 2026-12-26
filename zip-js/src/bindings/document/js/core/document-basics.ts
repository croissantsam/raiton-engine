import { host as zipHost } from 'zip:host';
import { Document } from './document-class';
import { svgElementFromPoint, svgElementsFromPoint } from '../../../../shared/svg-hit';
import { windowState } from '../../../../shared/window-state';

export function installDocumentBasics(): void {
  // Page visibility state: the engine has no host window, so the default is a
  // visible page. The WPT harness driver minimizes and restores the page
  // through `documentVisibilitySet` on the window state.
  Object.defineProperty(Document.prototype, 'hidden', {
    get: function (): boolean {
      return windowState(globalThis)['documentHidden'] === true;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'visibilityState', {
    get: function (): string {
      return windowState(globalThis)['documentHidden'] === true ? 'hidden' : 'visible';
    },
    enumerable: true,
    configurable: true,
  });
  var visibilityState = windowState(globalThis);
  visibilityState['documentVisibilitySet'] = function (hidden: unknown): void {
    var next = hidden === true;
    if ((visibilityState['documentHidden'] === true) === next) return;
    visibilityState['documentHidden'] = next;
    var document_ = (globalThis as unknown as { document?: unknown }).document as
      | { dispatchEvent?: (event: unknown) => boolean }
      | undefined;
    if (document_ !== undefined && typeof document_.dispatchEvent === 'function') {
      try {
        var EventCtor = (globalThis as unknown as { Event: new (type: string) => unknown }).Event;
        document_.dispatchEvent(new EventCtor('visibilitychange'));
      } catch (error) {}
    }
    if (!next && typeof visibilityState['sensorsVisibilityRestored'] === 'function') {
      try {
        (visibilityState['sensorsVisibilityRestored'] as () => void)();
      } catch (error) {}
    }
  };
  Object.setPrototypeOf(Document.prototype, Node.prototype);
  Object.defineProperty(Document.prototype, Symbol.toStringTag, {
    value: 'Document',
    configurable: true,
  });
  // `document.caretPositionFromPoint` and `caretRangeFromPoint` read the
  // SVG text layout of the page when a text element is under the point.
  Object.defineProperty(Document.prototype, 'caretPositionFromPoint', {
    value: function (x: unknown, y: unknown) {
      if (typeof zipHost.__zipSvgCaretFromPoint !== 'function') return null;
      return zipHost.__zipSvgCaretFromPoint(Number(x), Number(y));
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'caretRangeFromPoint', {
    value: function (this: Document, x: unknown, y: unknown) {
      if (typeof zipHost.__zipSvgCaretFromPoint !== 'function') return null;
      var position = zipHost.__zipSvgCaretFromPoint(Number(x), Number(y)) as {
        offsetNode: Node;
        offset: number;
      } | null;
      if (position === null) return null;
      var range = this.createRange();
      range.setStart(position.offsetNode, position.offset);
      range.setEnd(position.offsetNode, position.offset);
      return range;
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'elementFromPoint', {
    value: function (this: Document, x: unknown, y: unknown) {
      return svgElementFromPoint(this, Number(x), Number(y));
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'elementsFromPoint', {
    value: function (this: Document, x: unknown, y: unknown) {
      return svgElementsFromPoint(this, Number(x), Number(y));
    },
    writable: true,
    configurable: true,
  });
  // `document.forms` is the live collection of the forms of the document.
  Object.defineProperty(Document.prototype, 'scrollingElement', {
    get: function (this: Document) {
      if (this.compatMode === 'BackCompat') return this.body || this.documentElement;
      return this.documentElement || this.body;
    },
    enumerable: true,
    configurable: true,
  });
  // `document.forms` is the live collection of the forms of the document.
  Object.defineProperty(Document.prototype, 'forms', {
    get: function (this: Document) {
      return zipHost.__zipDocumentForms(this);
    },
    configurable: true,
  });
  // `document.scripts` is the live collection of the script elements.
  Object.defineProperty(Document.prototype, 'scripts', {
    get: function (this: Document) {
      return zipHost.__zipDocumentScripts(this);
    },
    configurable: true,
  });
  // `document.all` is the legacy HTMLAllCollection of the document.
  Object.defineProperty(Document.prototype, 'all', {
    get: function (this: Document) {
      return typeof zipHost.__zipDocumentAll === 'function'
        ? zipHost.__zipDocumentAll(this)
        : undefined;
    },
    enumerable: true,
    configurable: true,
  });
  // `document.currentScript` is the script that is running right now, or null.
  Object.defineProperty(Document.prototype, 'currentScript', {
    get: function (this: Document) {
      return typeof zipHost.__zipCurrentScriptOf === 'function'
        ? zipHost.__zipCurrentScriptOf(this)
        : null;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'adoptedStyleSheets', {
    get: function (this: Document) {
      if (typeof zipHost.__zipGetAdoptedStyleSheets === 'function') {
        return zipHost.__zipGetAdoptedStyleSheets(this);
      }
      return [];
    },
    set: function (this: Document, value: unknown) {
      if (typeof zipHost.__zipSetAdoptedStyleSheets === 'function') {
        zipHost.__zipSetAdoptedStyleSheets(this, value);
      }
    },
    enumerable: true,
    configurable: true,
  });
  // `document.body` sits on the prototype where WebIDL puts it. The wrapper
  // keeps the store as an own accessor; this one gives a setter called with
  // the receiver as `this` the same check and the same write.
  Object.defineProperty(Document.prototype, 'body', {
    get: function (this: Document) {
      if (this === null || this === undefined || typeof this !== 'object' || this.nodeType !== 9) {
        throw new TypeError("Failed to execute 'body' on 'Document': Illegal invocation");
      }
      return (this as unknown as Record<string, unknown>)['__zip$body'];
    },
    set: function (this: Document, value: unknown) {
      if (this === null || this === undefined || typeof this !== 'object' || this.nodeType !== 9) {
        throw new TypeError("Failed to execute 'body' on 'Document': Illegal invocation");
      }
      (this as unknown as Record<string, unknown>)['__zip$body'] = value;
    },
    enumerable: true,
    configurable: true,
  });
  // Obsolete methods that must do nothing and return undefined.
  Object.defineProperty(Document.prototype, 'clear', {
    value: function clear() {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'captureEvents', {
    value: function captureEvents() {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'releaseEvents', {
    value: function releaseEvents() {},
    writable: true,
    configurable: true,
  });
  // `document.styleSheets` lists the active style sheets of the document.
  Object.defineProperty(Document.prototype, 'styleSheets', {
    get: function (this: Document) {
      return typeof zipHost.__zipDocumentStyleSheets === 'function'
        ? zipHost.__zipDocumentStyleSheets(this)
        : [];
    },
    enumerable: true,
    configurable: true,
  });
}
