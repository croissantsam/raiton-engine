// Entry point of the `Observable` bundle. The bundle is one IIFE script that
// the Rust module embeds with `include_str!`.

import { install } from './js/install';

install();
