// Entry point of the WebVTT bundle. The Rust module embeds this bundle and
// runs it once per page and frame realm.

import { host as zipHost } from 'zip:host';
import { installObjects } from './objects';
import { updateTextTracksAt } from './tracks';
import { installTracks } from './track';

function install(): void {
  installObjects();
  installTracks();
  (zipHost as unknown as { __zipUpdateMediaTracks?: unknown }).__zipUpdateMediaTracks = function (
    media: unknown,
    time: unknown,
  ) {
    if (media !== null && media !== undefined && typeof media === 'object') {
      updateTextTracksAt(media, Number(time));
    }
  };
}

install();
