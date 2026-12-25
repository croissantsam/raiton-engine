// The cue objects: `TextTrackCue`, `VTTCue` and `VTTRegion`, with their
// WebIDL attributes and conversions.

import { cueTextToFragment } from './cue-html';
import type { TextTrack } from './tracks';
import {
  INTERNAL,
  brand,
  defineAttribute,
  defineTag,
  domError,
  enumValue,
  toDouble,
  toFiniteEnd,
  toPercentage,
} from './support';

const ALIGN_VALUES = ['start', 'center', 'end', 'left', 'right'] as const;
const LINE_ALIGN_VALUES = ['start', 'center', 'end'] as const;
const POSITION_ALIGN_VALUES = ['line-left', 'center', 'line-right', 'auto'] as const;
const DIRECTION_VALUES = ['', 'rl', 'lr'] as const;
const SCROLL_VALUES = ['', 'up'] as const;
const TRACK_MODES = ['disabled', 'hidden', 'showing'] as const;

function setLineValue(cue: VTTCue, value: unknown): void {
  if (value === 'auto') {
    cue.__zipLine = 'auto';
    return;
  }
  cue.__zipLine = toDouble(value, 'line');
}

function setPositionValue(cue: VTTCue, value: unknown): void {
  if (value === 'auto') {
    cue.__zipPosition = 'auto';
    return;
  }
  cue.__zipPosition = toPercentage(value, 'position');
}

export class TextTrackCue extends EventTarget {
  declare __zipStartTime: number;
  declare __zipEndTime: number;
  declare __zipId: string;
  declare __zipPauseOnExit: boolean;
  declare __zipTrack: TextTrack | null;
  declare __zipOnEnter: unknown;
  declare __zipOnExit: unknown;

  constructor(token?: symbol) {
    super();
    if (token !== INTERNAL) {
      throw new TypeError('Illegal constructor');
    }
    brand(this);
    this.__zipStartTime = 0;
    this.__zipEndTime = 0;
    this.__zipId = '';
    this.__zipPauseOnExit = false;
    this.__zipTrack = null;
    this.__zipOnEnter = null;
    this.__zipOnExit = null;
  }
}

export class VTTCue extends TextTrackCue {
  declare __zipText: string;
  declare __zipRegion: VTTRegion | null;
  declare __zipVertical: string;
  declare __zipSnapToLines: boolean;
  declare __zipLine: number | 'auto';
  declare __zipLineAlign: string;
  declare __zipPosition: number | 'auto';
  declare __zipPositionAlign: string;
  declare __zipSize: number;
  declare __zipAlign: string;

  constructor(startTime: number, endTime: number, text: string) {
    super(INTERNAL);
    if (arguments.length < 3) {
      throw new TypeError("Failed to construct 'VTTCue': 3 arguments required");
    }
    this.__zipStartTime = toDouble(startTime as unknown, 'startTime');
    this.__zipEndTime = toFiniteEnd(endTime as unknown, 'endTime');
    this.__zipText = String(text as unknown);
    this.__zipRegion = null;
    this.__zipVertical = '';
    this.__zipSnapToLines = true;
    this.__zipLine = 'auto';
    this.__zipLineAlign = 'start';
    this.__zipPosition = 'auto';
    this.__zipPositionAlign = 'auto';
    this.__zipSize = 100;
    this.__zipAlign = 'center';
  }

  getCueAsHTML(): DocumentFragment {
    if (!(this instanceof VTTCue)) {
      throw new TypeError('Illegal invocation');
    }
    return cueTextToFragment(this.__zipText);
  }
}

export class VTTRegion {
  declare __zipId: string;
  declare __zipWidth: number;
  declare __zipLines: number;
  declare __zipRegionAnchorX: number;
  declare __zipRegionAnchorY: number;
  declare __zipViewportAnchorX: number;
  declare __zipViewportAnchorY: number;
  declare __zipScroll: string;

  constructor() {
    brand(this);
    this.__zipId = '';
    this.__zipWidth = 100;
    this.__zipLines = 3;
    this.__zipRegionAnchorX = 0;
    this.__zipRegionAnchorY = 100;
    this.__zipViewportAnchorX = 0;
    this.__zipViewportAnchorY = 100;
    this.__zipScroll = '';
  }
}

