# Global Privacy Control — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `navigator.globalPrivacyControl` and `WorkerNavigator.globalPrivacyControl`
  read one boolean per page. The value is a `RealmLocal<Cell<bool>>` in
  `src/gpc.rs`, so the page window, its frames, its dedicated and shared
  workers and its service workers all see the same value, because they share
  the realm of their page. It starts `false`.
- The JavaScript surface is `src/gpc.ts`: it installs the getter on the
  navigator prototype (the attribute has no setter) and puts
  `globalPrivacyControl` and `setGlobalPrivacyControl` on
  `windowState(window)` for the WPT testdriver bridge. The Rust module
  installs the two host functions `__zipGlobalPrivacyControl` and
  `__zipSetGlobalPrivacyControl` and runs the bundle.
- Writing the value also calls
  `Network::set_global_privacy_control(bool)` on the realm network, so the
  host can add `Sec-GPC: 1` to requests the page makes. A host without the
  method uses the default no-op. The method must be forwarded by the
  `Network` blanket impl for `Box<T>`, or a boxed network never sees the
  change.
- `clear()` drops the value when a realm closes, so a reused realm starts
  `false`.
- The shell and `zip-ffi` expose no user setting for this value; only the
  testdriver bridge changes it today.
