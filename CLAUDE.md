# CLAUDE.md

## Project

A modern web frontend for Akkoma, distributed as static files and served by
the instance itself from `$instance_static/frontends/<name>/<ref>`. The API is
always same-origin; there is no instance-picker UI. API types are consumed via
openapi-fetch from the committed `src/api/schema.d.ts`, which currently has no
working generator ([#120](https://github.com/mahito1594/utaita/issues/120)).

## Where things get written down

Every document at HEAD states what holds now. A document is overwritten when
the fact changes and deleted when it stops being true; history lives in git.
`pnpm check:docs` fails on a link, anchor or repository path that points at
nothing.

| Kind | Place | Example |
| --- | --- | --- |
| Decisions that span the codebase | [docs/architecture/](docs/architecture/), one topic per file | Testing strategy: happy-dom + MSW |
| Decisions local to one module | That module's leading comment | Quote cards stop at depth 1 |
| Standing rules agents follow every session | This file | "Mock only at the HTTP boundary" |
| Goal, current status, unfinished stories, the Icebox | [docs/roadmap.md](docs/roadmap.md) | Phase done conditions |
| Akkoma behavior that differs from its spec | [docs/akkoma-quirks.md](docs/akkoma-quirks.md) | `limit` is clamped to 40 |
| Visual principles and layout rules | [docs/design.md](docs/design.md) | Light-only rationale |
| Token values and what each color is for | `panda.config.ts` | Amaranth's contrast on each surface |
| Bugs, story-less debt, open design questions | GitHub issues | A blank page on an unmatched route |
| Rationale for a specific change | Commit message | Why a workaround was chosen |

- A file in `docs/architecture/` has the sections "Decision", "Why" and
  "Rejected alternatives", and may add "Revisit when". It carries no number,
  status or decision date. A measurement keeps the date it was taken.
- `docs/roadmap.md` is written in Japanese, because planning happens there.
  Everything else in the repository is in English.
- A topic may appear twice: `docs/architecture/` records why a decision was
  made, and this file records the standing rule that follows from it.
- Anything session-scoped stays out of the repository.

## Agreement gate

- Research findings stay proposals until the user explicitly agrees. Never
  promote a recommendation to a decision, and never write a decision into
  `docs/architecture/` before it is agreed. An undecided question goes to a
  GitHub issue.
- A request to set up or organize documentation is not approval of the
  technical choices written into it.
- Before creating a new document or artifact, state its intended location,
  language, and visibility (public repo vs. untracked note) in one line,
  then write.

## Decision heuristics

The "why" behind the decisions in `docs/architecture/`; apply these when
weighing new choices:

- Prefer official/standard primitives (platform APIs, @solidjs/router
  built-ins) over third-party abstractions. A new dependency must do a job
  the standard stack cannot.
- Avoid dependencies with a history of frequent breaking changes; this
  project optimizes for low-maintenance longevity.
- No interface/DI indirection for flexibility; wire concrete implementations
  at the composition root.
- YAGNI: design for the current story, not anticipated ones.
- Rule of three: write it concretely first, and extract a shared abstraction
  only when the third occurrence appears. Duplication is cheaper than the
  wrong abstraction. A Panda recipe is likewise promoted only after the
  pattern has appeared three times in real screens.
- Exception: duplicated knowledge is centralized from day one. API shapes
  (the types in `src/api/schema.d.ts`), design tokens and auth header
  injection each have one home, and divergence there is a bug.

## Phase lifecycle

Lightweight by design. If a step stops paying for itself, delete it.

### Kickoff

- [ ] Curate the phase's stories in `docs/roadmap.md` and define the phase's
      done condition
- [ ] Record any open design questions as GitHub issues

### Iteration (one session ≈ one story)

- [ ] Pick one story; state it at the start of the session
- [ ] When the story touches new ground, before code: discuss the approach,
      poke the relevant API endpoints with curl and read the raw JSON before
      writing typed code, and decide whether the screen needs a rough
      wireframe (a throwaway; what it decides goes to `docs/design.md` or a
      code comment)
- [ ] Implement, review, commit

### Wrap-up

- [ ] Work through the manual checks still open, including unticked ones in
      merged PRs
- [ ] Check the phase's done condition in `docs/roadmap.md`, and delete the
      stories that are done
- [ ] Retrospective: what worked, what to change in this file
- [ ] Bring `docs/architecture/` in line with what the phase decided
- [ ] Check that this file still matches reality (commands, the table above,
      agreements)
- [ ] Write up learnings as a blog post (link indexed privately, not in-repo)
- [ ] Update the current-status section of `docs/roadmap.md`

## Commands

Only the ones with a gotcha; the rest are ordinary `package.json` scripts.

- `pnpm test` / `pnpm test:watch` — Vitest (401 noise in the output is a known
  by-product of failure-path tests; `Tests N passed` + exit 0 means green)

## Working agreements that affect code

- Components consume semantic tokens only (`bg.*`, `text.*`, …). The types
  enforce it: `strictTokens` is on and the raw palette is not a token set, so
  a palette name or a hex literal in `src/` fails `pnpm typecheck`
  ([docs/design.md](docs/design.md)). A one-off dimension with no token is
  written in the escape-hatch form, `"[85vh]"`. The types cannot see inside
  that form or inside a `style` attribute, so a color in either is a bug.
- Commit messages carry the "why" of a change.

## Testing agreements ([docs/architecture/testing.md](docs/architecture/testing.md))

- Mock only at the HTTP boundary, via MSW. No interface/DI indirection for
  testability; wanting a hand-written mock means pure logic should be
  extracted instead.
- Test observable behavior at page level (happy-dom +
  `@solidjs/testing-library`), not component internals. Pure logic is
  tested thickly with plain Vitest; no mocks, no DOM.
- No coverage targets.
