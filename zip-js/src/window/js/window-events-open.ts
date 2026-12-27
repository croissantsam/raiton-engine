import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
import type { WindowProxyState } from './window-events-types';
import { WindowProxy, windowProxy } from './window-events-proxy';

export function installWindowOpen(view: typeof globalThis): void {
  // The four target keywords, and only them: any other name that starts with
  // `_` names a window, so `_current` is a normal name.
  var RESERVED_TARGETS: Record<string, boolean> = {
    _blank: true,
    _self: true,
    _parent: true,
    _top: true,
  };
  // A named window that this page opened answers the same proxy object on a
  // later call with the same name, as a browsing context group does.
  var OPENED: Record<string, WindowProxyState> = Object.create(null) as Record<
    string,
    WindowProxyState
  >;

  Object.defineProperty(view, 'open', {
    value: function open(url: unknown, target: unknown, features: unknown) {
      if (typeof zipHost.__zipUnloading === 'function' && zipHost.__zipUnloading()) {
        return null;
      }
      var href = url === undefined || url === null ? 'about:blank' : String(url);
      var name = target === undefined || target === null ? '_blank' : String(target);
      var windowFeatures = features === undefined || features === null ? '' : String(features);
      var lowered = name.toLowerCase();
      var trimmedHref = href.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
      if (trimmedHref.slice(0, 11).toLowerCase() === 'javascript:') {
        var cspDocument = globalThis.document || null;
        if (
          cspDocument &&
          typeof zipHost.__zipCSPAllowInline === 'function' &&
          zipHost.__zipCSPAllowInline(cspDocument, 'javascript', null, trimmedHref, {
            sample: trimmedHref,
          }) === false
        ) {
          return null;
        }
        var jsSource = trimmedHref.slice(11);
        try {
          jsSource = decodeURIComponent(jsSource);
        } catch (error) {}
        try {
          var trusted = windowState(globalThis)['evalTrusted'];
          if (typeof trusted === 'function') {
            var openerFunction = trusted('(function(opener){' + jsSource + '\n})');
            if (typeof openerFunction === 'function') {
              openerFunction.call(view, view);
            }
          } else {
            (0, eval)(jsSource);
          }
        } catch (error) {}
        return view;
      }
      if (RESERVED_TARGETS[lowered] === true) {
        // With no parent, `_self`, `_parent` and `_top` all name this window.
        if (lowered !== '_blank') {
          var targetWindow = view;
          if (lowered === '_parent' && view.parent && (view.parent as unknown) !== view) {
            targetWindow = view.parent as unknown as typeof view;
          } else if (lowered === '_top' && view.top && (view.top as unknown) !== view) {
            targetWindow = view.top as unknown as typeof view;
          }
          if (
            targetWindow !== view &&
            typeof windowState(targetWindow)['navigationNavigate'] === 'function'
          ) {
            var targetHref = href;
            try {
              if (
                typeof globalThis.location === 'object' &&
                globalThis.location !== null &&
                typeof globalThis.location.href === 'string' &&
                globalThis.location.href !== ''
              ) {
                targetHref = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            (windowState(targetWindow)['navigationNavigate'] as (...args: unknown[]) => unknown)(
              targetHref,
              {
                type: 'push',
                forcePush: true,
                carryState: true,
                userInitiated: false,
                sourceElement: null,
              },
            );
          } else if (
            typeof windowState(view)['navigationNavigate'] === 'function' &&
            url !== undefined &&
            url !== null
          ) {
            var selfHref = href;
            try {
              if (
                typeof globalThis.location === 'object' &&
                globalThis.location !== null &&
                typeof globalThis.location.href === 'string' &&
                globalThis.location.href !== ''
              ) {
                selfHref = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            (windowState(view)['navigationNavigate'] as (...args: unknown[]) => unknown)(selfHref, {
              type: 'push',
              forcePush: true,
              carryState: true,
              userInitiated: false,
              sourceElement: null,
            });
          }
          return targetWindow;
        }
      } else {
        var opened = OPENED[name];
        if (opened !== undefined && opened.closed !== true) return opened;
        if (name !== '' && typeof zipHost.__zipFrameWindowByName === 'function') {
          var frameWindow = zipHost.__zipFrameWindowByName(name) as unknown as
            | {
                __zipNavigationNavigate?: (href: string, options: Record<string, unknown>) => void;
                location?: { href: string };
              }
            | null
            | undefined;
          if (frameWindow !== null && frameWindow !== undefined) {
            var absolute = href;
            try {
              if (
                typeof globalThis.location === 'object' &&
                globalThis.location !== null &&
                typeof globalThis.location.href === 'string' &&
                globalThis.location.href !== ''
              ) {
                absolute = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            if (typeof windowState(frameWindow)['navigationNavigate'] === 'function') {
              (windowState(frameWindow)['navigationNavigate'] as (...args: unknown[]) => unknown)(
                absolute,
                {
                  type: 'push',
                  forcePush: true,
                  carryState: true,
                  userInitiated: false,
                  sourceElement: null,
                },
              );
            } else if (frameWindow.location) {
              frameWindow.location.href = absolute;
            }
            return frameWindow;
          }
        }
      }
      // A host can open a normal popup as its own frame document. The hook is
      // absent in a page realm that a host drives, and in the suite it gives
      // the popup a real document, bounds and screen state.
      var popupHook = windowState(globalThis)['openPopupWindow'];
      if (
        typeof popupHook === 'function' &&
        href !== '' &&
        !/^(javascript:|about:|data:|blob:)/i.test(href)
      ) {
        var hooked = (popupHook as (url: unknown, features: unknown, opener: unknown) => unknown)(
          href,
          windowFeatures,
          view,
        );
        if (hooked !== null && hooked !== undefined) return hooked;
      }
      var id = Number(zipHost.__zipWindowOpen(href, name, windowFeatures));
      if (!(id >= 0)) {
        return null;
      }
      // A reserved target such as `_blank` never names a window.
      var windowName = lowered === '_blank' ? '' : name;
      var proxy = windowProxy(
        new (WindowProxy as unknown as new (...args: unknown[]) => WindowProxyState)(
          id,
          href,
          windowName,
          view,
        ),
      );
      if (lowered !== '_blank') OPENED[name] = proxy;
      return proxy;
    },
    writable: true,
    configurable: true,
  });
  // `document.open(url, name, features)` calls the real `window.open` steps,
  // not a page function that later replaces the global property.
  var realOpen = view.open;
  Object.defineProperty(view, '__zipWindowOpenMethod', {
    value: realOpen,
    configurable: true,
  });

  // Opens or reuses the top-level window that a form submission names with a
  // non-reserved target. The window remembers the referrer of the navigation
  // request that created it, as a form submission's request does.

  Object.defineProperty(view, '__zipOpenFormTarget', {
    value: function openFormTarget(
      target: unknown,
      href: unknown,
      referrer: unknown,
      policy: unknown,
    ) {
      var name = String(target);
      var opened = OPENED[name];
      if (opened !== undefined && opened.closed !== true) return opened;
      var id = Number(zipHost.__zipWindowOpen(href, name, ''));
      if (!(id >= 0)) return null;
      var proxy = windowProxy(
        new (WindowProxy as unknown as new (...args: unknown[]) => WindowProxyState)(
          id,
          href,
          name,
          view,
          referrer,
          policy,
        ),
      );
      OPENED[name] = proxy;
      return proxy;
    },
    writable: false,
    configurable: true,
  });
}
