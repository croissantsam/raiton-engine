// Viewport properties of a popup window proxy: `visualViewport`, the size
// getters and `resizeTo`. A popup is not the realm of the page, so its resize
// event goes to the proxy listeners that the window installed.

import { setViewportSize, viewportOf } from '../../shared/viewport';
import { createVisualViewport } from '../../viewport/js/core/viewport';

type Handler = { handleEvent?: (this: unknown, event: unknown) => unknown };

export function setupPopupViewport(
  proxy: Record<string, unknown>,
  listenersOf: (type: string) => unknown[],
): void {
  Object.defineProperty(proxy, 'visualViewport', {
    get: function (): unknown {
      if (proxy['__zipVisualViewport'] === undefined) {
        proxy['__zipVisualViewport'] = createVisualViewport(proxy);
      }
      return proxy['__zipVisualViewport'];
    },
    enumerable: true,
    configurable: true,
  });
  function defineSize(name: string): void {
    var height = name === 'innerHeight' || name === 'outerHeight';
    Object.defineProperty(proxy, name, {
      get: function (): number {
        return viewportOf(proxy)[height ? 'height' : 'width'];
      },
      enumerable: true,
      configurable: true,
    });
  }
  ['innerWidth', 'outerWidth', 'innerHeight', 'outerHeight'].forEach(defineSize);
  Object.defineProperty(proxy, 'resizeTo', {
    value: function resizeTo(width: unknown, height: unknown): void {
      setViewportSize(proxy, Number(width), Number(height));
      dispatchResize(proxy, listenersOf);
    },
    writable: true,
    configurable: true,
  });
}

function dispatchResize(
  proxy: Record<string, unknown>,
  listenersOf: (type: string) => unknown[],
): void {
  var handler = proxy['__zipOnresize'];
  if (typeof handler === 'function') {
    try {
      (handler as (this: unknown, event: unknown) => unknown).call(proxy, new Event('resize'));
    } catch (error) {}
  }
  var list = listenersOf('resize').slice();
  for (var index = 0; index < list.length; index++) {
    var listener = list[index] as Handler | ((this: unknown, event: unknown) => unknown) | null;
    try {
      if (typeof listener === 'function') {
        listener.call(proxy, new Event('resize'));
      } else if (listener !== null && typeof listener.handleEvent === 'function') {
        listener.handleEvent(new Event('resize'));
      }
    } catch (error) {}
  }
  var visual = proxy['visualViewport'] as
    | { dispatchEvent?: (event: unknown) => boolean }
    | undefined;
  if (visual !== undefined && visual !== null && typeof visual.dispatchEvent === 'function') {
    visual.dispatchEvent(new Event('resize'));
  }
}
