// The WebVTT entry of the object model: installs the cue and track classes.

import { installCueAccessors, TextTrackCue, VTTCue, VTTRegion } from './cues';
import { installTrackAccessors, TextTrack, TextTrackCueList, TextTrackList } from './tracks';
import { INTERNAL, installGlobal } from './support';

type CtorLike = { prototype: object };

function installAccessors(): void {
  installCueAccessors();
  installTrackAccessors();
}

export { INTERNAL, installGlobal };
export { defineAttribute, defineElementAttribute } from './support';
export { TextTrackCue, VTTCue, VTTRegion } from './cues';
export {
  TextTrack,
  TextTrackCueList,
  TextTrackList,
  addTrackToList,
  makeTextTrack,
  makeTextTrackList,
  refreshTrackActiveCues,
  trackListOf,
} from './tracks';

export function installObjects(): void {
  installAccessors();
  installGlobal('TextTrackCue', TextTrackCue);
  installGlobal('VTTCue', VTTCue);
  installGlobal('VTTRegion', VTTRegion);
  installGlobal('TextTrackCueList', TextTrackCueList);
  installGlobal('TextTrackList', TextTrackList);
  installGlobal('TextTrack', TextTrack);
  const vttCue = VTTCue as unknown as CtorLike;
  const region = VTTRegion as unknown as CtorLike;
  Object.defineProperties(vttCue, {
    length: { value: 3, configurable: true },
  });
  Object.defineProperties(region, {
    length: { value: 0, configurable: true },
  });
}
