// The link between a frame element and the viewport of its document.
//
// The frame module registers one sync function per frame element; a geometry
// read of the frame element calls it, so a style change that resizes the frame
// reaches the frame window's viewport and fires its resize event.

var SYNC = new WeakMap<object, () => void>();

export function registerFrameViewport(frame: object, sync: () => void): void {
  SYNC.set(frame, sync);
}

export function syncFrameViewport(element: unknown): void {
  if (element === null || typeof element !== 'object') return;
  var sync = SYNC.get(element as object);
  if (sync !== undefined) sync();
}
