# The bluetooth work plan

This plan brings the `bluetooth/` area from its recorded baseline to its
reachable 100 % of in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the page API is realm state in
`zip-js`, the BiDi test driver is a harness bridge in `tests/tools/wpt-harness`,
and the shell and `zip-ffi` see nothing new.

## Status

Phase 0 is done on 2026-12-23 at pin `3d7a5a5`. `zip-js/src/bluetooth/`
installs the IDL surface (`BluetoothUUID`, the two data maps, `ValueEvent`,
`BluetoothAdvertisingEvent`, `BluetoothPermissionResult`, `BluetoothDevice`,
the GATT interfaces, `Bluetooth`, and `navigator.bluetooth` in a secure
context), and a CSP `sandbox` directive without `allow-same-origin` marks the
document opaque, so `getDevices` and `requestDevice` reject with
`SecurityError`. The area is **2 pass, 0 fail, 0 skip**: both
`reject_opaque_origin.https.html` files pass, and in `idl/` five of the six
IDL files pass whole (`idlharness.tentative` 209/209, `idl-BluetoothUUID`
14/14, `idl-NavigatorBluetooth` 2/2) plus `requestDevice/canonicalizeFilter/no-arguments`.
`idl-BluetoothDevice` passes its constructor test and fails its attribute test
on the missing BiDi driver. The 150 remaining files stay recorded failures.
Phases 1 to 4 are next. The limits are in
[`conformance/gaps.md`](../conformance/gaps.md).

## Where bluetooth stands

Taken from `tests/zip-expectations/wpt.bluetooth.expectations` and
`docs/conformance/bluetooth.md` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- **2 in-scope test files: 0 pass, 2 fail, 0 skip, 0 not run.** The score
  counts `.html` files only, and the area has two:
  `bluetooth/bidi/getDevices/reject_opaque_origin.https.html` and
  `bluetooth/bidi/requestDevice/reject_opaque_origin.https.html`. Both call
  `navigator.bluetooth.getDevices()` or `requestDevice()` from a context with
  an opaque top-level origin and expect a `SecurityError` `DOMException`.
- **156 recorded fail lines** cover every file the harness runs in
  `bluetooth/bidi/` (`.https.window.js` and `.https.html`): `adapter/`,
  `characteristic/`, `descriptor/`, `device/`, `getDevices/`, `idl/`,
  `requestDevice/`, `server/` and `service/`. The recorded area is at zero.
- The IDL files are the closest to pass:
  - `idl/idl-BluetoothUUID.window.js` (`14 tests, 0 passed, 14 failed`): pure
    static UUID canonicalization, no device and no driver needed.
  - `idl/idl-Bluetooth.https.window.js` (`1 tests, 0 passed, 1 failed`).
  - `idl/idl-BluetoothDevice.https.window.js` (`2 tests, 0 passed, 2 failed`).
  - `idl/idl-NavigatorBluetooth.https.window.js` (`2 tests, 1 passed, 1
    failed`): the insecure-context check passes today because
    `navigator.bluetooth` does not exist at all; the secure-context check
    fails.
  - `idl/idl-Bluetooth` (see `tests/wpt/interfaces/bluetooth.idl`, 252 lines):
    `Bluetooth`, `BluetoothDevice`, `BluetoothRemoteGATTServer`,
    `BluetoothRemoteGATTService`, `BluetoothRemoteGATTCharacteristic`,
    `BluetoothRemoteGATTDescriptor`, the event handlers, the data filter
    dictionaries and `BluetoothAdvertisingEvent`.
  - `idl/idlharness.tentative.https.window.js` (`209 tests, 22 passed, 187
    failed`): runs `idl_test(['bluetooth'], ['dom', 'html', 'permissions'])`
    and builds `new BluetoothAdvertisingEvent('type')`; it needs the full IDL
    surface, not just the prototypes.
- Nothing of the feature exists in Zip: `zip-js` has no `navigator.bluetooth`
  and no `Bluetooth*` interface (`grep bluetooth zip-js` finds nothing), and
  `zip-engine` has no Bluetooth type.
