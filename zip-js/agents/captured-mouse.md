# Captured Mouse Events

`src/captured_mouse.rs` installs `src/captured_mouse.ts` in page and frame
realms, after `virtual_keyboard` and before `delegated_ink`.

- `CaptureController` is `[Exposed=Window, SecureContext]` `EventTarget`:
  `constructor()`, `setFocusBehavior(CaptureStartFocusBehavior)` and the
  `oncapturedmousechange` event handler attribute. It is absent outside a
  secure context. `setFocusBehavior` accepts `focus-capturing-application`,
  `focus-captured-surface` and `no-focus-change` and throws `TypeError` for
  another value; a missing argument is a `TypeError`.
- `CapturedMouseEvent` is `[Exposed=Window]` `Event`: required `type`, optional
  `CapturedMouseEventInit` with `surfaceX`/`surfaceY` defaulting to `-1`.
  Both coordinates are converted as WebIDL `long` and must be `-1` together
  or both non-negative; a single `-1` or a value below `-1` throws
  `RangeError` (the pinned constructor test). `bubbles`, `cancelable` and
  `composed` pass to `Event`. The `surfaceX`/`surfaceY` getters are readonly
  and brand-checked.
- `navigator.mediaDevices.getDisplayMedia(options)` lives in the lazy Web
  Audio `MediaDevices` surface (`src/audio/core/helpers/streams.ts`). It
  checks transient activation and consumes it, rejects `NotAllowedError`
  without activation, rejects `NotSupportedError` when no host capture hook is
  present, and otherwise calls the window state's `displayCaptureStart`
  function with the validated `controller` member.
- Setting `HTMLMediaElement.srcObject` to a stream fires the metadata events
  (`loadedmetadata`, `durationchange`, `loadeddata`, `canplay`,
  `canplaythrough`) on a task, after the page can attach a handler.
- The WPT harness installs the headless capture hook only for its driven
  manual page; see `tests/tools/wpt-harness/AGENTS.md`. Real screen capture,
  the OS share picker and monitor coordinates are not implemented.