export function installCueAccessors(): void {
  defineTag(TextTrackCue.prototype, 'TextTrackCue');
  defineTag(VTTCue.prototype, 'VTTCue');
  defineTag(VTTRegion.prototype, 'VTTRegion');
  defineAttribute(
    TextTrackCue.prototype,
    'startTime',
    function (this: unknown) {
      return (this as TextTrackCue).__zipStartTime;
    },
    function (this: unknown, value: unknown) {
      const cue = this as TextTrackCue;
      cue.__zipStartTime = toDouble(value, 'startTime');
    },
  );
  defineAttribute(
    TextTrackCue.prototype,
    'endTime',
    function (this: unknown) {
      return (this as TextTrackCue).__zipEndTime;
    },
    function (this: unknown, value: unknown) {
      const cue = this as TextTrackCue;
      cue.__zipEndTime = toFiniteEnd(value, 'endTime');
    },
  );
  defineAttribute(
    TextTrackCue.prototype,
    'id',
    function (this: unknown) {
      return (this as TextTrackCue).__zipId;
    },
    function (this: unknown, value: unknown) {
      (this as TextTrackCue).__zipId = String(value);
    },
  );
  defineAttribute(
    TextTrackCue.prototype,
    'pauseOnExit',
    function (this: unknown) {
      return (this as TextTrackCue).__zipPauseOnExit;
    },
    function (this: unknown, value: unknown) {
      (this as TextTrackCue).__zipPauseOnExit = Boolean(value);
    },
  );
  defineAttribute(TextTrackCue.prototype, 'track', function (this: unknown) {
    return (this as TextTrackCue).__zipTrack;
  });
  Object.defineProperty(VTTCue.prototype, 'getCueAsHTML', {
    value: VTTCue.prototype.getCueAsHTML,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  defineAttribute(
    TextTrackCue.prototype,
    'onenter',
    function (this: unknown) {
      return (this as TextTrackCue).__zipOnEnter;
    },
    function (this: unknown, value: unknown) {
      (this as TextTrackCue).__zipOnEnter = typeof value === 'function' ? value : null;
    },
  );
  defineAttribute(
    TextTrackCue.prototype,
    'onexit',
    function (this: unknown) {
      return (this as TextTrackCue).__zipOnExit;
    },
    function (this: unknown, value: unknown) {
      (this as TextTrackCue).__zipOnExit = typeof value === 'function' ? value : null;
    },
  );

  defineAttribute(
    VTTCue.prototype,
    'region',
    function (this: unknown) {
      return (this as VTTCue).__zipRegion;
    },
    function (this: unknown, value: unknown) {
      const cue = this as VTTCue;
      if (value === null) {
        cue.__zipRegion = null;
        return;
      }
      if (!(value instanceof VTTRegion)) {
        throw new TypeError("Failed to set 'region': the value is not a VTTRegion");
      }
      cue.__zipRegion = value;
    },
  );
  defineAttribute(
    VTTCue.prototype,
    'vertical',
    function (this: unknown) {
      return (this as VTTCue).__zipVertical;
    },
    function (this: unknown, value: unknown) {
      const cue = this as VTTCue;
      cue.__zipVertical = enumValue(value, DIRECTION_VALUES, cue.__zipVertical);
    },
  );
  defineAttribute(
    VTTCue.prototype,
    'snapToLines',
    function (this: unknown) {
      return (this as VTTCue).__zipSnapToLines;
    },
    function (this: unknown, value: unknown) {
      (this as VTTCue).__zipSnapToLines = Boolean(value);
    },
  );
  defineAttribute(
    VTTCue.prototype,
    'line',
    function (this: unknown) {
      return (this as VTTCue).__zipLine;
    },
    function (this: unknown, value: unknown) {
      setLineValue(this as VTTCue, value);
    },
  );
  defineAttribute(
    VTTCue.prototype,
    'lineAlign',
    function (this: unknown) {
      return (this as VTTCue).__zipLineAlign;
    },
    function (this: unknown, value: unknown) {
      const cue = this as VTTCue;
      cue.__zipLineAlign = enumValue(value, LINE_ALIGN_VALUES, cue.__zipLineAlign);
    },
  );
  defineAttribute(
    VTTCue.prototype,
    'position',
    function (this: unknown) {
      return (this as VTTCue).__zipPosition;
    },
    function (this: unknown, value: unknown) {
      setPositionValue(this as VTTCue, value);
    },
  );
  defineAttribute(
    VTTCue.prototype,
    'positionAlign',
    function (this: unknown) {
      return (this as VTTCue).__zipPositionAlign;
    },
    function (this: unknown, value: unknown) {
      const cue = this as VTTCue;
      cue.__zipPositionAlign = enumValue(value, POSITION_ALIGN_VALUES, cue.__zipPositionAlign);
    },
  );
  defineAttribute(
    VTTCue.prototype,
    'size',
    function (this: unknown) {
      return (this as VTTCue).__zipSize;
    },
    function (this: unknown, value: unknown) {
      (this as VTTCue).__zipSize = toPercentage(value, 'size');
    },
  );
  defineAttribute(
    VTTCue.prototype,
    'align',
    function (this: unknown) {
      return (this as VTTCue).__zipAlign;
    },
    function (this: unknown, value: unknown) {
      const cue = this as VTTCue;
      cue.__zipAlign = enumValue(value, ALIGN_VALUES, cue.__zipAlign);
    },
  );
  defineAttribute(
    VTTCue.prototype,
    'text',
    function (this: unknown) {
      return (this as VTTCue).__zipText;
    },
    function (this: unknown, value: unknown) {
      (this as VTTCue).__zipText = String(value);
    },
  );

  defineAttribute(
    VTTRegion.prototype,
    'id',
    function (this: unknown) {
      return (this as VTTRegion).__zipId;
    },
    function (this: unknown, value: unknown) {
      (this as VTTRegion).__zipId = String(value);
    },
  );
  defineAttribute(
    VTTRegion.prototype,
    'width',
    function (this: unknown) {
      return (this as VTTRegion).__zipWidth;
    },
    function (this: unknown, value: unknown) {
      (this as VTTRegion).__zipWidth = toPercentage(value, 'width');
    },
  );
  defineAttribute(
    VTTRegion.prototype,
    'lines',
    function (this: unknown) {
      return (this as VTTRegion).__zipLines;
    },
    function (this: unknown, value: unknown) {
      (this as VTTRegion).__zipLines = Number(value) >>> 0;
    },
  );
  defineAttribute(
    VTTRegion.prototype,
    'regionAnchorX',
    function (this: unknown) {
      return (this as VTTRegion).__zipRegionAnchorX;
    },
    function (this: unknown, value: unknown) {
      (this as VTTRegion).__zipRegionAnchorX = toPercentage(value, 'regionAnchorX');
    },
  );
  defineAttribute(
    VTTRegion.prototype,
    'regionAnchorY',
    function (this: unknown) {
      return (this as VTTRegion).__zipRegionAnchorY;
    },
    function (this: unknown, value: unknown) {
      (this as VTTRegion).__zipRegionAnchorY = toPercentage(value, 'regionAnchorY');
    },
  );
  defineAttribute(
    VTTRegion.prototype,
    'viewportAnchorX',
    function (this: unknown) {
      return (this as VTTRegion).__zipViewportAnchorX;
    },
    function (this: unknown, value: unknown) {
      (this as VTTRegion).__zipViewportAnchorX = toPercentage(value, 'viewportAnchorX');
    },
  );
  defineAttribute(
    VTTRegion.prototype,
    'viewportAnchorY',
    function (this: unknown) {
      return (this as VTTRegion).__zipViewportAnchorY;
    },
    function (this: unknown, value: unknown) {
      (this as VTTRegion).__zipViewportAnchorY = toPercentage(value, 'viewportAnchorY');
    },
  );
  defineAttribute(
    VTTRegion.prototype,
    'scroll',
    function (this: unknown) {
      return (this as VTTRegion).__zipScroll;
    },
    function (this: unknown, value: unknown) {
      const region = this as VTTRegion;
      region.__zipScroll = enumValue(value, SCROLL_VALUES, region.__zipScroll);
    },
  );
}
