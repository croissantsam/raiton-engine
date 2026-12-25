// Shared hook between `XMLHttpRequest` and `window.stop()`.
//
// The XMLHttpRequest module owns the open requests and registers its stop
// function here when its entry runs. The Window module calls `stopAllXhr()`;
// the hook is per realm because the engine module registry is per realm.

type StopAll = () => void;

let stopAll: StopAll | null = null;

/** Registers the XMLHttpRequest stop function of this realm. */
export function setXhrStopAll(hook: StopAll): void {
  stopAll = hook;
}

/** Aborts every open asynchronous XMLHttpRequest of this realm. */
export function stopAllXhr(): void {
  if (stopAll !== null) stopAll();
}
