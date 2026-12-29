# 0004: Server state via solid-router primitives; hand-rolled cursor pagination

- Status: accepted
- Date: 2026-07-04

## Context

Timelines need cached, paginated, refetchable data. An earlier draft of this
ADR chose @tanstack/solid-query. Re-examined: @solidjs/router — already a
dependency — ships its own data layer (`query()`, `createAsync`,
`createAsyncStore`, route `preload`, `action()` + `revalidate()`) whose
`query()` cache is deduplicating and subscriber-scoped, revalidated after
actions or manually. It has no stale-time, focus refetch, or page
accumulation; infinite cursor pagination must be hand-rolled (the docs note
`query` does not compose with `createResource`, and no official
infinite-scroll pattern exists — solid-router discussion #340).

solid-query is TanStack's official Solid adapter, but majors break APIs on a
regular cadence (v4 2022-07, v5 2023-10, v6 in beta as of 2026-06 — adopting
v5 now means an early migration), and `useInfiniteQuery` abstracts away
exactly the cursor pagination that Phase 1 names as a learning goal.

## Decision

Use solid-router's data primitives for server state: `query()` +
`createAsync`/`createAsyncStore` with route `preload` for entity fetches
(threads, profiles, notifications). Build timeline infinite scroll by hand:
`createResource` plus a Solid store accumulating `max_id`-cursor pages,
with an IntersectionObserver sentinel. Start home-timeline-specific and
extract a shared primitive only when a third timeline needs it (rule of
three, see process.md). Do not adopt @tanstack/solid-query. No list
virtualization initially; pick a library rather than hand-rolling if
timeline performance ever demands it.

## Consequences

- Cursor management, cache freshness, and cross-view updates are ours to
  own, in transparent Solid primitives rather than a black-box cache —
  aligned with the project's learning goals.
- No built-in focus refetch or polling; wire `visibilitychange` +
  `revalidate()` where needed.
- Exit line: if Phase 2 cross-view cache updates (reflecting a favourite
  across timeline, thread, and profile at once) become unmanageable without
  a normalized cache, supersede this ADR and reconsider solid-query.
- One fewer dependency, and no TanStack v5→v6 migration at project start.

## Note (2026-07-05)

The "createResource plus a Solid store" sentence in the Decision is
mechanism detail, not the decision's essence (no solid-query; hand-rolled
accumulation; query for entity fetches). With errors now flowing as Result
values all the way to components (ADR-0008 amendment), createResource's
throw-based Suspense integration buys little — a plain async function
feeding a store, with a hand-rolled loading signal, may fit better.
Re-decide the mechanism at Phase 1 kickoff, in front of the real
requirements (scroll retention, CW toggling without scroll jumps, prepending
new statuses).

## Amendment (2026-07-19): the mechanism, re-decided with the home timeline

The Note's homework is done; the home timeline is implemented
(`src/pages/timeline/`) on the following mechanism, which supersedes the
"createResource plus a Solid store" sentence in the Decision:

