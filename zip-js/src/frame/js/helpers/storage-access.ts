// The storage access context of the document that starts a frame navigation.
//
// It is the top-level origin, the own origin and the access flag that the
// cookie jar uses for the cookies a navigation sends. A navigation the frame
// started carries the context of the old frame document, and a same-site
// navigation to the same origin keeps that document's access grant.
import { windowState } from '../../../shared/window-state';
import type { FrameElement } from './types';

export function frameStorageAccess(
  frame: FrameElement,
  url: string,
  pageUrl: string,
): [string, string, boolean] {
  // The storage access context of the document that starts the navigation:
  // its top-level origin, its own origin and whether it has access. The
  // cookie jar uses it for the cookies the navigation sends. A navigation the
  // frame started carries the context of the old frame document, because its
  // loader may run in another realm.
  var access: [string, string, boolean] = ['', '', false];
  var navigationContext = frame.__zipStorageAccessNavigation as
    | { topLevelOrigin?: unknown; origin?: unknown; hasAccess?: unknown }
    | null
    | undefined;
  try {
    delete frame.__zipStorageAccessNavigation;
  } catch (error) {}
  var previousContext = frame.__zipStorageAccessPrevious as
    | { topLevelOrigin?: unknown; origin?: unknown; hasAccess?: unknown }
    | null
    | undefined;
  try {
    delete frame.__zipStorageAccessPrevious;
  } catch (error) {}
  if (navigationContext && typeof navigationContext === 'object') {
    access = [
      String(navigationContext.topLevelOrigin || ''),
      String(navigationContext.origin || ''),
      navigationContext.hasAccess === true,
    ];
  } else {
    var accessState = windowState(globalThis);
    if (typeof accessState['storageAccessContext'] === 'function') {
      try {
        var accessContext = (
          accessState['storageAccessContext'] as () => {
            topLevelOrigin?: unknown;
            origin?: unknown;
            hasAccess?: unknown;
          }
        )();
        if (accessContext && typeof accessContext === 'object') {
          access = [
            String(accessContext.topLevelOrigin || ''),
            String(accessContext.origin || ''),
            accessContext.hasAccess === true,
          ];
        }
      } catch (error) {}
    }
  }
  // A same-site-initiated navigation to the same origin as the document it
  // replaces carries that document's storage access.
  if (
    previousContext &&
    typeof previousContext === 'object' &&
    previousContext.hasAccess === true &&
    typeof previousContext.origin === 'string' &&
    previousContext.origin !== ''
  ) {
    var targetOrigin = '';
    try {
      targetOrigin = new globalThis.URL(url, pageUrl || undefined).origin;
    } catch (error) {}
    var sameSiteInitiator = false;
    try {
      var initiatorUrl = new globalThis.URL(access[1]);
      var previousUrl = new globalThis.URL(previousContext.origin);
      if (initiatorUrl.protocol === previousUrl.protocol) {
        var left = initiatorUrl.hostname.toLowerCase();
        var right = previousUrl.hostname.toLowerCase();
        sameSiteInitiator =
          left === right || left.endsWith('.' + right) || right.endsWith('.' + left);
      }
    } catch (error) {}
    var selfInitiated = navigationContext !== null && navigationContext !== undefined;
    if (targetOrigin === previousContext.origin && (selfInitiated || sameSiteInitiator)) {
      access = [String(previousContext.topLevelOrigin || ''), previousContext.origin, true];
    }
  }
  return access;
}
