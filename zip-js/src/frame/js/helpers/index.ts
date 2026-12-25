// Entry point of the frame bundle. The bundle is one IIFE script that the
// Rust module embeds with `include_str!`.

import { install } from './install';

const flag = globalThis as unknown as Record<string, unknown>;
if (flag['__zipFrameClasses'] !== true) {
  flag['__zipFrameClasses'] = true;
  install();
}
