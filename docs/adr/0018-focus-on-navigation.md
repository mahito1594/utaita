# 0018: Focus follows a navigation to another page

- Status: accepted
- Date: 2026-12-29

## Context

Following a link by keyboard usually removes the link along with the page it
was on. Focus falls to `<body>`, and nothing tells a screen reader that
another page arrived ([#64](https://github.com/mahito1594/utaita/issues/64)).
Only the thread view handles this today, by focusing the opened post
([ADR-0014](./0014-thread-view.md)).

Reproduced on main (43ada9b) in Chromium with a mocked API: focus ends on
`<body>` after card → profile, post → who-list, account row → profile and
notification → profile. The next Tab continued inside the new content rather
than at the top of the document. Other browsers and screen readers were not
tried. When the link sits in the header, which stays mounted, focus stays on
that link instead, which does not announce the new page either.

## Decision

**A push that opens another page moves focus to that page's heading**, once
the navigation has settled, without scrolling.

| Page | Focus lands on |
| --- | --- |
| Profile | the account's name |
| Who-lists | "Post by …" |
| Notifications | "Notifications" |
| Thread | the opened post, as today; "Conversation" if it failed to load |
| Timelines | the current tab, as the page has no heading of its own |
| No heading (sign-in screen, profile that failed to load) | `<main>` |

**Focus is not moved** by:

- a history traversal: the browser's Back and Forward, and the app's Back
  button when it is a history back;
- a move within one page whose control is still there: timeline tabs, profile
  tabs and follow lists, who-list tabs (a replace), the media overlay (a push
  on the same path);
- the first load of the document, the sign-in return included. The thread
  keeps focusing its post there.

A push within one page does move focus to that page's landing when it leaves
focus outside `<main>`: on `<body>`, because the link went with the section it
stood in (an author's own link on another of their profile tabs), or on a link
in the header ("utaita" from another timeline).

Push, replace and traversal are told apart by the signal retention already
uses, `useBeforeLeave` (ADR-0004, ADR-0017). A navigation it does not announce
counts as a traversal, so a misjudgement leaves focus alone.

**A control that disappears because it succeeded hands focus to the first
thing it brought.** The thread's missing-parent button already does this. The
gap marker follows: focus goes to the first post or notification it loaded,
or to the row after the gap if it loaded none, and only if focus was still on
the button ([#185](https://github.com/mahito1594/utaita/issues/185)).

## Consequences

- A landing spot that is not focusable gets `tabindex="-1"` when it is focused
  and loses it on blur. A standing one on `<main>` would take focus on every
  click on plain text.
- The focus ring is left to the browser's `:focus-visible`. In Chromium it
  shows after a keyboard activation and not after a click.
- Tab from a who-list's heading goes to the tabs; Back is one Shift+Tab away.
- After Back, focus is still on `<body>`. Returning it to the link the reader
  left from is not part of this decision.
- Closing the media overlay also drops focus; that is
  [#186](https://github.com/mahito1594/utaita/issues/186), not this rule.
- A new page has to name its landing spot (`useArrivalLanding` in
  `src/entities/arrival/`); one that does not lands on `<main>`.

## Alternatives

- **Focus the Back control.** Profile, notifications and timelines have none,
  and its name does not say which page arrived.
- **Always focus `<main>`.** One place to wire, but it has no name to announce.
- **A visually hidden heading on the timelines.** It fits the rule without an
  exception, but keyboard readers would see no focus ring.

## References

- [ADR-0004](./0004-data-fetching.md), [ADR-0014](./0014-thread-view.md),
  [ADR-0017](./0017-solid-2-data-fetching.md)
