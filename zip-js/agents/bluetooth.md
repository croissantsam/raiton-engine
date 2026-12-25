# Web Bluetooth — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `src/bluetooth/` installs the Web Bluetooth page API in `install`:
  `BluetoothUUID` and `BluetoothPermissionResult` in every realm, and the
  `[SecureContext]` interfaces plus `navigator.bluetooth` only when
  `isSecureContext` is true. `navigator.bluetooth` is one `[SameObject]`
  `Bluetooth` instance per realm, returned by a getter on
  `Navigator.prototype`.
- `BluetoothUUID` is `[Exposed=Window]` without `SecureContext`, so its static
  `getService`, `getCharacteristic`, `getDescriptor` and `canonicalUUID` work
  on an insecure page. A `(DOMString or unsigned long)` argument takes the
  unsigned long branch for a number (ToUint32) and the DOMString branch for
  every other non-string value. A UUID string is lowercase hex only; a name
  outside the three registry tables throws `TypeError`.
- Every Promise-returning operation rejects with `TypeError` on a wrong
  receiver, as a browser does; sync operations and attribute getters throw
  `TypeError` on a wrong receiver. Attribute getters, setters and methods are
  on the interface prototype, static operations on the interface object;
  constructors without an IDL constructor throw `TypeError` when called or
  constructed.
- A document marked opaque (a CSP `sandbox` directive without
  `allow-same-origin`, in `src/csp/js/parse/policy.ts`, or a sandboxed frame)
  gets `SecurityError` from `getDevices`, `requestDevice` and
  `getAvailability`, checked before argument validation with `topLevelOpaque()`
  on the top window's state.
- The engine has no radio and no simulated adapter yet. GATT operations reject
  with `NotFoundError`, `getDevices` resolves with no device, and the
  `test_driver.bidi.bluetooth` bridge lives in the harness in a later phase.
  The plan is `docs/plan/bluetooth-plan.md`.
