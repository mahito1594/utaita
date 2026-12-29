# Process

Lightweight by design: three checklists and a session ritual. If a step stops
paying for itself, delete it.

## Phase lifecycle

### Kickoff

- [ ] Curate the phase's stories in [stories.ja.md](./stories.ja.md); define
      the phase's done condition
- [ ] Record any open design questions as ADR drafts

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
- [ ] Check the phase's done condition against stories.ja.md
- [ ] Retrospective: what worked, what to change in this file
- [ ] Promote decisions worth keeping into ADRs
- [ ] Sync `.ja.md` sources to their English `.md` counterparts
- [ ] Check that the root `CLAUDE.md` still matches reality (commands, docs
      pointers, agreements)
- [ ] Write up learnings as a blog post (link indexed privately, not in-repo)
- [ ] Update the current-status section of [PLAN.ja.md](./PLAN.ja.md)

## Working agreements

- Rule of three: write it concretely first; extract a shared abstraction only
  when the third occurrence appears. Duplication is cheaper than the wrong
  abstraction. Panda recipes follow the same rule: a
  pattern is promoted to a recipe only after it has appeared three times in
  real screens.
- Exception — duplicated knowledge is centralized from day one: API shapes
  (the types in `src/api/schema.d.ts`), design tokens, auth header
  injection. Divergence there is a bug, not tolerable duplication.
- Testing: see [ADR-0009](./adr/0009-testing-strategy.md).

## Language convention

Living documents where discussion happens (PLAN, stories) are bilingual: the
Japanese `.ja.md` file is the source of truth, and the English `.md` is synced
from it only at phase boundaries (wrap-up checklist). Stable records (ADRs,
this file, `CLAUDE.md`, READMEs) are English-only; discussion happens in chat,
only the outcome is recorded.

## Where things get written down

| Kind | Place | Example |
| --- | --- | --- |
| Decisions with lasting consequences | [adr/](./adr/) | Testing strategy: happy-dom + MSW (ADR-0009) |
| Standing rules agents follow every session | root `CLAUDE.md` | "Mock only at the HTTP boundary"; semantic-tokens-only rule |
| Stories, acceptance criteria, Icebox | [stories.ja.md](./stories.ja.md) | Phase done conditions |
| Bugs and story-less debt | GitHub issues | A blank page on an unmatched route |
| Visual principles and layout rules | [design.md](./design.md) | Light-only rationale |
| Rationale for a specific change | Commit message | Why a workaround was chosen |

Gray-zone rule: an ADR records why a decision was made; `CLAUDE.md` records
the standing rules that follow from it (the same topic may land in both).
Anything session-scoped stays out of the repo.
