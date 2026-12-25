import { installWorklets, makeWorklet } from './worklet';

export function installPart4(): void {
  installWorklets();
  if ((globalThis.CSS as unknown as { paintWorklet?: unknown }).paintWorklet === undefined) {
    Object.defineProperty(globalThis.CSS, 'paintWorklet', {
      value: makeWorklet('paint'),
      enumerable: true,
      configurable: true,
    });
  }
  if ((globalThis.CSS as unknown as { layoutWorklet?: unknown }).layoutWorklet === undefined) {
    Object.defineProperty(globalThis.CSS, 'layoutWorklet', {
      value: makeWorklet('layout'),
      enumerable: true,
      configurable: true,
    });
  }
  if (
    (globalThis.CSS as unknown as { animationWorklet?: unknown }).animationWorklet === undefined
  ) {
    Object.defineProperty(globalThis.CSS, 'animationWorklet', {
      value: makeWorklet('animation'),
      enumerable: true,
      configurable: true,
    });
  }
}
