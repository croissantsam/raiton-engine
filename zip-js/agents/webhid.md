# WebHID — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `src/webhid.ts` installs the WebHID surface. `HID`, `HIDConnectionEvent`,
  `HIDInputReportEvent` and `HIDDevice` are installed only in a secure page or
  frame realm; `HID` and the event classes are also installed in a secure
  worker realm. `HID` is one `[SameObject]` instance per realm behind
  `Navigator.prototype.hid` and `WorkerNavigator.prototype.hid`.
  `requestDevice` is window-only and emits no event, so it rejects with
  `NotSupportedError` in a worker. The names are hidden from IDL reflection
  when their realm is insecure.
- `HIDDevice` has no constructor. No device source exists, so `getDevices()`
  resolves with an empty array when the realm policy allows `hid` and rejects
  with `SecurityError` when it does not. `requestDevice()` checks the policy
  first, then validates its options, and rejects at the prompt with
  `NotFoundError`; it never invents a device. `connect`, `disconnect` and
  input-report events never fire.
- Every Promise-returning operation is an `async function` so a wrong receiver
  rejects with `TypeError` through the DOM receiver guard instead of throwing
  synchronously. Sync operations and attribute getters throw `TypeError` on a
  wrong receiver.
- The permissions policy for `hid` is computed per realm in
  `realmAllowsHid()` from `document.__zipPermissionsPolicy`, the frame's
  `allow` attribute and the ancestor chain. A missing response header means the
  default allowlist `self`. An iframe `allow="hid"` without a list means
  `'src'`, the origin of the `src` the frame had before navigation; the helper
  stores it as `frame.__zipAllowSrcOrigin` in
  `src/frame/js/helpers/history.ts` before changing `src`. The header value
  arrives from `FrameSource.permissions_policy`, set by `zip-engine` from the
  `Permissions-Policy` response header and passed by the harness in
  `PageFields.permissions_policy`. In a worker the result is passed as install
  argument 14 and read from `__zipWorkerPermissionsPolicyHid`.
- `src/document/getters.rs` and `object.rs` expose `document.location` as an
  alias of `window.location`; frame building replaces the frame document's
  property with a direct getter and setter on the frame window. This keeps a
  frame script that assigns `document.location` on load navigating the frame.
