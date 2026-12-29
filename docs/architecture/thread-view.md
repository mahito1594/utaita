# Thread view

This document covers the conversation page at `/statuses/:id`: what a thread
is about, how its shape is derived from the API, how it is fetched, and who
owns the scroll offset. The visual rules for rows, the spine and the plane are
in [design.md](../design.md).

## Decision

### A thread has one subject, and opening a reply re-roots it

A thread is about exactly one status, the subject, which is the status named
by the URL. Opening another post from inside a conversation navigates to that
post's own thread, where the post the reader came from is one row of the
ancestor chain. There is no second kind of focus and no in-place expansion, so
the URL is the whole of the view's state. How a tap on a card opens a thread
is described in [in-app-navigation.md](./in-app-navigation.md).

### The tree is re-derived on the client

`buildThread` in `src/pages/thread/thread-tree.ts` is a pure function that
turns the subject and its `/context` into the rows the page draws.

- It ignores the split between `ancestors` and `descendants`. It merges both
  arrays with the subject into one set and derives the shape from
  `in_reply_to_id` alone.
- It orders siblings by `created_at`. The id only breaks ties.
- It emits rows in display order: the ancestor chain from the root down, the
  subject, then the subject's descendants depth-first, so one branch reads as
  one uninterrupted run.
- It leaves out replies on other branches, which hang off an ancestor without
  leading to the subject. The reader reaches them by opening that ancestor.
- It keeps statuses that no chain of replies ties to the subject or its
  ancestors, and marks them `detached`. The page draws them last, under the
  heading "Not connected to this post".
- It drops a detached run that is tied to the conversation only by a quote,
  because that run is another conversation sharing the same context.
- Each row records what it replies to, including the case of a parent the
  instance has never fetched. The handling of that case is described in
  [in-app-navigation.md](./in-app-navigation.md).

The Akkoma behaviors behind these rules are listed under "Conversations" and
"Statuses" in [akkoma-quirks.md](../akkoma-quirks.md).

### Rows are flat, and nothing on the subject's branch is collapsed

`src/pages/thread/ThreadPage.tsx` draws every row at the same offset, whatever
its depth. Every ancestor and every descendant of the subject is rendered in
full; there is no "show more replies" and no depth cut.

### The subject and its context are one cache entry

`threadQuery` in `src/pages/thread/thread-query.ts` is a router `query()` that
fetches the status and its `/context` together and caches them under one key.
The route's `preload` (`preloadThread`) starts the request, and the page reads
the query through an async memo. The primitives are described in
[data-fetching.md](./data-fetching.md).

- The query returns a `Result`, so a failed thread is a cached value like any
  other answer, and a retry is a `revalidate` of the key. See
  [api-errors.md](./api-errors.md).
- The failure records which of the two requests failed.
- When a reload fails while a conversation is on screen, the page keeps the
  last successful conversation for that `:id` and shows the failure above it.
- While another post's conversation is loading, the conversation being left is
  not drawn under the new URL.

### The scroll offset has two owners, chosen by how the reader arrived

When the reader asks for a conversation, the page scrolls the subject into
view and focuses it. When the reader walks back into a conversation through
history, the router's scroll restoration restores the offset and the page does
nothing.

- The way back is a history back, not a link. When the app cannot tell that a
  history back stays inside the app, as for a thread opened from a shared
  link, the page offers a "Home" link instead. `useCanGoBack` in
  `src/entities/retention/retention.tsx` answers this per arrival.
- The navigation that causes an arrival records it, and the page consumes the
  record once per `:id`. `requestThread` and `takeThreadRequest` in
  `src/entities/status/open-thread.ts` hold the record. A card tap calls
  `requestThread` before navigating, and `preloadThread` calls it when the
  router's `intent` is `navigate` or `initial`.
- Nothing about an arrival may be read once and kept in the page, because the
  page component survives a change of `:id`.
- When an ingested parent is inserted above the subject, the page holds the
  subject at the viewport position it had before the rebuild.

## Why

- Re-rooting makes any position in a conversation shareable by its URL.
- Akkoma splits `/context` into `ancestors` and `descendants` by local
  insertion order, so a parent ingested after its child comes back under
  `descendants`. Status ids record insertion order too, so they match
  chronology only for posts that arrived through a timeline. Both facts are in
  [akkoma-quirks.md](../akkoma-quirks.md).
- Federation loses posts in the middle of a conversation. Silently discarding
  a branch that lost its link is worse than showing it under a heading that
  says it could not be connected.
- Indentation would spend width that a phone does not have and would make a
  deep branch narrower than a shallow one. Who a post answers is already on
  its own card, and depth-first order carries the structure.
- Not collapsing is a bet on the conversations of the reference instance,
  which are small: a sample of 240 statuses contained none with two or more
  replies. It is not a claim that the view scales.
- Ingesting an unfetched parent rewrites the subject's own `in_reply_to_id`.
  A revalidation that refreshed the context alone would rebuild the tree from
  a stale subject, which is why the two requests share one cache entry.
  `/context` never contains the status it is about, which is why there are two
  requests.
- Scroll restoration applies to traversals only and gives up as soon as a
  scroll it did not make arrives. Scrolling to the subject on a traversal
  would therefore lose the restored offset and replace it with another. A link
  back to the timeline would be a push, and a push has no offset to restore.
- @solidjs/router keys a route context by its route definition. A change of
  `:id` alone reuses the context and does not run `preload` again, and
  `preload` is the only place the router's `intent` is readable. The
  navigation therefore has to record the arrival itself.
- The browser's scroll anchoring cannot hold the subject when a parent is
  inserted, because every row is rebuilt from a new object on a reload and the
  whole list is replaced.

## Rejected alternatives

- **Trusting the `ancestors` / `descendants` split of `/context`, or ordering
  by id.** Both follow local insertion order on Akkoma and misplace a post
  that was ingested late.
- **Indenting replies by depth.** The reason is given under "Why".
- **Collapsing long branches or cutting at a depth.** The measured
  conversations are too small to design it against.
- **Separate cache entries for the subject and the context.** Revalidating one
  without the other rebuilds the tree from stale data.
- **A link back to the timeline in place of a history back.** A push drops the
  reading position that the excursion was supposed to keep.
- **Reading the router's `intent` once in `preload` and keeping it.** It goes
  stale as soon as `:id` changes without a new route context.

## Revisit when

Revisit the decision not to collapse when real use meets conversations large
enough that drawing every descendant in full gets in the reader's way.
