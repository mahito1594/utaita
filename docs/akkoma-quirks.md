# Akkoma quirks

Behavior of Akkoma that differs from what its OpenAPI spec or the Mastodon API
suggests, and that this client has to work around. Each entry ends with how
and when it was confirmed: measured against the reference instance (Akkoma
3.19–3.20) or read in the Akkoma source. An entry without a date was not
re-measured after the initial survey.

Re-measure an entry before relying on it after an Akkoma upgrade, and correct
it in place.

## API surface

- The API is roughly Mastodon 2.7.2 plus extensions, so newer Mastodon
  endpoints may not exist. The spec the instance serves at `/api/openapi` is
  the reference.
- Some endpoints return stub values: `/api/v1/trends` and
  `/api/v1/suggestions` answer `[]`, and `/api/v1/featured_tags` answers 404.
- The served spec lags the real responses. `Attachment.blurhash`,
  `Attachment.meta`, and an emoji reaction's `url` and `account_ids` are
  absent from the spec but present on the wire. Fields missing from the
  generated types are read by parsing at the boundary
  (`src/entities/status/parse.ts`). In the other direction, a poll's `voted`
  and `own_votes` are nullable in the spec, but the keys are missing
  altogether in an anonymous response. (Measured 2026-07-13.)
- `pleroma.content` and `pleroma.spoiler_text` are maps keyed by MIME type,
  because a post can have several source formats (Markdown, MFM, …). The
  client renders the HTML in `content` as it is and has no MFM renderer.
- Pagination is carried by the `Link` header only; the response body has no
  cursor. `limit` is clamped to 40 whatever is asked. (Measured 2026-07-07.)

## Sessions and OAuth

