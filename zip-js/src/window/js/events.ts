import { host as zipHost } from 'zip:host';
import { stopAllXhr } from '../../shared/xhr-stop';
import { defineReplaceable } from '../../shared/replaceable';
import { windowState } from '../../shared/window-state';
import type { WindowProxyState } from './window-events-types';
import { installAutofocusHooks } from './window-events-autofocus';
import { count } from './window-events-documents';
import { WindowProxy, windowProxy, installWindowProxy } from './window-events-proxy';
import { installWindowOpen } from './window-events-open';
import { installNavigator } from './window-events-navigator';
import { installNamedProperties } from './window-events-named';

(function () {
  'use strict';

  if ((zipHost as unknown as { __zipWindowInstalled: boolean }).__zipWindowInstalled === true) {
    return;
  }
  (zipHost as unknown as { __zipWindowInstalled: boolean }).__zipWindowInstalled = true;

  var view = globalThis;
  var closedHere = false;

  installAutofocusHooks();
  installWindowProxy();

  Object.defineProperty(view, 'name', {
    get: function () {
      return String(zipHost.__zipWindowName());
    },
    set: function (value) {
      zipHost.__zipSetWindowName(String(value));
    },
    configurable: true,
  });

  Object.defineProperty(view, 'closed', {
    get: function () {
      if (closedHere) {
        return true;
      }
      return zipHost.__zipWindowClosed(-1) === true;
    },
    configurable: true,
  });

  Object.defineProperty(view, 'opener', {
    get: function () {
      // The getter of the page also serves a window proxy: called on one, it
      // answers the opener the proxy keeps inside it.
      if (this !== null && this !== undefined && this.__zipWindowId !== undefined) {
        return this.__zipWindowOpener;
      }
      var id = Number(zipHost.__zipWindowOpener());
      if (!(id >= 0)) {
        return null;
      }
      return windowProxy(
        new (WindowProxy as unknown as new (...args: unknown[]) => WindowProxyState)(
          id,
          '',
          '',
          null,
        ),
      );
    },
    configurable: true,
  });

  // The window globals that are [Replaceable]: a write replaces the accessor
  // with an own data property, and a non-configurable property makes it throw.
  ['self', 'top', 'parent'].forEach(function (name: string) {
    defineReplaceable(view, name, function () {
      return view;
    });
  });
  defineReplaceable(view, 'length', function () {
    if (typeof zipHost.__zipDocumentFrameCount === 'function') {
      return count(zipHost.__zipDocumentFrameCount());
    }
    return count(zipHost.__zipFrameCount());
  });

  installWindowOpen(view);

  Object.defineProperty(view, 'close', {
    value: function close() {
      closedHere = true;
      zipHost.__zipWindowClose(-1);
      try {
        if (typeof (globalThis as { dispatchEvent?: unknown }).dispatchEvent === 'function') {
          var hideEvent = new Event('pagehide');
          Object.defineProperty(hideEvent, 'persisted', { value: false, configurable: true });
          globalThis.dispatchEvent(hideEvent);
          globalThis.dispatchEvent(new Event('unload'));
        }
      } catch (error) {}
    },
    writable: true,
    configurable: true,
  });

  installNavigator();
  installNamedProperties();

  // `window.stop()` stops the open loads of the document; the asynchronous
  // requests of the page receive their abort events in a later task.
  Object.defineProperty(view, 'stop', {
    value: function stop() {
      stopAllXhr();
      if (typeof windowState(globalThis)['navigationStop'] === 'function') {
        (windowState(globalThis)['navigationStop'] as (...args: unknown[]) => unknown)();
      }
    },
    writable: true,
    configurable: true,
  });

  // Obsolete methods that must do nothing and return undefined.
  Object.defineProperty(view, 'captureEvents', {
    value: function captureEvents() {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(view, 'releaseEvents', {
    value: function releaseEvents() {},
    writable: true,
    configurable: true,
  });

  // `window.external` is an own property of the window whose obsolete search
  // provider methods are no-ops that return undefined.
  Object.defineProperty(view, 'external', {
    value: {
      AddSearchProvider: function AddSearchProvider() {},
      IsSearchProviderInstalled: function IsSearchProviderInstalled() {},
    },
    writable: true,
    configurable: true,
  });
})();
