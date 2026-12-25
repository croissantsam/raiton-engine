# Web Install — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

`src/web_install.rs` installs `src/web_install.ts` in page and frame realms,
after `virtual_keyboard` and before `captured_mouse`.

- `navigator.install` is a `[SecureContext]` member of `Navigator`: outside a
  secure context the module installs nothing, so `'install' in navigator` is
  false and `typeof navigator.install` is `undefined`. The secure-context bit
  of a frame document is its own trustworthy URL and the secure-context bit of
  every ancestor (`src/frame/js/helpers/build.ts` checks the parent document
  through `secureContextOf`), so an HTTPS iframe in an HTTP page is insecure.
- The method is one function with `name` `"install"` and `length` `0`. It
  returns a `Promise`; every failure rejects the promise and never throws
  synchronously.
- Argument conversion runs before the preconditions. `install()` with no
  argument is valid. One argument must be an object (a string or other
  primitive rejects with `TypeError`); `InstallParams.manifest` is required, so
  a missing member or an `installurl`-only object rejects with `TypeError`.
  Unknown members are ignored. `manifest` is a `USVString` that must parse as
  a URL against the document base; empty, whitespace-only and invalid URLs
  reject with `TypeError`. `manifestId` is optional and nullable: `null` and
  `undefined` mean omitted; otherwise it must parse as a URL the same way.
- The preconditions run in this order and reject with a `DOMException`:
  1. the `web-install` permissions policy (default allowlist `self`, an
     opaque origin fails) → `SecurityError`;
  2. the sandbox attribute of the document or an ancestor frame (with or
     without `allow-same-origin`) → `SecurityError`;
  3. the calling context is the top-level browsing context → `InvalidStateError`;
  4. transient user activation (`windowState(globalThis).userActivationActive`)
     → `NotAllowedError` when absent; a present activation is consumed.
- Zip has no install UI, manifest fetch or host install flow, so a call that
  passes every precondition rejects with `NotSupportedError`
  (`docs/conformance/gaps.md`). `WebInstallResult`, `HTMLInstallElement`,
  `InstallResultEvent` and `oninstallresult` are not implemented.
- `src/web_install.ts` reuses `permissionsPolicyAllows` from
  `src/shared/window-management.ts` for the frame `allow` attribute and reads
  the document `__zipPermissionsPolicy` header for the `web-install` feature.
