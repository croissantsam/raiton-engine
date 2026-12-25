# The GPU rendering work plan

This plan moves painting from the CPU painter in `zip-paint` to an optional GPU
executor, while the CPU path stays as the reference and as the fallback. The
engine boundary stays in [`03-architecture.md`](../03-architecture.md): the Swift
shell owns the window and the native rendering surface, the engine never
depends on Apple types, and the shell talks to the engine only through
`zip-ffi`. The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the
reftests compare CPU pixels, so no upstream expectation changes.

## Goals

- Let a host choose the render mode: `Auto`, `Gpu` or `Cpu`.
- Keep the CPU painter as the reference for reftests and headless runs.
- Fall back to CPU when a GPU device or surface cannot be created.
- Avoid CPU image resampling and repeated glyph rasterization.
- Keep the engine portable: `zip-gfx` uses a cross-platform backend (`wgpu`),
  which selects Metal on macOS.

## Render modes

`RenderMode` is part of the engine and page configuration:

- `Auto`: try the GPU surface; fall back to CPU when it fails, and record an
  event with the reason.
- `Gpu`: require the GPU; return an error when it is unavailable.
- `Cpu`: use the current painter and the current pixel copy to the shell.

The mode is chosen at startup. A later phase adds an FFI setter and a shell
control so the user can switch it, as other browsers do.

## Phase 1 — Shared display list

- Add the `zip-gfx` crate with no platform dependency.
- Define the command list: fill rectangle, border (with corner radii), gradient,
  image, shadow, text run, clip, transform and SVG shape.
- Make `zip-paint` record these commands instead of writing pixels directly.
- Move the current pixel routines into a CPU executor in `zip-gfx`.
- Validation: CPU output is pixel-identical to today. Reftests run only in CI,
  never locally: run focused reftest scopes in CI.
  The application does not change.

This is the largest phase because `zip-paint` writes into `&mut RgbaImage`
throughout its modules; every module must go through the command list.

## Phase 2 — GPU executor for shapes and images

- Add `wgpu` to `zip-gfx`; use its Metal backend on macOS.
- Draw rectangles, borders, simple gradients and images as textured quads.
- Upload each decoded image once as a texture, keyed by the content hash of
  the shared image cache, and let the GPU resample it. The CPU tent filter is
  no longer used on this path.
- Not connected to the window yet. Compare GPU output with the CPU executor
  pixel by pixel on test pages.
- Measure frame time and GPU memory.

## Phase 3 — Text on the GPU

- Rasterize each glyph once into a texture atlas at the device scale, then draw
  glyphs as textured quads.
- Keep unsupported features on the CPU path at first: filters, blurred shadows,
  complex SVG. Move them one at a time, each checked against the CPU reference.

## Phase 4 — Surface and presentation

- The Swift shell creates a `CAMetalLayer` and passes its opaque handle and
  size to `zip-ffi`. The engine sees only a handle, never an Apple type.
- Add FFI calls to create the surface, resize it, paint into it and present it.
- Drive frames with `CADisplayLink`.
- When the surface fails, `Auto` keeps the current path: CPU image shown by
  SwiftUI.
- Validate with a real window capture at scale 2.

## Phase 5 — Mode control and fallback

- Wire `RenderMode` through the page and engine API and the C ABI.
- Add an event when `Auto` falls back to CPU.
- Add a shell menu later, when the shell has a settings surface.

## Validation at each phase

- `cargo fmt -p zip-gfx -p zip-paint -p zip-engine -- --check`
- `cargo clippy -p zip-gfx -p zip-paint -p zip-engine --all-targets -- -D warnings`
- Reftests only in CI, never locally: focused reftest scopes on the CPU
  executor.
- `sh zip-shell/build.sh` for the shell, and a real window capture for Phase 4.
- Measured frame time and GPU memory from Phase 2, never estimated.

## Order

Phase 1 must be stable before Phases 2 to 4 start. Each later phase ships only
with its comparison against the CPU reference.

## Status

Phase 1 is in progress. `Page::render`, `Page::render_at` and
`Page::render_full` now render through `zip-paint::paint_recorded`: the page is
recorded into a `zip-gfx::DisplayList` and executed by the CPU executor, which
rebuilds the layout paint structures and calls the same pixel routines as the
direct painter. A box is recorded as one `BoxPaint` layer stack (background,
background layers, images, border, side borders, shadow, outline, corner shape
and `background-clip: text`), text runs carry their inline paint, decorations
and clip, gradient stops keep their interpolation space, hue method and
wide-gamut channels, and the canvas, root and body propagation and box paint
order follow the direct painter.

A page with a feature that the command list cannot express yet keeps the direct
painter as its fallback: transforms, filters, `backdrop-filter`, `clip-path`,
inherited overflow or corner clips, masks, blend modes, group opacity below one
and SVG shapes. Outlines, side borders, text decorations, inline text paint and
`background-clip: text` are recorded. The recorded path has no known pixel loss
against the direct painter; reftest numbers are confirmed by a CI scope run,
never by a local run.
