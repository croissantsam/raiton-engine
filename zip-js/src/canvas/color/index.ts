// Entry point of the canvas bundle. The bundle is one IIFE script that the
// Rust module embeds with `include_str!`.

import { install } from './install';

const flag = globalThis as unknown as Record<string, unknown>;
if (flag['__zipCanvasClasses'] !== true) {
  flag['__zipCanvasClasses'] = true;
  install();
}