The source facts in this section were read at Akkoma `develop`, commit
[`a69f0b9e3`](https://akkoma.dev/AkkomaGang/akkoma/src/commit/a69f0b9e3/), on
2026-11-01, unless an entry says otherwise.

- Akkoma supports exactly the `authorization_code`, `refresh_token`,
  `password` and `client_credentials` grants. **PKCE is not implemented**:
  nothing in `o_auth_controller.ex`, `token.ex` or `authorization.ex` handles
  `code_challenge` or `code_verifier`.
- `POST /api/v1/apps` requires no authentication (`:skip_auth`), so a client
  can register itself against whatever instance serves it. An app registered
  without a scope parameter defaults to `["read"]`.
- Access tokens effectively never expire: `token_expires_in` defaults to 100
  years. A leaked token stays valid until it is revoked.
- **A Bearer token is mirrored into an httpOnly session cookie, and a request
  without an `Authorization` header is authenticated by that cookie.**
  `SetUserSessionIdPlug` stores the token in the session on any authenticated
  API request, and `OAuthPlug` falls back to the session's token when neither
  a parameter nor a header carries one. The app is same-origin in production
  too, so an "anonymous" request after a logout or a failed revoke would be
  authenticated. The API client therefore sends `credentials: "omit"`
  (`src/api/client.ts`). (Akkoma source, 2026-09-19; the cookie surviving on
  localhost behind the dev proxy was measured 2026-07-06.)
- The session cookie (`Plug.Session`) has no `max_age` and lives for the
  browser session. Exchanging a code at `/oauth/token` writes that token and
  the user into it (`after_token_exchange`). `/oauth/revoke` drops the token
  from the cookie only when it is the one being revoked, and never drops the
  user (`token_revoke`). The OAuth form posts (`src/api/oauth.ts`) therefore
  must not omit credentials.
- **`/oauth/authorize` branches on the cookie.**
  - With a valid token and no `force_login`, it redirects at once with
    `?access_token=` instead of a code. With `force_login=true` it shows the
    consent screen.
  - With only the user left in the cookie, `force_login` is ignored. If this
    app and user still have an unexpired token and authorization, a code comes
    back with no screen, and exchanging a spent code returns the most recently
    updated existing token (`maybe_reuse_token`).
  - Otherwise, and with no cookie at all, the password form appears.
- Both authorize forms post the scopes as checkboxes (`_scopes.html.eex`), but
  the instance's stylesheet hides them (`static-fe/forms.css`), so the reader
  cannot narrow the grant on the page. A token with less scope than requested
  still comes back when the instance reissues an existing one, or when the
  form is posted with boxes unticked by other means.
- Cancel exists only on the consent screen and is a link to `/`, so no
  `access_denied` reaches the OAuth callback. The password form has no Cancel.

## Anonymous requests

- The response to an unauthenticated request differs per endpoint: the home
  timeline answers 403 `{"error": "Invalid credentials."}`, and the public
  timelines answer 401 `{"error": "authorization required for timeline
  view"}`. Treating only 401 as "needs a sign-in" misses the first.
- **What an anonymous request gets depends on visibility.** With
  `instance.public: true` (the default), public and unlisted statuses,
  `/context`, accounts, account statuses, follow lists and who-lists answer
  200. A private or direct status answers **404**, not 401 or 403
  (`visible_for_user?` is false for a nil user). `verify_credentials` and
  `/accounts/relationships` answer 403. With `instance.public: false`,
  `/context` answers 403 whatever the visibility, while the status itself is
  still returned. The client does not hide anything by `visibility`; it
  follows the response. (Measured 2026-09-16.)

## Statuses

- Custom emoji are delivered as `:shortcode:` text inside `content`, not as
  `<img>`. The client replaces them using the `emojis` array. (Measured
  2026-07-13.)
- A remote attachment may lack `blurhash`, `meta` and focal-point data.
- An emoji reaction with a Unicode emoji has `url: null`. A remote custom
  emoji has `name` in the form `shortcode@host` and an image URL in `url`. The
  same array arrives twice, as top-level `emoji_reactions` and as
  `pleroma.emoji_reactions`. (Measured 2026-07-07.)
- **The `emoji_reactions` embedded in a status and
  `/api/v1/pleroma/statuses/:id/reactions` have different shapes.** The
  embedded one carries `account_ids` (an array of ids) only; the endpoint
  carries `accounts` (an array of `Account`). The spec's
  `EmojiReactionController.index` also copies the parameter definition of
  `/reactions/{emoji}`, so the generated type demands an `emoji` that the path
  does not have. openapi-fetch substitutes only the `{name}` placeholders in
  the template, so passing an empty string is harmless
  (`src/pages/thread/who-lists-api.ts`).
- The server appends a "RE:" link in `<span class="quote-inline">` to the
  `content` of a quote post; the author's source (`akkoma.source.content`)
  does not contain it. The client removes it only when it draws the quote
  card. `quote` nests the full quoted status one level deep, and `quote` and
  `quote_id` are the fields to trust: a redundant `quoted_status` copy exists
  only inside the nested object, and there is no `quote_visible`-style flag.
  (Measured 2026-07-13 on a local self-quote.)
- **A status's `pinned` is set whoever is asking.** Against the spec's "only
  present when pinnable", `StatusView.pin_data/2` looks at the author's
  `pinned_objects`, not at the viewer, and an anonymous request gets `pinned:
  true` too. It cannot be used to tell whether the viewer is the author.
  (Akkoma source, 2026-09-13.)
- **Status ids sort lexically in time order only for posts that arrive through
  a timeline.** Ids are 18-character base62 flake ids, and a newer one is
  larger. (Measured 2026-07-20: a real page of 40 was in descending order by
  both id and `created_at`, with every id 18 characters long.) But a flake id
  reflects insertion into the local database, so an old post fetched later
  gets a newer id. (Measured 2026-08-09: a parent whose `created_at` was 1–2
  minutes older had a larger id than its child.) Order posts within a
  conversation by `created_at`. Timeline pagination, segment merging and
  deduplication (`src/entities/segments/`) rely on the server's id order and
  are unaffected; the test fixtures' ids are designed around the same
  property.

## Conversations

- When a reply's parent has not been fetched into the local database,
  `in_reply_to_id` is the placeholder string `"_"` rather than a real id, and
  so is `in_reply_to_account_id`. The real parent appears only in
  `akkoma.in_reply_to_apid`, an ActivityPub URI. `/api/v2/search` with
  `resolve=true` makes the server fetch it, after which the context can be
  requested again. (Measured 2026-07-07. How far up a thread a resolve reaches
  is unverified.) One resolve takes about 2.6 seconds. (Measured 2026-08-09,
  two samples.)
- **A resolve that cannot locate the object falls back to a full-text
  search for the URI as a plain string**, so `/api/v2/search` can answer with
  unrelated statuses. `do_search` in `lib/pleroma/search/database_search.ex`
  calls `fts_search` whenever `maybe_locate_apid` finds nothing. Accept a
  result only when its `uri` equals the requested one
  (`src/pages/thread/thread-api.ts`). (Akkoma source, local checkout
  v3.16.0-455, 2026-12-29.)
- **The split between `ancestors` and `descendants` in
  `/api/v1/statuses/:id/context` cannot be trusted.** A parent brought in
  later by a resolve lands in the child's `descendants`. The child's
  `in_reply_to_id` does change to the real id, so the link itself is right.
  Take the union of ancestors, descendants and the subject, build the tree
  from `in_reply_to_id` alone, and derive ancestors and descendants on the
  client (`src/pages/thread/thread-tree.ts`). (Measured 2026-08-09, reproduced
  2 of 2.)
- **A quote post that is not a reply inherits the context of the post it
  quotes.** `CommonAPI.Utils.make_context/1` uses the quote's context when
  there is no `in_reply_to`, and `/context` collects by matching context and
  splits ancestors from descendants by id order alone. The quoting post's
  `/context` therefore contains the quoted post and its whole thread, and the
  quoted post's `/context` contains the quoting post and its replies, with no
  reply chain between them. The inheritance happens on the instance that
  created the post: a receiving instance does not rebuild a context from
  `quoteUri`, but it keeps the `context` of the object it received
  (`Transmogrifier.fix_context/1`). Quotes from remote Akkoma or Pleroma
  instances are mixed in the same way, so do not filter by local origin. When
  rebuilding a thread, drop detached chains that connect to it through a quote
  (`src/pages/thread/thread-tree.ts`). (Akkoma source, 2026-09-16.)
  - In `make_context/1` the `in_reply_to` clause comes before the `quote`
    clause. A quote that is also a reply inherits its parent's context, so a
    quote link on a reply is not evidence of a mixed context.
  - When the viewer mutes or blocks the quoted post's author, or cannot see
    the quoted post, `maybe_render_quote` returns nil and `quote` is null, but
    `quote_id` remains (`status_view.ex`). Follow the quote relation through
    `quote_id`. When the quoted post is not in the database, `quote_id` is the
    ghost `"_"` and points at no post.

## Accounts

- **The `:id` of `/api/v1/accounts/:id/followers` and `/following` accepts a
  flake id only** (`assign_account_by_id` → `User.get_cached_by_id`). The
  nickname that `/accounts/:id` and `/accounts/:id/statuses` accept answers
  404 here. Pagination uses the listed account's own id as `max_id`, and so
  does the `Link` header's next. (Measured 2026-09-13.)
- A hidden follow list (`pleroma.hide_follows` / `hide_followers`) answers 200
  with `[]` to everyone but the owner. `following_count` and `followers_count`
  become 0 only when both the list flag and the count flag (`hide_*_count`)
  are set; with `hide_*_count` alone the real number arrives. Read the flags,
  not the values. (Measured 2026-09-13.)
- **A remote account can have more pinned posts than
  `max_pinned_statuses`.** The default of 1 limits the local pin action; a
  featured collection that arrives by federation is taken as it is. (Measured
  2026-09-13: three on an account from misskey.io.) `?pinned=true` is ANDed
  with `exclude_replies` and `only_media`, and paginates normally.
- `exclude_replies=true` drops the account's replies to itself as well.
  (Measured 2026-08-30.)

## Who-lists

- **`/statuses/:id/favourited_by`, `/reblogged_by` and
  `/pleroma/statuses/:id/reactions` do not paginate.** `status_controller.ex`
  loads every ap_id of the likes or announcements with `Repo.all` and never
  calls `add_link_headers`; `emoji_reaction_controller.ex` does the same. They
  take no `limit` or `max_id` and answer everything in one response. (Akkoma
  source, 2026-09-13.)
- Their answers for a post that exists but is not visible disagree:
  `favourited_by` and `reblogged_by` answer **404**, `reactions` answers
  **403**. **For an id that does not exist, all three answer `200 []`**:
  `Activity.get_by_id_with_object` returns nil, the `with` falls through, and
  the action ends in `json(conn, [])`. (Anonymous curl and Akkoma source,
  2026-09-19.)
- On an instance with `show_reactions: false`, `favourited_by` and `reactions`
  answer `200 []`; `reblogged_by` is unconditional. (Recorded with the two entries above; not
  dated separately.)

## Notifications

- Notifications arrive with types Mastodon does not have, such as
  `pleroma:emoji_reaction` and `move`. An unknown type must not break the
  list.
- **A notification id is an integer serial, not a flake id**: it is the
  default primary key of the `notifications` table, which
  `notification_view.ex` returns as a string. "Lexical order is time order" is
  a property of status ids only; compare notification ids as numbers.

## Frontend routes

- **A frontend route must avoid the prefixes Akkoma owns at the root.**
  Akkoma answers these itself even for `Accept: text/html`, so the SPA's
  `index.html` is never served there. Under `/users/:nickname` alone it owns
  the feed redirect, `feed`, static-fe's `with_replies` and `media`, the
  ActivityPub `inbox`, `outbox`, `followers`, `following` and
  `collections/featured`, and `statuses/:id`. According to `router.ex` the
  root-owned prefixes include `/`, `/@`, `/users`, `/notice`, `/objects`,
  `/activities`, `/tags`, `/web`, `/main`, `/auth`, `/inbox`, `/embed`,
  `/registration`, `/mailer`, `/akkoma`, `/relay`, `/internal`, `/nodeinfo`,
  `/proxy`, `/api`, `/oauth` and `/.well-known`. This is why profiles live at
  `/accounts/:acct` (`src/entities/status/mention.ts`). (Measured 2026-09-16
  on Akkoma 3.20.)
- In a route that ends in a `:param`, Phoenix reads everything after the last
  dot as `_format`, so an acct of the form `user@host.tld` in the last segment
  answers 406. A glob fallback (`/*path`) does not do this. (Measured
  2026-09-16.)
- **The frontend preference is a cookie, not an account setting.**
  `PUT /api/v1/akkoma/preferred_frontend` sets a `preferred_frontend` cookie,
  and the `FrontendStatic` plug serves that frontend in place of `primary`
  only when the value is listed in `config :pleroma, :frontends, pickable:`.
  (Akkoma source, local checkout v3.16.0-455, 2026-12-29.)
- **None of this is visible on localhost**, because the dev proxy serves
  `index.html` for every path. Before using a new prefix, confirm that the
  instance serves `index.html` for it:

  ```bash
  curl -s -o /dev/null -w "%{http_code} %{content_type}" \
    -H "Accept: text/html" https://<instance>/<prefix>/...
  ```
