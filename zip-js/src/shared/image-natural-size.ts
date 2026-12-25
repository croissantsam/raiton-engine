// Shared hook that reads the intrinsic size of an image element.
//
// The canvas module owns the loaded image entries and registers its reader
// here when its entry runs. The interface and SVG layout modules read the
// size through `imageNaturalSize`; the hook is per realm.

export type ImageNaturalSize = { width: number; height: number } | null;

type ImageSizeReader = (element: unknown) => ImageNaturalSize;

let reader: ImageSizeReader | null = null;

/** Registers the image size reader of this realm. */
export function setImageNaturalSizeReader(next: ImageSizeReader): void {
  reader = next;
}

/** Returns the intrinsic size of `element`, or null when it has none. */
export function imageNaturalSize(element: unknown): ImageNaturalSize {
  return reader === null ? null : reader(element);
}
