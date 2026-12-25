// The viewport of a frame window.
//
// The viewport of a frame is the content box of its frame element: the
// computed width and height, or the width and height attributes, or the 300
// by 150 default of an iframe. A `display: none` frame has a zero size. A
// geometry read of the frame element calls the sync function, so a style
// change that resizes the frame reaches the frame window's viewport and sends
// its resize event.

import { windowState } from '../../../shared/window-state';
import { registerFrameViewport } from '../../../shared/frame-viewport';
import { dispatchViewportResize, setViewportSize } from '../../../shared/viewport';
import { plainGet } from './state';
import type { FrameElement } from './types';

export function installFrameViewport(frame: FrameElement, window_: unknown): void {
  function frameViewportSize(): { width: number; height: number } {
    var width = 300;
    var height = 150;
    var hasWidth = false;
    var hasHeight = false;
    try {
      var frameStyle = globalThis.getComputedStyle(frame);
      if (String(frameStyle.display).toLowerCase() === 'none') {
        return { width: 0, height: 0 };
      }
      var computedWidth = parseFloat(frameStyle.width);
      var computedHeight = parseFloat(frameStyle.height);
      if (isFinite(computedWidth) && computedWidth >= 0) {
        width = computedWidth;
        hasWidth = true;
      }
      if (isFinite(computedHeight) && computedHeight >= 0) {
        height = computedHeight;
        hasHeight = true;
      }
    } catch (error) {}
    if (!hasWidth) {
      var attributeWidth = parseFloat(String(plainGet(frame, 'width') ?? ''));
      if (isFinite(attributeWidth) && attributeWidth >= 0) width = attributeWidth;
    }
    if (!hasHeight) {
      var attributeHeight = parseFloat(String(plainGet(frame, 'height') ?? ''));
      if (isFinite(attributeHeight) && attributeHeight >= 0) height = attributeHeight;
    }
    return { width: width, height: height };
  }
  var initialViewport = frameViewportSize();
  setViewportSize(window_, initialViewport.width, initialViewport.height);
  registerFrameViewport(frame, function (): void {
    var size = frameViewportSize();
    var record = windowState(window_);
    var previous = record['viewport'] as { width: number; height: number } | undefined;
    var oldWidth = previous === undefined ? initialViewport.width : previous.width;
    var oldHeight = previous === undefined ? initialViewport.height : previous.height;
    if (oldWidth === size.width && oldHeight === size.height) return;
    setViewportSize(window_, size.width, size.height);
    setTimeout(function (): void {
      dispatchViewportResize(window_);
    }, 0);
  });
}
