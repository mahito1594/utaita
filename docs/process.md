# Process

Lightweight by design: three checklists and a session ritual. If a step stops
paying for itself, delete it.

## Phase lifecycle

### Kickoff

- [ ] Curate the phase's stories in [roadmap.md](./roadmap.md); define
      the phase's done condition
- [ ] Record any open design questions as GitHub issues

### Iteration (one session ≈ one story)

- [ ] Pick one story; state it at the start of the session
- [ ] When the story touches new ground, before code: discuss the approach,
      poke the relevant API endpoints with curl and read the raw JSON before
      writing typed code, and decide whether the screen needs a rough
      wireframe (a throwaway; what it decides goes to
      [design.md](./design.md) or a code comment)
- [ ] Implement, review, commit (commit messages carry the "why")

### Wrap-up

- [ ] Work through the manual checks still open, including unticked ones in
      merged PRs
- [ ] Check the phase's done condition in roadmap.md, and delete the
      stories that are done
- [ ] Retrospective: what worked, what to change in this file
- [ ] Write decisions worth keeping into [architecture/](./architecture/)
- [ ] Check that the root `CLAUDE.md` still matches reality (commands, docs
      pointers, agreements)
- [ ] Write up learnings as a blog post (link indexed privately, not in-repo)
- [ ] Update the current-status section of [roadmap.md](./roadmap.md)

## Working agreements

- Rule of three: write it concretely first; extract a shared abstraction only
  when the third occurrence appears. Duplication is cheaper than the wrong
  abstraction. Panda recipes follow the same rule: a
  pattern is promoted to a recipe only after it has appeared three times in
  real screens.
- Exception — duplicated knowledge is centralized from day one: API shapes
  (the types in `src/api/schema.d.ts`), design tokens, auth header
  injection. Divergence there is a bug, not tolerable duplication.
- Testing: see [architecture/testing.md](./architecture/testing.md).

## Language convention

[roadmap.md](./roadmap.md) is written in Japanese, because it is where
planning happens and it has no English copy to keep in step. Everything else
(this file, `CLAUDE.md`, READMEs, the other files under `docs/`) is in
English; discussion happens in chat, and only the outcome is recorded.

## Where things get written down

| Kind | Place | Example |
| --- | --- | --- |
| Decisions that span the codebase | [architecture/](./architecture/) | Testing strategy: happy-dom + MSW |
| Decisions local to one module | That module's leading comment | Quote cards stop at depth 1 |
| Standing rules agents follow every session | root `CLAUDE.md` | "Mock only at the HTTP boundary"; semantic-tokens-only rule |
| Unfinished stories, acceptance criteria, Icebox | [roadmap.md](./roadmap.md) | Phase done conditions |
| Akkoma behavior that differs from its spec | [akkoma-quirks.md](./akkoma-quirks.md) | `limit` is clamped to 40 |
| Bugs and story-less debt | GitHub issues | A blank page on an unmatched route |
| Visual principles and layout rules | [design.md](./design.md) | Light-only rationale |
| Rationale for a specific change | Commit message | Why a workaround was chosen |

Gray-zone rule: an ADR records why a decision was made; `CLAUDE.md` records
the standing rules that follow from it (the same topic may land in both).
Anything session-scoped stays out of the repo.
