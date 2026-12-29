# CLAUDE.md

## Project

A modern web frontend for Akkoma, distributed as static files and served by
the instance itself from `$instance_static/frontends/<name>/<ref>`. The API is
always same-origin; there is no instance-picker UI. API types are consumed via
openapi-fetch from the committed `src/api/schema.d.ts`, which currently has no
working generator ([#120](https://github.com/mahito1594/utaita/issues/120)).

## Where things are documented

- Roadmap, phase status, unfinished stories, the Icebox and phase done
  conditions: [docs/roadmap.md](docs/roadmap.md) (in Japanese)
- Akkoma behavior that differs from its spec:
  [docs/akkoma-quirks.md](docs/akkoma-quirks.md)
- How we work (phase lifecycle, rule of three, which language and file to
  edit): @docs/process.md
- Decisions that span the codebase, one topic per file:
  [docs/architecture/](docs/architecture/)
- Bugs and story-less debt (a refactor, a missing guard): GitHub issues.
  They do not need to stay in sync with the code's checkbox state, so they
  live outside the repository
- Visual principles and layout rules: [docs/design.md](docs/design.md)

## Agreement gate

- Research findings stay proposals until the user explicitly agrees. Never
  promote a recommendation to a decision or write an ADR as `accepted` on
  your own.
- A request to set up or organize documentation is not approval of the
  technical choices written into it.
- Before creating a new document or artifact, state its intended location,
  language, and visibility (public repo vs. untracked note) in one line,
  then write.

## Decision heuristics

The "why" behind existing ADRs; apply these when weighing new choices:

- Prefer official/standard primitives (platform APIs, @solidjs/router
  built-ins) over third-party abstractions. A new dependency must do a job
  the standard stack cannot.
- Avoid dependencies with a history of frequent breaking changes; this
  project optimizes for low-maintenance longevity.
- No interface/DI indirection for flexibility; wire concrete implementations
  at the composition root.
- YAGNI: design for the current story, not anticipated ones (the rule of
  three in docs/process.md is the code-level counterpart).

## Commands

Only the ones with a gotcha; the rest are ordinary `package.json` scripts.

- `pnpm test` / `pnpm test:watch` — Vitest (401 noise in the output is a known
  by-product of failure-path tests; `Tests N passed` + exit 0 means green)

## Working agreements that affect code

- Components consume semantic tokens only (`bg.*`, `text.*`, …); raw palette
  references or hex literals in `src/` are a bug
  ([docs/design.md](docs/design.md)).
- Commit messages carry the "why" of a change.

## Testing agreements ([docs/architecture/testing.md](docs/architecture/testing.md))

- Mock only at the HTTP boundary, via MSW. No interface/DI indirection for
  testability; wanting a hand-written mock means pure logic should be
  extracted instead.
- Test observable behavior at page level (happy-dom +
  `@solidjs/testing-library`), not component internals. Pure logic is
  tested thickly with plain Vitest; no mocks, no DOM.
- No coverage targets.
