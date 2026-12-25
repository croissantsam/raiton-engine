// Entry point of the Web Audio core bundle: `AudioBuffer`, `AudioParam` with
// its timeline, the channel mixing rules, the nodes, the contexts and the
// AudioWorklet. The bundle is one IIFE script that the Rust module embeds with
// `include_str!`.

import { installAudio } from './install';

installAudio();
