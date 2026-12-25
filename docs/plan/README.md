# Plans

[Back to the conformance index](../conformance/README.md)

This folder holds the work plans. There is one plan per area, and a finished
plan is removed: the record of an area lives in
[`docs/conformance/<area>.md`](../conformance/README.md), its limits in
[`docs/conformance/gaps.md`](../conformance/gaps.md), and the history in git.

The rules are the same in every plan and are stated once, here:

- The suite is the test. No unit or integration test, and no edit of
  `tests/wpt` (§16, [`07-testing.md`](../07-testing.md)).
- A file passes only when a run shows it. A skip is not a pass.
- Counts live in the record (`docs/conformance/`), never in a plan. Take every
  number from a run.
- Reftests run only in CI, never locally.
- One behavior per change; update expectations and the record in the same
  change that moves the numbers.

## Active plans

| Plan | Area or topic | State |
|---|---|---|
| [`accessibility-plan.md`](accessibility-plan.md) | `accessibility/`, `accname/`, `wai-aria/`, AAM areas | Continuation: automated files left |
| [`apng-plan.md`](apng-plan.md) | `apng/`, `png/apng/`, CSS `image-animation` | First part closed; continuation left |
| [`bluetooth-plan.md`](bluetooth-plan.md) | `bluetooth/` | Phase 0 done; next phases open |
| [`brick-chain-plan.md`](brick-chain-plan.md) | Next brick after the parser, URL and DOM tree | Link 1 done; next candidate is the selector matcher |
| [`css-plan.md`](css-plan.md) | `css/` reftests and testharness | Open; largest remaining area |
| [`dom-100-plan.md`](dom-100-plan.md) | `dom/` | Open |
| [`dpub-aria-plan.md`](dpub-aria-plan.md) | `dpub-aria/`, `dpub-aam/` | Open |
| [`fetch-plan.md`](fetch-plan.md) | `fetch/` | Open |
| [`first-paint-plan.md`](first-paint-plan.md) | Reftest comparator and first paint slice | Open |
| [`gpu-rendering-plan.md`](gpu-rendering-plan.md) | GPU painting | Phase 1 in progress |
| [`graphics-aam-plan.md`](graphics-aam-plan.md) | `graphics-aam/` | Phase 0 done; next phases open |
| [`graphics-aria-plan.md`](graphics-aria-plan.md) | `graphics-aria/` | Open |
| [`html-plan.md`](html-plan.md) | `html/` | Open; continuation at the end |
| [`imagebitmap-renderingcontext-100-plan.md`](imagebitmap-renderingcontext-100-plan.md) | `html/canvas` image bitmap rendering | Open |
| [`input-plan.md`](input-plan.md) | Input model and hit testing | Not started |
| [`js-plan.md`](js-plan.md) | `js/` area | Open; passes recorded in the plan |
| [`m7-shell-plan.md`](m7-shell-plan.md) | macOS shell (`zip-shell/`) | First window exists; open |
| [`mathml-plan.md`](mathml-plan.md) | `mathml/` | Open |
| [`mixed-content-plan.md`](mixed-content-plan.md) | `mixed-content/` | Open |
| [`performance-memory-roadmap.md`](performance-memory-roadmap.md) | Performance and memory roadmap | Reference plan; baseline in [`ZIP-performance-benchmark.md`](../ZIP-performance-benchmark.md) |
| [`push-api-plan.md`](push-api-plan.md) | `push-api/` | Open |
| [`referrer-policy-plan.md`](referrer-policy-plan.md) | `referrer-policy/` | Open |
| [`scroll-animations-plan.md`](scroll-animations-plan.md) | `scroll-animations/` | Baseline exists; timeline model missing |
| [`service-workers-plan.md`](service-workers-plan.md) | `service-workers/` | Open |
| [`storage-100-plan.md`](storage-100-plan.md) | Storage areas | Open |
| [`storage-access-api-plan.md`](storage-access-api-plan.md) | `storage-access-api/` | Open |
| [`svg-plan.md`](svg-plan.md) | `svg/` harness and reftests | Open; continuations at the end |
| [`urlpattern-plan.md`](urlpattern-plan.md) | `urlpattern/` | Not started |
| [`viewport-plan.md`](viewport-plan.md) | Viewport areas | Open |
| [`webaudio-plan.md`](webaudio-plan.md) | `webaudio/` | Open |
| [`webhid-plan.md`](webhid-plan.md) | `webhid/` | Not started |
| [`webrtc-ice-plan.md`](webrtc-ice-plan.md) | `webrtc-ice/` | Open |
| [`webrtc-identity-plan.md`](webrtc-identity-plan.md) | `webrtc-identity/` | Open |
| [`webtransport-plan.md`](webtransport-plan.md) | `webtransport/` | Open |
| [`webvtt-plan.md`](webvtt-plan.md) | `webvtt/` | Open |
| [`window-management-100-plan.md`](window-management-100-plan.md) | `window-management/` | Open |
| [`workers-plan.md`](workers-plan.md) | `workers/` | Open |
| [`worklets-100-plan.md`](worklets-100-plan.md) | `worklets/`, `animation-worklet/`, Paint API, Layout API | Open |

