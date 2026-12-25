import { windowState } from '../../../shared/window-state';
import type { ConnView } from './types';

// A script error reaches the window `error` event, as an uncaught exception
// does. The current script is still set while the report runs, so a handler
// that reads `document.currentScript` sees the script that threw.
export function report(error: unknown, view: ConnView | null | undefined): void {
  var target = view !== null && view !== undefined ? (view as unknown as object) : globalThis;
  var handler = windowState(target)['reportException'];
  if (typeof handler === 'function') {
    try {
      (handler as (thrown: unknown) => void)(error);
      return;
    } catch (ignored) {}
  }
  if (typeof globalThis.reportError === 'function') {
    try {
      globalThis.reportError(error);
      return;
    } catch (ignored) {}
  }
  if (view !== null && view !== undefined && typeof view.reportError === 'function') {
    try {
      view.reportError(error);
    } catch (ignored) {}
  }
}
