// Hooks of the live HTML and XML parsers.
//
// Rust calls these zero-argument host functions at the parser checkpoints. They
// forward to the page modules that own the behavior: the parser state, custom
// element upgrades, CSP handler checks, document connection, stylesheet
// processing and the end of the parse.
import { host as zipHost } from 'zip:host';
import { windowState } from '../shared/window-state';

(function () {
  'use strict';

  interface LiveHost {
    __zipBeginParse?: () => void;
    __zipEndParse?: () => void;
    __zipCustomElementUpgrade?: (elements: unknown[]) => void;
    __zipCSPCheckDocumentHandlers?: (document_: unknown) => void;
    __zipDocumentConnected?: (document_: unknown) => void;
    __zipLiveBeginParse?: () => void;
    __zipLiveEndParse?: () => void;
    __zipLiveUpgradeSelects?: () => void;
    __zipLiveCheckCSP?: () => void;
    __zipLiveDocumentConnected?: () => void;
    __zipLiveProcessDocumentStylesheets?: () => void;
  }

  var host = zipHost as unknown as LiveHost;

  host.__zipLiveBeginParse = function (): void {
    if (typeof host.__zipBeginParse === 'function') host.__zipBeginParse();
  };
  host.__zipLiveEndParse = function (): void {
    if (typeof host.__zipEndParse === 'function') host.__zipEndParse();
  };
  host.__zipLiveUpgradeSelects = function (): void {
    if (typeof host.__zipCustomElementUpgrade !== 'function') return;
    var document_ = (globalThis as unknown as { document?: Document }).document;
    if (!document_) return;
    var selects = document_.querySelectorAll('select');
    if (selects.length > 0) host.__zipCustomElementUpgrade(Array.from(selects));
  };
  host.__zipLiveCheckCSP = function (): void {
    if (typeof host.__zipCSPCheckDocumentHandlers !== 'function') return;
    host.__zipCSPCheckDocumentHandlers((globalThis as unknown as { document?: Document }).document);
  };
  host.__zipLiveDocumentConnected = function (): void {
    if (typeof host.__zipDocumentConnected !== 'function') return;
    host.__zipDocumentConnected((globalThis as unknown as { document?: Document }).document);
  };
  host.__zipLiveProcessDocumentStylesheets = function (): void {
    var state = windowState(globalThis);
    var process = state['processDocumentStylesheets'];
    if (typeof process === 'function') {
      (process as (document_: unknown) => void)(
        (globalThis as unknown as { document?: Document }).document,
      );
    }
  };
})();
