import { host as zipHost } from 'zip:host';
import type { RangeStateLike } from './types';
import { sync } from './log';

function rangeZeroRect() {
  return {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: function () {
      return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 };
    },
  };
}
function rangeClientRect(range: RangeStateLike) {
  sync(range);
  var hook = zipHost.__zipSvgRangeClientRect as unknown as
    | ((
        ...args: unknown[]
      ) => { x: number; y: number; width: number; height: number } | null | undefined)
    | undefined;
  if (typeof hook === 'function') {
    try {
      var box = hook(
        range.__start.node,
        range.__start.offset,
        range.__end.node,
        range.__end.offset,
      );
      if (box !== null && box !== undefined) {
        return {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          top: box.y,
          left: box.x,
          right: box.x + box.width,
          bottom: box.y + box.height,
          toJSON: function () {
            return {
              x: this.x,
              y: this.y,
              width: this.width,
              height: this.height,
              top: this.top,
              left: this.left,
              right: this.right,
              bottom: this.bottom,
            };
          },
        };
      }
    } catch (error) {}
  }
  return rangeZeroRect();
}

export { rangeZeroRect, rangeClientRect };
