# Third-party bricks

## What a brick is

A brick is one part of the engine that one conformance suite can test to 100%.
Each brick is a small crate in a repository of its own, and the Raiton workspace
uses it by path. The HTML parser is the first brick:
`third-party/html5lib-parser`, tested by the WPT html5lib tree construction
cases.

Read the `AGENTS.md` of a brick before you change it. That file owns its
responsibility, its public API, its invariants and its commands. This file owns
the rules that every brick shares.

## Rules

- A brick belongs to the project. Its code, tests and docs are editable,
  committable and pushable. It is not vendor code and not a copy of an upstream
  project. Do not treat it like a `git` submodule that you may only read.
- The case files a brick copies from a suite are upstream data. Never edit one.
  Record a known failure in the brick's own tests or in its expectations, or fix
  the brick.
- A brick depends on nothing from the engine. It owns its types, or writes
  through a trait that the caller implements, so a host outside Zip can use it.
- A brick holds one spec area and one job. Do not add a second concern to it.
  A part that needs a page, a layout or a window stays in the engine.
- A brick states its suite in its own `AGENTS.md` and `README.md`: the cases
  that run, the cases that do not, and the reason. Its numbers live there and in
  its own test output, never in `docs/conformance/README.md`.
- A brick runs its own checks in its own directory. The Raiton workspace excludes
  `third-party/`, so `cargo fmt`, `clippy` and `test` with `--workspace` do not
  cover it.
- A brick is suite first (§16) and meets the definition of done (§22) in its own
  repository.
- A brick keeps the metadata a release needs. It publishes on crates.io, so a
  host outside Zip can use it.

## Shared development rules

- Bricks are developed by AI agents. Read the brick's `AGENTS.md` and its
  suite before changing it. Prefer minimal, focused changes that respect the
  brick boundary.
- Never introduce a speculative API or leave a silent `TODO`.
- Performance and memory are core priorities. Minimize allocations and copies,
  keep tables and caches bounded, and measure with the brick's benchmark before
  and after a significant optimization.
- Track passed, failed, skipped and timed-out suite cases separately. Never
  count a skipped or unexecuted case as passed. Run the smallest case first,
  the related regression subset before a commit, and the full suite in CI or
  nightly.
- Do not add a time limit without first measuring the baseline.
- Commit in the brick's own repository with Conventional Commits (`feat:`,
  `fix:`, `perf:`, `refactor:`, `test:`, `docs:`, `build:`, `ci:`) after
  reviewing the diff and running the brick's checks. Push validated commits;
  never force push or overwrite another agent's work.
- After a brick commit, update the brick's submodule pointer in the Raiton
  repository.
- Agents work on the `dev` branch of the brick repository. Do not commit or
  push to `main`; the owner merges `dev` into `main`, and a push on `main`
  starts the brick's release.

## Adding a brick

1. Write the suite first: pick the part of the suite that tests the crate whole,
   and run it.
2. Create the repository, the crate and its `AGENTS.md`, with the responsibility,
   the public API, the invariants, the dependencies and the commands.
3. Copy the case data it needs, with the revision recorded, and never edit a
   case.
4. Add it to the root `.gitmodules` and `Cargo.toml`, and use it by path from
   the one crate that needs it. Do not make the engine round-trip through a
   second copy of its code.
5. Add the row to the layout table of the root `AGENTS.md` and to §4 of the
   charter.
