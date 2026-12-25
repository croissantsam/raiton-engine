# Device Posture — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `navigator.devicePosture` and `DevicePosture` follow
  `tests/wpt/interfaces/device-posture.idl`: `[SecureContext, Exposed=Window]`.
  The module `src/device_posture.ts` is installed in page and frame realms
  only, after `gpc` has created `Navigator.prototype` and before the receiver
  pass. Outside a secure context it installs nothing, so neither the global nor
  the navigator attribute exists in HTTP pages.
- `DevicePosture` is an `EventTarget` subclass with an illegal constructor, a
  read-only `type` getter (`"continuous"` or `"folded"`), and an `onchange`
  event handler attribute. One object exists per realm and
  `navigator.devicePosture` returns that same object.
- The posture value lives on the top window state under the symbol of
  `src/shared/window-state.ts` (`devicePostureType`). The host default is
  `"continuous"`; frames read the same top-window state when they can reach
  it, so a page has one posture. Zip has no foldable display source, so only
  the WPT testdriver bridge changes it today; a real source is a recorded gap.
- The harness driver commands `set_device_posture` and `clear_device_posture`
  write the top window state on a later microtask through the
  `setDevicePosture` / `clearDevicePosture` hooks the module exposes. Every
  realm's observer compares the shared value with its last one, updates it
  first and then dispatches one `Event("change")` at its `DevicePosture` object;
  a same-value set fires no event.
- `matchMedia` in the harness and the CSS media query matcher in
  `src/style/js/values/core/stylesheets.ts` read the same top-window posture
  for `(device-posture: continuous|folded)`. The harness refreshes its media
  query lists when the driver changes the posture so a `MediaQueryList` fires
  `change`.