- **No `createResource`.** Plain async functions feed Solid signals, with
  hand-rolled loading flags. As the Note predicted: with errors flowing as
  Result values to components (ADR-0008), createResource's throw-based
  Suspense integration buys nothing — and a retrofit escape hatch exists
  (createResource's `storage` option) if that ever changes.
- **Segment model.** The timeline is an array of contiguous status
  segments, newest-first; a gap is not separate state but a segment
  boundary. Infinite scroll extends the last segment's tail via `max_id`;
  manual refresh fetches forward with `since_id=<head id>` (a full
  40-item clamp means a possible gap → push a new head segment); gap fill
  reuses the same `max_id` tail-extension until IDs overlap and segments
  merge. Merge/overlap/dedup logic is pure functions (`segments.ts`),
  tested thickly without DOM or MSW (ADR-0009).
- **Component-scoped store, no route `preload`.** The store is created in
  the page component and loads on mount; login/logout always pass through
  navigation, so no module singleton is needed. Refetch-on-return is
  accepted (the scroll-retention story is iceboxed).
- **Scroll position is delegated to browser scroll anchoring.** No
  correction code. The obligation this creates: card DOM must stay stable
  across store updates (flat status-level rendering keyed by stable
  references, `overflow-anchor: none` on non-card rows) so a card — not a
  chrome row — is always the anchor candidate. WebKit has not shipped
  scroll anchoring in stable Safari (Technical Preview only — caniuse
  `css-overflow-anchor`, checked 2026-07), so prepends may still shift the
  viewport there; accepted rather than compensated in code.

The rest of the Decision stands: no solid-query, `query()` for entity
fetches, rule-of-three before extracting a shared timeline primitive, and
the Phase 2 exit line.

## Amendment (2026-08-09): retention across a detail-route excursion

The thread view (`/statuses/:id`) makes leaving the timeline route the most
common navigation in the app. The 2026-07-19 amendment's third bullet
("Component-scoped store, no route `preload`") is now false in both of its
claims and is superseded here; its fourth bullet ("Scroll position is
delegated to browser scroll anchoring") stands, joined by a second mechanism.

- **The store is still created per page; what outlives the page is a
  snapshot.** A pathless layout route (`TimelineRetention`) below the auth
  gate and above both the timeline shell and the detail routes holds one
  `{path, snapshot}` slot, where a snapshot is the accumulated segments —
  by reference, never serialised — plus the `exhausted` verdict. Everything
  else the store holds is in-flight state a resumed store is right to start
  clean on. Retaining a *live* store instead is not an option: the store
  builds memos, a memo belongs to the owner active when it is created, and
  a store built from inside a page would freeze on that page's disposal —
  the resumed page would read a dead `loadingOlder` and fire tail-fetches
  against a gate that can no longer close. That failure is invisible to any
  test that does not leave and come back.
- **Refetch-on-return is no longer accepted**, and a resumed store must not
  refresh on mount: `refresh` fetches forward and prepends, which would push
  the retained content down and move the very reading position the
  retention exists to preserve. Bringing a resumed timeline up to date is
  the refresh control's job. Whether the first load is still owed is the
  store's own state (`loadInitial`), not a flag the page passes in — the two
  would eventually disagree, and the visible failure is a page stuck on
  "Loading…" with no request in flight.
- **One slot, not a map keyed by timeline.** A tab switch is a push
  navigation and scroll restoration only applies to pops, so a map would
  answer a switch with old content, scrolled to the top, and no fetch —
  worse than the refetch it replaced. This is deliberately *not* the
  iceboxed per-timeline retention story: switching tabs still starts fresh,
  and only a return to the timeline you just left resumes.
- **The slot is dropped on an explicit session signal**, not by trusting the
  gate to dispose it. `AuthGate` is a non-keyed `<Show>`; widen its
  condition — which is how a public route would later be let through
  without re-parenting it — and signing out becomes a truthy→truthy
  transition that disposes nothing, carrying one reader's timeline into the
  next session. Structural disposal is the trap here, not the guarantee.
- **Scroll is now two mechanisms with a split of labour.** In-place updates
  (prepends, gap fills, CW toggles) stay with browser scroll anchoring and
  its DOM-stability obligation, unchanged. Cross-navigation returns are
  `<Router scrollRestoration>`: the document is the scrolling container, so
  `window.scrollY` is the whole quantity, and the built-in already sequences
  itself after the router's own `scrollTo(0, 0)` on push. It restores on pop
  only — so the way back from a detail route has to be a history back rather
  than a link, or there is nothing to restore.
- **Retained content is unbounded, deliberately.** Measured on the reference
  instance: returning re-renders every retained card, each running
  `DOMPurify.sanitize`, for one main-thread block of ~106 ms at 100 cards
  and ~130–160 ms at 185 — roughly 0.8 ms per card, paid once per return
  trip. Reaching half a second would take some 600 accumulated statuses. A
  cap would double as the memory bound and belongs beside `appendOlder` as a
  pure function; it waits for dogfooding evidence that deep-reading days
  actually feel slow.

## Amendment (2026-09-12): the slot becomes a history stack

The profile page is the second route with an accumulated list, and it sits
at both ends of the same excursion the 2026-08-09 amendment covered: a reader
opens a profile from the timeline, a post from the profile, and walks back
twice. With one slot, the profile's claim evicts the timeline's snapshot and
the second step back refetches — a regression on the one path that already
restored. The retention component is now a stack of
`{path, canGoBack, snapshot}` frames
(`src/entities/retention/retention.tsx`; `canGoBack` was added on
2026-12-29, see the last bullet) and a page resumes only
when the reader pops back onto its entry.

- **The invariant was "never restore on a push"; one slot was only its
  means.** The 2026-08-09 amendment's third bullet ("One slot, not a map")
  is superseded. Its argument stands — a push gets no scroll restoration,
  so answering a push with old content would hand back a stale list
  scrolled to the top — but the stack meets it directly: a push appends a
  fresh frame however often the path has been visited, and a pop truncates
  the stack down to the newest frame for the landing path. The tab switch
  the old bullet worried about is a push and still starts from the top.
  Two traversals the stack does not model: a forward traversal has no
  frame of its own (the pop that preceded it truncated the frame away while
  the history entry stayed) and refetches, and a multi-entry pop from the
  browser's history menu onto a path visited more than once resumes the
  newest of those visits — the same list, accumulated to a different
  depth. Tracking the history delta
  would cover both at the price of a second history model to keep in step
  with the browser's; neither gesture is part of reading, so the stack
  stays a stack.
- **Push and pop are told apart through `useBeforeLeave`.** The router
  confirms a push or a replace with a string `to` (`navigateFromRoute`),
  a browser back/forward with a number (the history delta, from the
  browser history's `init`), and a memory history traverses without
  confirming at all — so "no push was announced for the pathname the reader
  landed on" identifies a pop on both integrations, and every misjudgement
  falls on the safe side (fetch instead of resume). The announced target is
  compared with the landing pathname rather than kept as a bare flag: a
  route that claims no frame (a profile left before its account resolves)
  would otherwise leave the flag set for whichever page arrives next, and a
  pop back to the timeline would be read as a push. Route `preload`'s
  `intent` was rejected as the signal because preload does not rerun when
  only the params of the same route change, so a profile-to-profile push
  would go unannounced.
- **A page with nothing to keep still marks a frame.** The thread route
  holds no snapshot, but if it took no place in the stack the history and
  the stack would drift: profile A → thread → A pushed again from inside
  the thread → back → back would land on the newer A frame instead of the
  one the reader is returning to. Marking is per arrival, not per mount,
  because opening a post from inside a conversation moves `:id` without
  recreating the page.
- **Rejected: keep one slot and let the profile refetch.** That walk
  is the ordinary way to read a profile; refetch on the second step back is
  the failure the 2026-08-09 amendment already ruled out for timelines.
- **Rejected: a map keyed by path without pop detection.** This is the
  2026-08-09 amendment's rejected alternative under a new name — a push to a
  path in the map would resume stale content scrolled to the top.
- **Rejected: a fixed two-deep slot (timeline + profile).** It encodes the
  current route tree into the retention component; profile → thread →
  profile already breaks it, and the follow list adds a third list.
- **The stack lives in `src/entities/`**, not in `src/pages/timeline/`
  where the slot was: three pages use it and pages may not import each
  other (ADR-0010), and `src/app/` wires it as a layout route. It imports
  no other entity and holds snapshots as `unknown`, so it depends on no
  page's content shape. The empty-snapshot rejection moved to the pages
  for the same reason: the stack does not interpret what it holds.
- Snapshots stay by reference, unbounded, and dropped on the session
  signal, as before. Scroll stays with `<Router scrollRestoration>`: the
  content comes back synchronously from the frame, so the router's offset
  restore has a rendered page to land on.
- **Added 2026-12-29: a frame also records `canGoBack`**, whether the app has
  an entry behind this one. The thread view and the who-lists read it to
  choose between a history back and a link. They used to read the preload's
  `intent`, which describes the navigation rather than the entry, so coming
  back to the entry the app was opened on offered a back that left the app
  ([#63](https://github.com/mahito1594/utaita/issues/63)).
  - It is settled when the entry is made and kept when the reader returns to
    it. A push is `true`. A first arrival, or an entry the stack does not know
    (a pop after a reload, say), is `false` and gets the link: the link is a
    safe way out where a history back may leave the app.
  - A replace overwrites the frame it leaves, as it does the history entry,
    and preserves its `canGoBack`.
  - A forward traversal, recognised by a positive delta from the browser
    history, starts a fresh frame with `canGoBack` `true` and refetches. It no
    longer resumes an older frame that happens to share its path. A memory
    history does not tell the direction, so there it is still read as a pop.
  - Rejected: a marker in `history.state`. The router owns that object: it
    drops custom keys on a replace and compares it to skip same-page
    navigations. A memory history has none, so page tests could not cover it.

## Note (2026-11-21): partly superseded by ADR-0017

Router 2 removed `createAsync`; entity fetches are now async memos over the
same `query()`s ([ADR-0017](./0017-solid-2-data-fetching.md)). ADR-0017 also
replaces three statements in the amendments above: scroll restoration is the
router's default rather than `<Router scrollRestoration>`, the router-internal
names behind the push/pop detection changed, and path params arrive decoded.
The Decision otherwise stands.

## References

- https://docs.solidjs.com/solid-router/reference/data-apis/query
- https://github.com/solidjs/solid-router/discussions/340 (hand-rolled
  pagination is the only documented pattern)
- npm registry release history for @tanstack/solid-query (v4/v5/v6 dates),
  checked 2026-07
- Prior-art survey: Elk, Phanpy, Soapbox, pleroma-fe (2026-07)
