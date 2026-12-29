# In-app navigation

This document covers what a tap or click does inside the app: which actions
stay in the app, which ones may leave it, and where keyboard focus goes when a
navigation opens another page.

## Decision

### Default actions stay in the app

The rule: the default tap or click on anything the app draws never navigates
outside the app. External navigation happens only through an affordance that
is itself a link to somewhere else.

- **Status cards.** A tap anywhere on a card opens that status's conversation
  in the app, and the timestamp is the permalink to the same route. The card
  is not wrapped in an anchor. The permalink is a real anchor, which serves
  the keyboard, screen readers and modified clicks, and one delegated click
  handler in `src/entities/status/StatusCard.tsx` routes a tap elsewhere on
  the card through the same navigation. `opensThread` in
  `src/entities/status/open-thread.ts` decides whether a click counts as a tap
  on the card. It excludes descendants by element kind (links, buttons, form
  controls, native players, dialogs), not by region, and it ignores a click
  that arrives while text is selected. The quote card and the notification row
  use the same function.
- **Mentions.** A mention in a status body navigates to the in-app profile
  page. `src/entities/status/StatusContent.tsx` handles mention clicks with
  one delegated listener and resolves the anchor's `href` against the status's
  own `mentions` (`mentionPath` in `src/entities/status/mention.ts`). A
  mention anchor that matches none of them opens its `href` in a new tab.
- **Other links in a status body.** A plain URL or hashtag in a body is an
  ordinary link and opens in a new tab. A link is an explicit affordance by
  itself. The app does not try to recognize fediverse status URLs in bodies.
- **Quoted posts.** The quoted status arrives as structured data in the
  `quote` field, so drawing and opening it needs no URL handling.
- **URL shapes.** `statusPath` in `src/entities/status/url.ts` and
  `profilePath` in `src/entities/status/mention.ts` are the only places that
  build the two in-app permalinks.

URLs that the API delivers as JSON fields do not pass through the sanitizer
described in [html-sanitizing.md](./html-sanitizing.md). `safeExternalHref` in
`src/entities/status/url.ts` is the scheme check for them, and only a value it
returns may be rendered as an external link.

### An unfetched parent is ingested only on request

Akkoma marks a reply whose parent it has never fetched with a placeholder id
and keeps the parent's ActivityPub id beside it; see "Conversations" in
[akkoma-quirks.md](../akkoma-quirks.md). The conversation view draws such a
reply with a placeholder above it (`src/pages/thread/UnfetchedParent.tsx`).

- The placeholder appears whenever the parent is not on the instance. Nothing
  resolves a parent automatically, in the conversation view or anywhere else.
- The placeholder's primary control is a button that asks the instance to
  ingest the parent (`resolveStatus` in `src/pages/thread/thread-api.ts`).
  After a successful ingest the conversation is reloaded and the parent
  becomes a row of its own.
- A link to the original post, marked "External source", sits beside the
  button from the start. It is secondary to the button, and it is offered only
  when the ActivityPub id is an `http:` or `https:` URL.
- When the reply carries no ActivityPub id, the placeholder states that the
  parent is missing and offers no control.
- `resolveStatus` accepts a result only when its `uri` equals the id it asked
  for. Any other answer is reported as "the instance does not have the post".

### Focus follows a push to another page

A push that opens another page moves focus to the landing spot that page
names, once the navigation has settled and without scrolling.
`ArrivalFocus` in `src/entities/arrival/arrival-focus.tsx` implements this and
wraps the routed content inside `<main>` in `src/app/App.tsx`. A page names
its landing spot by calling `useArrivalLanding` during setup.

| Page | Focus lands on |
| --- | --- |
| Profile | the account's name |
| Who-lists | the page's heading |
| Notifications | the "Notifications" heading |
| Conversation | the opened post, or the "Conversation" heading when the post did not load |
| Timelines | the current tab, because a timeline has no heading of its own |
| A page that names no landing spot, or has not drawn it | `<main>` |

Focus is not moved in these cases:

- A history traversal does not move focus. This covers the browser's Back and
  Forward and the app's Back button.
