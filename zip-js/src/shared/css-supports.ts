// Shared hook behind `CSS.supports`.
//
// The style module registers its checker when its entry runs. The interface
// module calls it for declarations other than `display`. The hook is per
// realm because the engine module registry is per realm.

type Supports = (name: string, value: unknown) => boolean;

let implementation: Supports | null = null;

/** Registers the CSS property checker of this realm. */
export function setCssSupports(next: Supports): void {
  implementation = next;
}

/** Returns whether this realm accepts `value` for the property `name`. */
export function cssSupports(name: string, value: unknown): boolean {
  return implementation === null ? false : implementation(name, value);
}
