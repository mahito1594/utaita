# API client

How the app talks to the Akkoma API: where the types come from, which library
sends the requests, and what the thin wrapper around it adds. How failures are
represented is covered in [api-errors.md](./api-errors.md).

## Decision

### Types come from the instance's own OpenAPI spec

Akkoma serves an OpenAPI 3.0 spec of its API at `/api/openapi`. Two artifacts
derived from it are committed:

- `openapi.json` is the spec as the instance served it, pretty-printed. Its
  `info.version` carries the Akkoma release it describes, and its `servers`
  list is empty, so the file describes an Akkoma version and not a particular
  server. The README states that version as the supported one.
- `src/api/schema.d.ts` holds the TypeScript types for every path in that
  spec. It is output of openapi-typescript and is not edited by hand.

`pnpm api:spec` runs `scripts/fetch-openapi.mjs`, which refetches
`openapi.json` from the instance named by the `DEV_INSTANCE_URL` environment
variable. No instance URL is hardcoded in the repository.

**There is no working generator for `src/api/schema.d.ts`.** openapi-typescript
fails under TypeScript 7 and is not a dependency of this project. The types
are therefore frozen at the committed spec. After an Akkoma upgrade, refetch
the spec and diff it against the committed copy; a difference that matters
cannot be answered by regenerating and instead triggers the migration tracked
in [#120](https://github.com/mahito1594/utaita/issues/120).

### Requests go through openapi-fetch behind one client

`src/api/client.ts` creates the single openapi-fetch client, typed by the
`paths` type from `src/api/schema.d.ts`. It adds three things:

- **Same-origin base URL.** The client uses `baseUrl: "/"`, because the
  instance serves this frontend itself.
- **No cookies.** The client sends `credentials: "omit"`. The reason is an
  Akkoma behavior recorded in [../akkoma-quirks.md](../akkoma-quirks.md).
- **Auth header injection.** A middleware reads the stored token on every
  request and sets `Authorization: Bearer …` when there is one. This is the
  only place the header is set; a second place is a bug.

The client does not react to a 401. It reports the status to the caller like
any other failure ([api-errors.md](./api-errors.md)).

Nothing abstracts Akkoma's differences from the Mastodon API. Pagination,
retries and response differences are handled in this codebase, and the
differences are recorded in [../akkoma-quirks.md](../akkoma-quirks.md).

### Endpoints missing from the spec are written by hand

The spec names `/oauth/token` and `/oauth/authorize` only as security-scheme
URLs, not as paths, so the typed client cannot call them.
`/oauth/revoke` is not in the spec at all. `src/api/oauth.ts` calls
`/oauth/token` and `/oauth/revoke` with plain `fetch` and parses the
responses itself. Fields that the spec omits but the instance sends are
parsed at the boundary, as [../akkoma-quirks.md](../akkoma-quirks.md)
describes.

## Why

- The instance's spec includes the Pleroma and Akkoma extensions (emoji
  reactions, the bubble timeline, frontend settings), so they are typed the
  same way as the Mastodon-compatible endpoints.
- Committing the spec and the types together keeps them in agreement, lets a
  fresh clone build without network access, and makes the supported Akkoma
  version explicit and reviewable.
- openapi-fetch infers parameters, body and response from the path string.
  That type-level plumbing is the part that is easy to get subtly wrong by
  hand: a mistake there produces types that compile but disagree with the
  API. Its only runtime dependency is a types-only package.

## Rejected alternatives

- **masto.js.** It targets vanilla Mastodon and has no types for the
  `pleroma.*` and `akkoma.*` extensions.
- **megalodon.** It lists Akkoma only as unofficially supported.
- **A hand-rolled generic client over the `paths` type.** The runtime is
  trivial, but the path-indexed type inference is exactly what openapi-fetch
  encapsulates.
- **Hand-written functions per endpoint.** The binding between a URL string
  and its types becomes a convention the compiler does not check, which
  weakens the rule that API shapes are defined in one place.
- **Other generated clients (hey-api, oazapfts, Zodios).** They swap one
  dependency for another without a functional gain.
- **Effect.** It is a commitment to a paradigm and a large dependency, which
  contradicts the project's minimal-dependency stance.

## Revisit when

The committed spec no longer matches the Akkoma version in use in a way that
affects an endpoint the app calls. That requires a new source of types, which
is the subject of [#120](https://github.com/mahito1594/utaita/issues/120).
