# Data fetching

This document covers how pages get server data: which fetches go through the
router's data layer, how paged lists accumulate, how a list survives leaving
its page and coming back, and what a page shows while its data is pending.

## Decision

Server state uses the data primitives of @solidjs/router and Solid. The app
does not use @tanstack/solid-query, and it does not virtualize lists.

There are two kinds of fetch, and each has its own mechanism.

| Kind | Mechanism | Where |
| --- | --- | --- |
| One answer per URL (an account, a conversation, the accounts behind a post's counts, a pinned strip) | `query()` read through an async `createMemo`, warmed by the route's `preload` | `src/pages/profile/profile-query.ts`, `src/pages/thread/thread-query.ts`, `src/pages/thread/who-lists-query.ts` |
| A list that grows while the reader is in it (timelines, notifications, a profile's posts, follow lists) | A store created by the page, fed by plain async functions | `src/entities/segments/segment-store.ts`, `src/pages/profile/cursor-list-store.ts` |

### Entity fetches

- A page reads a query as `createMemo(() => someQuery(param))`. The answer is
  a `Result` value ([api-errors.md](./api-errors.md)), so a failed request is
  cached like any other answer, and a retry is `revalidate(someQuery.keyFor(param))`.
- The layout in `src/app/App.tsx` holds the app's only `<Errored>` boundary
  and the `<Loading>` boundary that every route renders under.
- `revalidate()` returns `void`. A caller that must wait for the reloaded data
  registers an unowned `onSettled` after it, as the missing-parent fetch in
  `src/pages/thread/ThreadPage.tsx` does.
- Path params arrive from the router already decoded, and route code uses
  them as given.
- Nothing refetches on window focus or on a timer.

### Accumulated lists

The stores use no `createResource`. Plain async functions write Solid signals,
and loading flags are hand-rolled. A store is created inside the page
component and loads its first page on mount through `loadInitial`; list routes
have no `preload`.

- **The segment store** (`src/entities/segments/segment-store.ts`) serves
  lists that grow at the front: the timelines and the notifications. The list
  is an array of contiguous segments, newest first, and a gap is the boundary
  between two segments, not separate state. Infinite scroll and gap fill are
  the same operation: both extend a segment's tail with `max_id`, and segments
  merge when the fetched ids overlap the next segment. A refresh fetches
  forward with `since_id=<head id>`; a full page (`PAGE_LIMIT` in
  `src/api/pagination.ts`) may hide more items, so it becomes a new head
  segment with a gap below it. The merge, overlap and dedup logic is pure
  functions in `src/entities/segments/segments.ts`. Older-fetches are
  serialised through one queue.
- **The cursor list store** (`src/pages/profile/cursor-list-store.ts`) serves
  lists that only grow at the tail: a profile's posts and the follow lists. It
  holds one run of items and uses the tail item's id as the `max_id` cursor.
- A failed refresh does not clear a list that has content. The store's error
  is a full-page error only while the list is empty; after that the page
  shows a notice above the retained items. The thread view keeps its last
  loaded conversation in the same way ([thread-view.md](./thread-view.md)).
- A sentinel row (`src/ui/Sentinel.tsx`) observes its own visibility with an
  IntersectionObserver and asks the store for the next older page.
- Solid defers signal writes until the next flush. A decision made in the same
  tick as a write therefore reads a plain-variable mirror (the segment store's
  older-fetch queue, the cursor list's in-flight guard), and the segment store
  writes its segments through the setter's updater so that a refresh and an
  older page landing in the same tick both keep their items.

### Retention across navigation

`Retention` in `src/entities/retention/retention.tsx` is a pathless layout
route that `src/app/App.tsx` wraps around the timelines, the notifications and
the detail routes. It holds a stack of `{path, canGoBack, snapshot}` frames
that mirrors the reader's history. The module's comments explain the mechanism
in detail; the rules are these.

- **Only a snapshot outlives a page.** A page claims its frame before it
  builds its store, starts the store from the frame's snapshot if there is
  one, and hands its content back when it is disposed. A snapshot is the
  accumulated items, held by reference and never serialised, plus the
  `exhausted` verdict. A page does not retain an empty list.
- **A page resumes only on a pop.** A push appends a fresh frame however often
  the path has been visited, so a timeline tab switch starts from the top. A
  pop truncates the stack down to the newest frame for the landing path. A
  replace overwrites the frame it leaves. A forward traversal that the browser
  reports with a positive delta starts a fresh frame and refetches.
- **A resumed store does not fetch on mount.** Whether the first load is still
  owed is the store's own state, and pages call `loadInitial` unconditionally.
  Bringing a resumed list up to date is the refresh control's job.
- **A page with nothing to keep still marks a frame.** The thread view and the
  who-lists mark one per arrival, not per mount, so that the stack stays
  aligned with the history.
- **A frame records `canGoBack`**, whether the app has an entry behind this
  one. The thread view and the who-lists read it to choose between a history
  back and a link. A pushed entry answers `true`; a first arrival or an entry
  the stack does not know answers `false`; a replace keeps the value of the
  frame it overwrites.
- **The stack is dropped on an explicit session signal.** `src/app/App.tsx` passes
  `signedIn` down, and the stack empties when it turns false.
- **Retained content is unbounded.**

### Scroll position

Two mechanisms keep the reading position, and each covers a different case.

- In-place updates (prepends, gap fills, content-warning toggles) rely on
  browser scroll anchoring. The app has no correction code. In return, card
  DOM must stay stable across store updates: a page renders one flat list
  keyed by item object reference, and every non-content row (sentinel, gap
  marker, notices, the sticky bar) sets `overflow-anchor: none`, so that a
  card is always the anchor candidate.
- Returns across a navigation rely on the router's scroll restoration, which
  is on by default with the browser history. It restores the document's scroll
  offset once the navigation settles, and only on a pop. The way back from a
  detail route is therefore a history back (`navigate(-1)`), not a link,
  whenever `canGoBack` is true.

### Pending state on a route

Solid holds an already-rendered `<Loading>` boundary on its old content while
a new value is pending. This app does not show that held content when a param
changes on a mounted page.

- `ProfilePage` shows "Loading profile…" in place of its header, tab bar and
  list while `isPending(() => acct())` is true. `ThreadPage` keeps its
  "Conversation" heading and Back control and hides the conversation while
  `isPending(() => params.id)` is true.
- The row is a `<Show>` on `isPending`, not a `<Loading>` boundary owned by
  the page. `isPending` reads the param, not the answer, so that a retry's
  revalidation of the same key does not blank the page.
- Every pending read that a navigation waits on must either fall to a boundary
  rendered before the navigation (the layout's) or be gated by `isPending`. A
  fresh `<Loading>` around such a read, on a route that readers return to by
  back/forward, is a scroll-restoration bug. For this reason `WhoListsPage`
  has no page-level boundary, and a direct arrival there waits on the layout's
  fallback.
- A fresh boundary is allowed where it does not catch the read the navigation
  waits on: the pinned strip in `src/pages/profile/ProfilePage.tsx`, and the
  heading and tab counts in `src/pages/thread/WhoListsPage.tsx`.

## Why

- **The router's data layer is already a dependency.** `query()` deduplicates
  and caches, and `preload` plus `revalidate()` cover entity fetches. It has
  no page accumulation, so cursor pagination is hand-rolled. Owning cursors,
  freshness and scroll in plain Solid primitives is also a learning goal of
  the project.
- **Errors are `Result` values all the way to the component**
  ([api-errors.md](./api-errors.md)). The throw-based Suspense integration of
  a resource would add nothing to a list store.
- **A list is not a query.** The router may revalidate a cache entry on its
  own schedule, and such an entry cannot hold a list a mounted page is paging.
- **A gap as a segment boundary leaves no second piece of state to keep in
  step with the items.** The pure segment functions are tested without DOM or
  HTTP mocks ([testing.md](./testing.md)).
- **A live store cannot be retained.** A store builds memos, and a memo
  belongs to the owner that is active when it is created. A store built inside
  a page freezes when that page is disposed, and the next page would read dead
  signals.
- **A resumed store must not refresh.** A refresh prepends, which would push
  the retained content down and move the reading position that retention
  exists to keep.
- **A push must never restore.** The router restores scroll only on a pop. A
  push answered with retained content would show an old list scrolled to the
  top with no fetch, which is worse than a refetch.
- **Push and pop are told apart through `useBeforeLeave`.** The router
  announces a push or a replace with a string target and marks a replace in
  the event's options. The browser history announces a back/forward with the
  numeric delta, and only when it knows the delta. A memory history announces
  nothing. "No push was announced for the landing path" therefore identifies a
  pop on both histories, and every misjudgement falls on the safe side: the
  page fetches instead of resuming. These are properties of @solidjs/router
  2.0.1 (`navigatorFactory` in
  `node_modules/@solidjs/router/dist/routing.js`, `notifyIfNotBlocked` in
  `node_modules/@solidjs/router/dist/routers/history.js`).
- **The stack must stay aligned with the history.** Without a frame for the
  thread view, the walk profile A → thread → A again → back → back would land
  on the newer frame for A instead of the one the reader is returning to.
- **`canGoBack` describes the entry, not the navigation.** The preload's
  `intent` describes the navigation, so a return to the entry the app was
  opened on would offer a history back that leaves the app. Where the stack
  does not know the entry, a link is the safe way out.
- **Structural disposal does not drop the stack on sign-out.** The auth gate
  is a non-keyed `<Show>`, and the detail routes sit outside it, so nothing
  unmounts `Retention` when a session ends. An explicit signal keeps one
  reader's lists out of the next session.
- **The stack lives in `src/entities/`** because several pages use it and
  pages may not import each other
  ([directory-structure.md](./directory-structure.md)). It holds snapshots as
  `unknown`, so it depends on no page's content shape, and the pages decide
  what is worth retaining.
- **The document is the scrolling container**, so `window.scrollY` is the
  whole quantity the router has to restore. The content comes back
  synchronously from the frame, so the restore lands on a rendered list.
- **A fresh `<Loading>` settles the navigation on its fallback.** The router
  then restores scroll against a page that is only the fallback row, and the
  reader lands at the top. This was reproduced on a back to the profile
  against the reference instance on 2026-11-21. A warm cache does not avoid
  it, because the boundary still meets a pending value on its first pass. A
  read that falls to the layout's already-rendered boundary holds the
  navigation until the content exists.
- **Held content would stand under the wrong URL.** On a back/forward the
  browser's URL has already moved, so a held update would leave the previous
  account or conversation on screen under the new address.
- **WebKit limits scroll anchoring.** Stable Safari had not shipped
  `overflow-anchor` when checked on caniuse in 2026-07, so a prepend may shift
  the viewport there. The app accepts this and does not compensate in code.
- **A cap on retained content waits for evidence.** A return re-renders every
  retained card. Measured on the reference instance on 2026-08-09, that cost
  about 0.8 ms per card (about 106 ms at 100 cards), paid once per return. A
  cap would also bound memory and would belong beside `appendOlder` as a pure
  function.

## Rejected alternatives

- **@tanstack/solid-query.** Its major versions break APIs on a regular
  cadence (v4 in 2022-07, v5 in 2023-10, v6 in beta in 2026-06, per the npm
  registry), and this project optimizes for low maintenance. Its infinite
  query also hides the cursor pagination the project wants to own.
- **`createResource` feeding the list store.** With errors as `Result` values,
  its Suspense integration buys nothing.
- **Hand-rolled list virtualization.** Lists are not virtualized. If timeline
  performance ever demands it, the project picks a library.
- **Retaining a live store.** It freezes when the page that created it is
  disposed, as described above. No test that stays on one page can see that
  failure.
- **One retention slot.** A profile opened from a timeline evicts the
  timeline's snapshot, and the second step back refetches.
- **A map keyed by path, without pop detection.** A push to a path in the map
  would resume old content scrolled to the top.
- **A fixed two-deep slot (timeline and profile).** It encodes the route tree
  into the retention component, and profile → thread → profile already breaks
  it.
- **Tracking the history delta to model every traversal.** It would cover two
  cases the stack does not: a forward traversal resuming instead of
  refetching, and a multi-entry pop onto a path visited more than once
  resuming the exact visit instead of the newest. The price is a second
  history model to keep in step with the browser's, and neither gesture is
  part of reading.
- **Route `preload`'s `intent` as the push/pop signal.** A preload does not
  rerun when only the params of the same route change, so a profile-to-profile
  push would go unannounced.
- **A `canGoBack` marker in `history.state`.** The router owns that object: it
  drops custom keys on a replace and compares the object to skip same-page
  navigations. A memory history has none, so page tests could not cover it.
- **A caller-side "is this store new" flag.** It would eventually disagree
  with the store's own state, and the visible failure is a page stuck on
  "Loading…" with no request in flight.
- **Code that corrects scroll position after a list update.** Browser scroll
  anchoring does this job where it exists.
- **A page-level `<Loading>` keyed on the param.** It is a fresh boundary and
  breaks scroll restoration, as described above.
- **Solid's held update on a param switch.** Whether held content reads better
  in practice is a UX question for dogfooding; it is not adopted today.

## Revisit when

- Reconsider a normalized cache, and with it solid-query, if reflecting one
  write (a favourite, a boost) across every view that holds the same status
  becomes unmanageable with these primitives. Today each list, query and
  retention snapshot holds its own copy of a status, and none offers a way to
  replace one.
- Add a cap on retained content if dogfooding shows that returning to a deeply
  read list feels slow.