- Every runtime file uses `bluetooth_bidi_test()` from
  `bluetooth/resources/bluetooth-test.js`. It loads
  `/resources/web-bluetooth-bidi-test.js`, waits for
  `navigator.bluetooth.test`, then subscribes to four
  `test_driver.bidi.bluetooth.*` events. That helper sends its commands
  through `test_driver.bidi.bluetooth` (`simulate_adapter`,
  `disable_simulation`, `simulate_preconnected_peripheral`,
  `simulate_service`, `simulate_characteristic`, `simulate_descriptor`,
  `simulate_gatt_connection_response`, `simulate_gatt_disconnection`,
  `simulate_gatt_mtu_change`, `handle_request_device_prompt`) and listens to
  `request_device_prompt_updated`, `gatt_connection_attempted`,
  `characteristic_event_generated` and `descriptor_event_generated`.
- `tests/wpt/resources/testdriver-vendor.js` is empty in the pinned checkout
  and `harness.js` has no `test_driver.bidi` bridge, so every BiDi Bluetooth
  case fails on the first driver call, before it reaches the page API. The
  Chromium-only path (`bluetooth_test()` with
  `navigator.bluetooth.test.simulateCentral`) is not the path these files
  take; the suite uses the BiDi path.
- The `permissions-policy/` area has 7 `bluetooth-*` cases recorded as fail
  (`wpt.permissions-policy.expectations`); they need `navigator.bluetooth`
  plus the `bluetooth` policy check.
- The spec is `https://bluetooth.spec.whatwg.org/` (Web Bluetooth) and the
  automated-testing section is
  `https://webbluetoothcg.github.io/web-bluetooth/#automated-testing`.
- `bluetooth` runs through `tests/tools/run-subdir.sh` one scope at a time
  (`tests/tools/longtail-areas.txt`, 20 second per-file limit; the files carry
  `META: timeout=long`).

## Phases

Each phase ends with a scope run of `tests/tools/run-subdir.sh bluetooth/bidi`,
updated `tests/zip-expectations/wpt.bluetooth.expectations`, refreshed
`docs/conformance/bluetooth.md` and the global table when the whole score
moves, and any new limit in `docs/conformance/gaps.md`.

### Phase 0 — IDL surface and the two scored files

Add `zip-js/src/bluetooth/` (built like the other interfaces, `npm run build`
in `zip-js/`):

1. `Navigator.bluetooth`: `[SecureContext] readonly attribute Bluetooth
   bluetooth`, one object per realm, absent on insecure origins. Keep
   `idl-NavigatorBluetooth.https.window.js` at 2/2.
2. `BluetoothUUID` with the static `getService`, `getCharacteristic` and
   `getDescriptor` canonicalization rules, including the numeric and string
   conversions the 14 test cases check.
3. `Bluetooth : EventTarget` (`getAvailability`, `getDevices`,
   `requestDevice`, `referringDevice`, the event-handler includes),
   `BluetoothDevice` (`id`, `name`, `gatt`, `forget`, its includes) and
   `BluetoothAdvertisingEvent` with the `BluetoothManufacturerDataMap` and
   `BluetoothServiceDataMap` value types, so the IDL harness can build the
   event and check every member.
4. `getDevices()` and `requestDevice()` reject with `SecurityError` when the
   top-level document has an opaque origin. This is the gate for the two
   scored `.html` files; they need no device.

Gate: both `reject_opaque_origin.https.html` files pass, `idl-BluetoothUUID`
is 14/14, `idl-Bluetooth`, `idl-BluetoothDevice` and
`idl-NavigatorBluetooth` are whole, and `idlharness` moves from 22 passed to
every check the installed surface covers.

### Phase 1 — BiDi test driver bridge in the harness

Add the `test_driver.bidi.bluetooth` command channel to `harness.js`: the
ten commands, the four event subscriptions and their `unsubscribe`, a command
queue with one promise per call, and a rejection path that maps a failed
command to the `test_driver` rejection the upstream helper expects. The
simulated adapter, device, service, characteristic and descriptor state lives
in the page realm (`zip-js/src/bluetooth/`), reached through the existing
`zip.window.state` channel that `set_permission` uses, so the harness stays a
transport and the engine stays free of test-only types. The page side gets
the `navigator.bluetooth.test` object with `allResponsesConsumed()` and
`fake_central_`, as `/resources/web-bluetooth-bidi-test.js` expects.