- A replace does not move focus. The tab switch under a post is a replace.
- A push onto the path it starts from does not move focus. The media overlay
  is such a push.
- A push within one page does not move focus while focus is still inside
  `<main>`. Timeline tabs, profile tabs and follow counts are such moves.
- The first load of the document does not move focus, with one exception: the
  conversation view focuses its opened post on a first load too
  (`src/pages/thread/ThreadPage.tsx`).

A push within one page does move focus to that page's landing spot when the
push leaves focus outside `<main>`. This happens when the link went away with
the section it stood in, which leaves focus on `<body>`, and when the link is
in the header.

`ArrivalFocus` recognizes a push by the router's `useBeforeLeave` event with a
string target and no `replace` option, which is the same signal reading
position retention uses (see [data-fetching.md](./data-fetching.md)). A
navigation that the router does not announce this way counts as a traversal,
so a misjudgement leaves focus alone.

Two details of the mechanism are rules for new code:

- A landing spot that is not focusable gets `tabindex="-1"` at the moment it
  is focused and loses it on blur. `<main>` must not carry a standing
  `tabindex`, because every click on plain text would then move focus to it.
- A new page calls `useArrivalLanding`. A page that does not lands on
  `<main>`. A page whose component survives a change of subject passes a `key`
  so that the change counts as an arrival.

The focus ring is left to the browser's `:focus-visible`.

### A control that succeeds and disappears hands focus on

The button that ingests an unfetched parent disappears when the ingest
succeeds. The conversation view then moves focus to the row of the post the
button brought in, and scrolls that row into view only when it is outside the
viewport. When the ingest fails, the button stays and keeps focus.

## Why

- Remote content makes it easy to leave the app by accident, because unfetched
  parents, mentions and pasted status URLs all point at other instances.
  Opening another instance's page in a new tab loses the reading context.
- Anchors must not be nested, and a card already contains links. This is why
  the card is not one large anchor.
- Selecting tap-exempt descendants by element kind means that a part of the
  card stops opening the conversation on the day it becomes a control, with no
  list of regions to update.
- There is no reliable way to tell a status URL from any other URL in a body
  before fetching it. An unfetched parent is different, because the API names
  its ActivityPub id.
- Three constraints rule out resolving a parent automatically. A resolve takes
  about 2.6 seconds on the reference instance (see
  [akkoma-quirks.md](../akkoma-quirks.md)). A resolve is a write to the
  instance's database and a request to another server, so a view that started
  one by rendering would commit the instance to side effects the reader never
  asked for, once per reply in sight. And the endpoint is a search: when
  Akkoma cannot obtain the object it falls back to a full-text search for the
  id as a plain string (`do_search` in Akkoma's database
  search backend), so a post that merely links to the
  parent can come back in its place. The `uri` check exists for the same
  reason.
- The external link is shown from the start because hiding it until a failure
  would make the reader wait for a resolve to discover that it exists. The
  rule forbids external navigation as the default action, and a marked
  secondary link next to the primary button is not a default action.
- Following a link by keyboard usually removes the link along with the page it
  was on. Without a focus move, focus falls to `<body>` and nothing tells a
  screen reader that another page arrived. A link in the header stays mounted
  and keeps focus, which does not announce the new page either.
- A control that removes itself by succeeding has the same problem at a
  smaller scale: focus would fall to `<body>` with no sign that anything
  arrived.

## Rejected alternatives

- **Resolve an unfetched parent while rendering the conversation, and show the
  placeholder only on failure.** The three constraints under "Why" rule it
  out.
- **Show the external link only after a resolve fails.** The reader would pay
  the resolve's wait to learn that the link exists.
- **Resolve fediverse status URLs found in status bodies in the app.** A
  status URL cannot be told from any other URL before it is fetched.
- **Focus the Back control on arrival.** The profile, notifications and
  timeline pages have none, and its name does not say which page arrived.
- **Always focus `<main>`.** It needs one place to wire, but `<main>` has no
  name to announce.
- **A visually hidden heading on the timelines.** It would remove the
  timeline exception from the landing table, but a keyboard user would see no
  focus ring.
