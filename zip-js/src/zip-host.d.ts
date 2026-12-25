// The private per-realm host object of the engine modules.
//
// The module registry creates one plain object per realm and gives it only to
// the engine modules through the `zip:host` virtual module. It is not reachable
// from the page realm (`globalThis` stays untouched). The type is the global
// type so the generated `__zip*` bridge declarations apply to its members.
declare module 'zip:host' {
  export const host: typeof globalThis;
}