## Merged plans

The continuation plans were merged into the plan they continue, and the
duplicate files were removed:

- `accessibility-100-plan.md` is in [`accessibility-plan.md`](accessibility-plan.md).
- `apng-100-plan.md` is in [`apng-plan.md`](apng-plan.md).
- `html-100-plan.md` is in [`html-plan.md`](html-plan.md).
- `svg-100-plan.md` and `svg-speed-plan.md` are in [`svg-plan.md`](svg-plan.md).
- `css-fix-plan.md` and `css-speed-plan.md` are in [`css-plan.md`](css-plan.md).

## Removed completed plans

These plans reached their target and were removed. Their outcome, counts and
remaining limits stay in the area page under `docs/conformance/` and in
[`gaps.md`](../conformance/gaps.md); the full text stays in git history (look
before 2026-12-25 in this folder).

- `annotation-protocol-plan.md` — `annotation-protocol/`
- `audio-session-plan.md` — `audio-session/`
- `autoplay-policy-detection-plan.md` — `autoplay-policy-detection/`
- `avif-plan.md` — `avif/`
- `badging-plan.md` — `badging/`
- `captured-mouse-events-100-plan.md` — `captured-mouse-events/`
- `conformance-checkers-plan.md` — `conformance-checkers/`
- `delegated-ink-plan.md` — `delegated-ink/`
- `device-posture-plan.md` — `device-posture/`
- `eyedropper-plan.md` and `eyedropper-100-plan.md` — `eyedropper/`
- `fenced-frame-100-plan.md` — `fenced-frame/`
- `generic-sensor-plan.md` and `proximity-plan.md` — `generic-sensor/`, `proximity/`
- `gif-plan.md` — `gif/`
- `gpc-plan.md` — `gpc/`
- `hsts-plan.md` — `hsts/`
- `https-upgrades-plan.md` — `https-upgrades/`
- `input-device-capabilities-plan.md` — `input-device-capabilities/`
- `media-capabilities-plan.md` — `media-capabilities/`
- `mediacapture-region-plan.md` — `mediacapture-region/`
- `merchant-validation-plan.md` — payment `merchant-validation/`
- `mst-content-hint-plan.md` — `mst-content-hint/`
- `netinfo-plan.md` — `netinfo/`
- `payment-method-id-plan.md` — payment `payment-method-id/`
- `trust-tokens-plan.md` — `trust-tokens/`
- `virtual-keyboard-100-plan.md` — `virtual-keyboard/`
- `web-install-100-plan.md` — `web-install/`
- `web-monetization-plan.md` — `web-monetization/`
- `webrtc-priority-plan.md` and `webrtc-svc-plan.md` — `webrtc-priority/`, `webrtc-svc/`
