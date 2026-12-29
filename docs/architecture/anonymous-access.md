# Anonymous access and the sign-in gate

Which routes render without a session, how a page reacts when the instance
refuses an anonymous request, and what logging out does. How a session is
obtained is covered in [oauth.md](./oauth.md).

## Decision

### What the gate wraps

The sign-in gate (`AuthGate` in `src/app/App.tsx`) wraps the timeline routes
(`/`, `/local`, `/bubble`, `/federated`) and the notifications page
(`/notifications`). Every other route renders for an anonymous visitor and
fetches anonymously: a thread, the who-lists under it, and a profile with its
tabs and follow lists. The not-found page is outside the gate too.

Every new route must be placed on one side of the gate. The dividing line is
what a reader would hand to someone else: a URL that names a post or a person
is shareable and sits outside the gate, and a feed sits inside. The
notifications page is inside because it is personal to the reader.

The gate is a layout route. It renders the login screen
(`src/app/LoginScreen.tsx`) in place at the URL that was opened, and there is
no `/login` URL. The OAuth callback route is a sibling of the gate, not a
child. For an anonymous visitor the header shows a "Log in" button on every
path except those where the gate screen itself can be showing
(`gateScreenPaths`).

### Anonymous requests send no credentials

The API client (`src/api/client.ts`) sets `credentials: "omit"` and adds the
`Authorization` header only when a token is stored. The OAuth form posts in
`src/api/oauth.ts` are the one exception and send cookies. The Akkoma behavior
that forces both is recorded under "Sessions and OAuth" in
[akkoma-quirks.md](../akkoma-quirks.md).

### The server's answer decides visibility

The pages do not decide what an anonymous visitor may read. They do not
inspect a status's `visibility` or the instance's settings to hide anything;
they render the response.

| Response | Session | Message (`src/entities/session/failure-message.ts`) | "Log in" offered |
| --- | --- | --- | --- |
| 401 or 403 | any | "Sign-in required to view …" | yes |
| 404 | signed out | "Couldn't find … on this instance, or it needs a sign-in to see." | yes |
| 404 | signed in | "Couldn't find … on this instance." | no |

`offersSignIn` in `src/entities/session/session.ts` holds the last column.
The error rows of the ungated pages (`src/pages/thread/ThreadPage.tsx`,
`src/pages/thread/WhoListsPage.tsx`, `src/pages/profile/ProfilePage.tsx`,
`src/pages/profile/FollowList.tsx`) render a `SignInButton` when it is true. A
401 or 403 does not clear the stored token. The unmatched-route page offers no
"Log in".

A write must not be reachable from an ungated page without its own sign-in
check, because the instance answers 403 to anonymous requests on endpoints
that need a user.

### Logging out reloads the document

The header's "Log out" calls `logout()` and then `window.location.reload()`
without waiting for the revoke (`signOut` in `src/app/App.tsx`). `logout()`
clears the local session first and sends the revoke with `keepalive`. The
reload fetches the current URL again anonymously.

### A sign-in this tab started wins over a stored token

The callback (`src/app/OAuthCallback.tsx`) exchanges the `code` whenever this
tab holds a pending `state`, even when a token is already stored. A callback
URL visited without a pending `state` while signed in navigates to the saved
return path without an exchange.

## Why

- A thread or profile link shared with someone who has no account, or who is
  not signed in on this browser, would otherwise show a login screen for a
  post that is public.
- Akkoma does not require a session for these pages. What it answers to an
  anonymous request, per endpoint and visibility, is recorded under
  "Anonymous requests" in [akkoma-quirks.md](../akkoma-quirks.md). In
  particular a private or direct status answers 404, not 401, which is why a
  404 while signed out offers a sign-in.
- The instance operator's settings decide what an anonymous visitor can read.
  A frontend-side veil could only disagree with them.
- Rendering the gate in place keeps the opened URL as the destination that
  `login()` saves, so a deep link survives a sign-in from any page.
- Logging out is a data boundary. An ungated page stays mounted across a
  logout, and so would whatever it fetched with the token, such as a
  followers-only thread or a locked account's posts. A reload drops all of it
  at once.
- The stored token may be one the instance no longer honours, and a 401 does
  not clear it. If the callback short-circuited on a stored token, "Log in"
  could not sign anyone in.

## Rejected alternatives

- **One gate over every route.** A shared link to a public post would show a
  login screen.
- **Deciding visibility on the client** from `visibility`,
  `restrict_unauthenticated`, or the instance's `public` flag. The server
  already decides, and a second opinion could only be wrong.
- **Clearing each cache by hand at logout.** It would have to be remembered
  for every cache added later.
- **Anonymous access to the public timelines.** Akkoma serves them, but a
  shareable link is a post or a person, not a feed.