Gate: `adapter/*` (4 files) and the argument-validation files in
`requestDevice/canonicalizeFilter/` (about 35 files, for example
`filters-xor-acceptAllDevices`, `max-length-name`,
`data-prefix-and-mask-size`, `wrong-service-in-optionalServices`,
`exclusion-filters-require-filters`, `radio-not-present`,
`reject_opaque_origin`). These fail on option validation alone and do not
need a peripheral.

### Phase 2 — simulated central and device discovery

Implement `getAvailability()` with the adapter state and the
`availabilitychanged` event, `simulate_adapter({state})` for `powered-on`,
`powered-off` and `absent`, `getDevices()` over granted simulated devices,
`requestDevice()` with filter and exclusion-filter matching, `optionalServices`
grants, the user-activation check, the device prompt handled by
`handle_request_device_prompt` with `request_device_prompt_updated`, and the
per-device object identity cache so repeated calls return the same
`BluetoothDevice` object.

Gate: `adapter/adapter-*-getAvailability`, `adapter/cross-origin-iframe`,
`getDevices/*`, `requestDevice/*` (accept-all, filters, discovery, same
device, empty names, gesture cases) pass.

### Phase 3 — GATT simulation

Implement `BluetoothRemoteGATTServer` (`connect`, `disconnect`,
`connected`, `getPrimaryService`, `getPrimaryServices`,
`deviceconnected`/`devicedisconnected`, the `gattserverdisconnected`
event on the device), `BluetoothRemoteGATTService` (included services,
`getCharacteristic(s)`), `BluetoothRemoteGATTCharacteristic`
(`readValue`, `writeValue`, `writeValueWithResponse`,
`writeValueWithoutResponse`, `startNotifications`, `stopNotifications`,
`value`, `properties`), `BluetoothRemoteGATTDescriptor` (`readValue`,
`writeValue`, `value`) and the response commands
`simulate_gatt_connection_response`, `simulate_gatt_disconnection`,
`simulate_gatt_mtu_change`, `simulate_characteristic_response` and
`simulate_descriptor_response`. Honour the GATT blocklist, reject with the
right `DOMException` names, keep one object per GATT entity, and invalidate
services, characteristics and descriptors after a disconnect or a
`forget()`.

Gate: `server/*`, `service/*`, `characteristic/*`, `descriptor/*` and
`device/forget/*` pass.

### Phase 4 — permissions policy and the `bluetooth` permission

Add the `bluetooth` permissions-policy feature and the permission name to
`navigator.permissions.query`, and gate `navigator.bluetooth` on the policy
for the document and its ancestors. Gate: the 7 `permissions-policy/`
`bluetooth-*` cases, checked in that area's scope.

### Not this plan

- A real Bluetooth radio and any OS backend. Every device in these cases is
  simulated; macOS CoreBluetooth integration needs its own plan and a host
  boundary through `zip-ffi`.
- Bluetooth Scanning (`bluetooth-scanning.idl`): the pinned suite has no
  `bluetooth-scanning/` directory and `idlharness.tentative` tests only
  `bluetooth.idl`, so `Bluetooth.requestLEScan`, `onadvertisement` and
  `BluetoothAdvertisingEvent` beyond construction stay unbuilt until a case
  covers them. Record that gap in `docs/conformance/gaps.md`.
- Device prompts with a UI, persistent permission storage across sessions,
  the Chromium-only `navigator.bluetooth.test` fake-adapter API (not used by
  the pinned WPT path), and worker exposure.
- `infrastructure/testdriver/bidi/bluetooth/*` (10 files): those test the
  WebDriver BiDi protocol itself, not the page API. They stay recorded
  failures until the harness has a WebDriver endpoint.

## Commands

```sh
tests/tools/run-subdir.sh --list bluetooth
tests/tools/run-subdir.sh bluetooth/bidi
cargo run -p zip-wpt-harness -- bluetooth --out target/wpt.bluetooth.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.bluetooth.expectations \
  --results target/wpt.bluetooth.results --complete
(cd zip-js && npm run build)
```
