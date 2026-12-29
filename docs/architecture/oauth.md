# OAuth sign-in

How the app obtains, stores, and gives up an access token for the instance
that serves it. Which routes need a session is covered in
[anonymous-access.md](./anonymous-access.md).

## Decision

### Flow

The app signs in with the OAuth authorization code flow against its own
origin. The pure parts (URL building, callback parsing, scope and state
checks, return-path parsing) are in `src/entities/session/oauth.ts`; storage,
redirects, and the session signal are in `src/entities/session/session.ts`.

1. On the first sign-in from an origin, the app registers itself with
   `POST /api/v1/apps`, asking for the full scope set
   `read write follow push`. Later sign-ins reuse the stored client
   credentials.
2. The app sends the browser to `/oauth/authorize` with `scope=read write`,
   `force_login=true`, and a random `state` kept in `sessionStorage`.
3. The instance redirects to `/oauth-callback`
   (`src/app/OAuthCallback.tsx`). The callback exchanges the `code` at
   `/oauth/token` only when the returned `state` equals the stored one; a
   value missing on either side is a mismatch.
4. The app stores the token only when the granted `scope` contains both
   `read` and `write`.

The app never starts step 2 on its own. Only the "Log in" button
(`src/entities/session/SignInButton.tsx`) calls `login()`.

### Storage

`src/api/token-store.ts` is the only module that persists credentials. It
keeps the client id, the client secret, and the access token in
`localStorage`. Logging out removes the token and keeps the client
credentials, so each origin registers once.

The `state` nonce and the URL to return to after sign-in live in
`sessionStorage`, so neither outlives the tab that started the round-trip.
The return URL is parsed back into an in-app path before it is navigated to
(`parseReturnPath`).

### Tokens that do not grant `read` and `write`

A token response whose `scope` lacks `read` or `write` is not stored. The app
revokes that token, waits for the revoke, and fails the sign-in with the
granted scope in the message. A token that was already stored is left
untouched, so a failed re-sign-in does not break a working session.

The scope is judged once, at the exchange, and is not stored. There is no
"signed in but read-only" state.

### Replacing and revoking tokens

- After a successful exchange, the app revokes the token that the new one
  replaces, without waiting for the answer. It does not revoke when the
  instance hands back the stored token itself.
- `logout()` clears the local token first and then sends the revoke as a
  `keepalive` request, best effort.
- The OAuth form posts in `src/api/oauth.ts` send cookies, unlike the API
  client. The reason is recorded under "Sessions and OAuth" in
  [akkoma-quirks.md](../akkoma-quirks.md).

### Tokens under the earlier read-only key

Browsers may still hold a token under the key `utaita:access_token`, which was
granted `read` only. That key is not read as a session, so such a browser
starts signed out. At a successful sign-in the app revokes that token and
removes the key only once the revoke succeeds, so a failed revoke is retried
at the next sign-in. When the instance hands that same token back from the
exchange, the failure message says so instead of reporting a scope the reader
never chose. The details are in the comments of
`src/entities/session/session.ts` and `src/api/token-store.ts`.

## Why

- **Akkoma does not implement PKCE.** Its token endpoint accepts the
  `authorization_code`, `refresh_token`, `password`, and `client_credentials`
  grants and has no `code_challenge` handling. A browser-only client therefore
  holds a client secret in `localStorage`, readable by any script on the
  origin. Sanitizing and other XSS hardening are the real defense (see
  [html-sanitizing.md](./html-sanitizing.md)), and the `state` round-trip is
  the one cheap defense against login CSRF.
- **`POST /api/v1/apps` needs no authentication**, so the client can register
  against whatever instance serves it. Registration carries no capability by
  itself, so asking for the full scope set once avoids registering again when
  the token scope widens.
- **The app is served by the instance**, so there is exactly one instance per
  origin and no instance-selection or multi-registration logic. `localStorage`
  is origin-scoped, which keeps the stored credentials matched to the
  `redirect_uri` they were registered with.
- **Akkoma's access tokens effectively never expire** (the default
  `token_expires_in` is 100 years), so a leaked token stays valid until it is
  revoked. Least privilege on the token therefore matters: the app requests
  only `read write`, not the registered `follow push`.
- **`force_login=true` is required to receive a code.** Without it, Akkoma
  answers an authorize request whose session cookie holds a valid token with
  a redirect carrying `?access_token=` instead of a code.
- **Akkoma can return a token with less scope than requested.** It may reissue
  an existing token with no screen shown, and the scope checkboxes on its
  forms are hidden by the instance stylesheet but still posted. The app
  revokes such a token before failing, so that a retry is not handed the same
  token again.
- **The app does not redirect to authorize on its own** because the consent
  screen's Cancel is a link to `/`: an automatic redirect from the gate would
  loop.

The cookie behavior behind the last three points is recorded under "Sessions
and OAuth" in [akkoma-quirks.md](../akkoma-quirks.md).

## Rejected alternatives

- **The `password` grant.** The frontend must never see the user's password.
- **PKCE.** Akkoma does not implement it.
- **Registering the app with only the scopes currently requested.** Widening
  the token scope later would need a second registration.
- **Keeping a token that lacks `write` as a read-only session.** The app has
  one kind of session, and a 401 or 403 keeps a single meaning (see
  [anonymous-access.md](./anonymous-access.md)).
- **Reading the earlier `utaita:access_token` key as a session.** Those tokens
  were granted `read` only.

## Revisit when

Akkoma gains PKCE upstream. The app should then adopt it.
