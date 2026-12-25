# 9. AI-Friendly Code Architecture

### 9.1 Clear module boundaries

Each module must have one clearly defined responsibility, a small public API, explicit dependencies, well-defined inputs and outputs, documented invariants and focused tests.

### 9.2 Small and focused files

- Aim for approximately 200–400 lines per source file.
- Review files approaching 500 lines.
- Split files when they contain multiple independent responsibilities.
- Do not split mechanically.
- Keep closely related logic together.

### 9.3 Explicit interfaces

Prefer meaningful types, enums for finite states, dedicated structs for complex inputs and outputs, understandable function signatures and explicit ownership.

Avoid excessive generic abstractions and deeply nested trait hierarchies.

### 9.4 Local documentation

Use hierarchical `AGENTS.md` files:

```text
AGENTS.md
zip-base/
  AGENTS.md
zip-net/
  AGENTS.md
zip-css/
  AGENTS.md
zip-style/
  AGENTS.md
zip-layout/
  AGENTS.md
zip-paint/
  AGENTS.md
zip-dom/
  AGENTS.md
zip-js/
  AGENTS.md
zip-engine/
  AGENTS.md
third-party/
  AGENTS.md
third-party/<brick>/
  AGENTS.md
tests/
docs/
```

The browser crates live in the Zip repository, which uses the engine by path:

```text
Zip repository
  AGENTS.md
  zip-ffi/
    AGENTS.md
  zip-cli/
    AGENTS.md
  zip-shell/
    AGENTS.md
  third-party/raiton-engine/
```

The shell and engine must have separate development instructions.

### 9.5 Independent AI work

Define clear ownership boundaries between modules. Minimize shared mutable state and keep integration points documented.

Parallel AI development must be possible without agents constantly modifying the same files.

# 10. Internal Engine Architecture

### DOM

- Use arenas and IDs such as `NodeId`.
- Avoid `Rc<RefCell>` patterns.
- Minimize redundant DOM representations.
- Keep mutations explicit.
- Preserve efficient parent and child access.
- Keep invalidation precise.

### CSS and Style

- Separate parsing from style computation.
- Implement incremental style recalculation.
- Cache reusable selector and style information.
- Avoid recomputing unaffected subtrees.

### Layout

- Implement incremental layout.
- Recompute only affected layout regions.
- Reuse layout data.
- Handle synchronous geometry reads from JavaScript correctly.

### Painting and Graphics

- `zip-paint` produces a display list.
- `zip-gfx` handles rasterization and compositing.
- Use dirty rectangles, culling and batching.
- Reuse textures and rasterized resources.
- Avoid unnecessary CPU/GPU transfers.

### Text and Fonts

Support font matching, fallback, shaping, ligatures, bidirectional text, line breaking, glyph rasterization and bounded caches.

### Images and Media

Decode asynchronously when appropriate. Avoid premature decoding, reuse resources, use bounded caches and release resources when no longer referenced.

