// Shared hook that builds trusted events.
//
// The event module registers its factory when its entry runs. The XHR,
// popover and form modules call it to build the events they dispatch. The hook
// is per realm because the engine module registry is per realm.

type TrustedEvent = (kind: unknown, type: unknown, init: unknown, target: unknown) => unknown;

let factory: TrustedEvent | null = null;

/** Registers the trusted-event factory of this realm. */
export function setTrustedEvent(next: TrustedEvent): void {
  factory = next;
}

/** Returns whether the event module has registered its factory in this realm. */
export function hasTrustedEvent(): boolean {
  return factory !== null;
}

/** Builds a trusted event, or returns undefined when no factory is set. */
export function makeTrustedEvent(
  kind: unknown,
  type: unknown,
  init: unknown,
  target?: unknown,
): unknown {
  return factory === null ? undefined : factory(kind, type, init, target);
}
