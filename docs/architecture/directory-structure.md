# Directory structure

This document covers how `src/` is divided into layers, which way imports may
point between them, and how that direction is checked.

## Decision

### Layers

```
src/
  index.tsx    # entry point: mounts app/App.tsx
  app/         # composition root: router and route table, layout, the error boundary, login screen, OAuth callback
  pages/       # routed screens: timeline/, thread/, profile/, notifications/
  entities/    # what several pages share and that has no URL of its own
  api/         # transport: client, toResult, Result, generated schema, token storage, OAuth token calls
  ui/          # shared UI primitives with no API or entity knowledge
  test/        # helpers imported only by test files
```

Imports point one way: `app → pages → entities → {api, ui}`.

- Nothing in `src/pages/`, `src/entities/`, `src/api/`, or `src/ui/` imports `src/app/`.
- A page does not import another page, and an entity does not import another
  entity. Test files under `src/pages/` are exempt from the page rule, because
  the retention tests mount several pages on one router.
- `src/api/` and `src/ui/` are leaves. Neither imports the other or anything above
  it. `src/pages/` and `src/entities/` may import both.

### Where a module goes

- **`src/pages/` or `src/entities/`** is decided by one question: does it have a URL?
  A page does; an entity does not.
- **`src/entities/`** holds domain interpretation and rendering
  (`src/entities/status/`, `src/entities/notification/`) and page-spanning
  machinery that has no page of its own: the OAuth session
  (`src/entities/session/`), the history-frame retention stack
  (`src/entities/retention/`), the segmented list store
  (`src/entities/segments/`), and focus landing on navigation
  (`src/entities/arrival/`). `src/app/` mounts the session, retention, and
  arrival modules; pages use them.
- **`src/ui/`** membership is decided by imports, not by whether the resident is
  a style recipe or a component. A resident uses nothing from `src/api/`, so no
  generated schema types, and nothing from `src/entities/`. A component whose
  props are plain values (a message, a callback, children) fits. One that
  needs an `Account`, a `Status`, or an entity component stays in
  `src/entities/`. For example, `src/ui/ErrorCard.tsx` cannot render the sign-in
  button, which is an entity, so it takes the button as children from the
  page.
- **`src/api/`** means transport only, not generated calls only. Endpoints the
  instance spec does not declare as paths get hand-written transport there
  (`src/api/oauth.ts`) under the same `Result` convention. Token persistence
  lives in `src/api/token-store.ts`, so lower layers reach auth facts without
  importing `src/app/`.
- **Endpoint calls live with their caller.** There is no shared
  endpoint-function layer. A page's calls are in its own folder, next to
  its router `query()` definitions, for example
  `src/pages/thread/thread-api.ts` and `src/pages/thread/thread-query.ts`.
  Query cache keys are a UI concern and belong to pages.
- **The OAuth callback is the one exception to the URL test.**
  `src/app/OAuthCallback.tsx` has a route but lives in `src/app/`: its whole job
  is writing session state, and the URL exists only because the authorization
  code flow needs a fixed landing path.
- When a page needs something that lives in `src/app/`, that piece moves down to
  an entity or to `src/api/`. A page never imports `src/app/`.

### Enforcement

`pnpm check:deps` checks the boundaries with dependency-cruiser. It is part
of `pnpm check`, which CI runs. The rules are in `.dependency-cruiser.cjs`,
all at severity `error`:

| Rule | Forbids |
| --- | --- |
| `api-stays-leaf` | `src/api/` importing `src/entities/`, `src/pages/`, `src/app/`, or `src/ui/` |
| `ui-stays-leaf` | `src/ui/` importing `src/entities/`, `src/pages/`, `src/app/`, or `src/api/` |
| `entities-do-not-reach-up` | `src/entities/` importing `src/pages/` or `src/app/` |
| `pages-do-not-reach-up` | `src/pages/` importing `src/app/` |
| `no-entity-sideways` | an entity folder importing a different entity folder |
| `no-page-sideways` | a page folder importing a different page folder (test files exempt) |
| `no-circular` | any dependency cycle |
| `not-to-dev-dep` | non-test code under `src/` importing a package that is not in `dependencies`; type-only imports and `src/test/` are exempt |

The two sideways rules use a capture group in `from.path` and a
back-reference in `to.pathNot`, so they need no edit when a page or an entity
is added. `tsPreCompilationDeps: true` makes type-only imports respect the
same boundaries.

The `check:deps` script runs dependency-cruiser twice. The first run reports
violations. The second emits JSON into `scripts/check-deps.mjs`, which fails
unless TypeScript is listed as an available transpiler and at least one
module was cruised.

Biome owns code-level lint rules and dependency-cruiser owns module-graph
rules. Boundary rules are not duplicated in `biome.json`.

## Why

- A fediverse client is a small set of shared entities rendered by many
  screens. Timeline, thread, profile, and notifications all import the status
  module, so it is a shared kernel rather than a peer of the screens.
- The heavy logic lives in entity interpretation and rendering, not in the
  pages that host it.
- A mechanical placement test avoids placement debates, which a solo project
  cannot afford.
- openapi-fetch is fully typed by path, so a separate endpoint layer would be
  a pile of one-line forwarders.
- The session and the retention stack are read by several pages and mounted
  by `src/app/`. Pages may not import each other or `src/app/`, so `src/entities/` is the
  only layer that can hold them.
- The one-way direction is machine-checked so that it does not rest on review
  attention.
- dependency-cruiser matches rules against resolved file paths. That is what
  lets one rule express "no entity imports another entity".
- dependency-cruiser exits 0 with only a warning when it finds no usable
  TypeScript compiler, having cruised no TypeScript files.
  `scripts/check-deps.mjs` turns that case into a failure. It checks the
  transpiler and not only the module count, so that a stray `.js` file in
  `src/` cannot mask a skipped TypeScript tree.
- dependency-cruiser is a development-only dependency. It is isolated from
  the production bundle and can be dropped without touching `src/`.

## Rejected alternatives

- **Vertical feature slices** (`src/features/timeline/`,
  `src/features/status/`, …). The premise of independent verticals does not
  hold: every slice would import the status slice, page slices would be thin,
  and URL-less or cross-cutting modules (status, auth) would each need an
  excuse for where they sit.
- **An `src/api/endpoints/` middle layer.** It would be one-line forwarders;
  the generated types and grep serve discoverability at this scale.
- **The full Feature-Sliced Design taxonomy** (features, widgets, entities).
  The features-versus-widgets distinction generates placement debates; two
  categories with a mechanical test suffice.
- **Putting the OAuth callback in `pages/`.** A page could not import the
  session wiring it exists to drive without importing upward.
- **Biome's `noRestrictedImports` for the boundaries.** It glob-matches the
  literal import specifier, so a relative `../status/StatusCard` between
  sibling entities carries nothing that identifies the layer. The workaround
  is to enumerate every sibling name in every entity's override, which grows
  quadratically and must be edited whenever an entity is added.
