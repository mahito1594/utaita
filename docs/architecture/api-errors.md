# API errors as values

How a failed API request is represented, where that representation is
produced, and how pages turn it into what the reader sees.

## Decision

### A failed request is a value, not an exception

Every function that performs an API request returns
`Promise<Result<T, ApiError>>`.

- `Result` is defined in `src/api/result.ts`. It is the type and the two
  constructors `ok` and `err`, with no combinators. A combinator is added
  when a third caller needs it.
- `ApiError` is defined in `src/api/client.ts` as a union of two kinds:
  - `network` carries the thrown `cause`, typed `unknown`. Offline, timeout
    and DNS failures are not told apart.
  - `http` carries the `status` and a `message`. The message is the `error`
    string of Akkoma's `{ "error": string }` body, or `undefined` when the
    body has another shape.

A 401 is reported as `http` with status 401, like any other status. Reacting
to it is the caller's concern.

### Two places produce the value

- `toResult` in `src/api/client.ts` wraps an openapi-fetch call. openapi-fetch
  returns HTTP errors as values and throws on network failures; `toResult`
  folds both into a `Result`. A successful response without a body is also
  reported as an `http` error, because every endpoint called this way is
  typed with a JSON body.
- `src/api/oauth.ts` uses plain `fetch` for the OAuth endpoints and folds its
  outcomes into the same `Result<T, ApiError>`.

**Rule: every call on the openapi-fetch client is passed through `toResult`
in the same expression.** The request functions live next to their consumers
(for example `src/pages/thread/thread-api.ts`) and call
`toResult(client.GET(…))`. No raw `{ data, error }` pair and no exception from
a request leaves such a function. No lint rule enforces this.

### Pages render the failure as a branch

- **The loading boundary means loading; `Result` means failure.** A page may
  suspend while a request is pending, but the value it finally reads is a
  `Result`, and it branches on that value in JSX. Examples are `TimelineError`
  in `src/pages/timeline/TimelinePage.tsx` and `ThreadError` in
  `src/pages/thread/ThreadPage.tsx`, which switch on the error's `kind`.
- **One function words the failure.** `failureMessage` in
  `src/entities/session/failure-message.ts` is where a page's `ApiError`
  becomes a sentence; only a failed sign-in is worded elsewhere, by
  `src/entities/session/SignInButton.tsx`. What 401, 403 and 404 mean to a signed-out reader is
  described in [anonymous-access.md](./anonymous-access.md).
- **`throw` is reserved for bugs.** The app shell (`src/app/App.tsx`) has one
  error boundary as a last resort. API failures do not reach it, and UI code
  has no `try`/`catch` around API calls.

### A cached failure is recovered by revalidating

The router's query cache stores whatever the query function returns, so a
failed `Result` is cached like a successful one
(see [data-fetching.md](./data-fetching.md)).

- A Retry button calls `revalidate` with the query's key, as in
  `src/pages/thread/ThreadPage.tsx`. Lists held in a store instead of the
  query cache (timelines, notifications) retry through the store's own
  refresh.
- Signing in calls `revalidate()` with no key in
  `src/entities/session/session.ts`. This discards every cached answer,
  including the 401 and 403 results cached while signed out.
- Each page decides which failures get a Retry. On a first load the timeline
  and thread pages offer it for a network failure only; the notice for a
  failed reload of a conversation offers it for every failure.

## Why

- A 401 or 403 is the normal answer to a signed-out reader, and a network
  failure is an everyday event on mobile. Both are states the UI must draw,
  so they belong in the type that the page reads and not in an exception
  path.
- openapi-fetch already returns HTTP errors as values. Only the network
  failure needed folding in, so the transport did not need replacing; the
  place to be strict is the error representation above it.
- The router's documented idiom is to throw and catch in an error boundary,
  which conflicts with errors as values. Splitting the roles (the loading
  boundary for pending, `Result` for failure) keeps both.
- `Result` is hand-written because the project keeps dependencies minimal and
  two constructors are all that is used.

## Rejected alternatives

- **Throwing network failures and keeping only HTTP errors as values.** This
  blurs the contract in the type exactly where mobile use makes a network
  failure a first-class UI state.

## Revisit when

Combinators on `Result` accumulate. Switching to neverthrow is then a change
contained in the `Result` module and its callers.
