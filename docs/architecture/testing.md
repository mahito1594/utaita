# Testing

This document covers what kinds of tests the project writes, what they are
allowed to fake, and how the test runner is set up.

## Decision

Tests follow the classical school: a test fakes only the out-of-process
dependency and asserts observable behavior. The project has exactly one
out-of-process dependency, the same-origin Akkoma server, so the HTTP boundary
is the only place a test double stands.

### Two layers

1. **Pure logic** is tested with plain Vitest: no DOM, no MSW, no mocks.
   These suites carry no environment pragma and run in Node, for example
   `src/entities/segments/segments.test.ts` and
   `src/pages/thread/thread-tree.test.ts`. This is the layer that is tested
   thickly.
2. **Page-level tests** are the workhorse. They render a route table with
   `@solidjs/testing-library`, drive it with `@testing-library/user-event`,
   answer HTTP with MSW's `setupServer`, and assert what the user sees. The
   real openapi-fetch client, the real `toResult` wrapper, and the real
   components run underneath. Examples are
   `src/pages/timeline/TimelinePage.test.tsx` for a page and
   `src/app/auth.test.tsx` for the app shell.

There are no end-to-end tests and no browser-driven test runner.

### Rules

- Mock only at the HTTP boundary, with MSW. `vi.mock`, `vi.doMock` and
  `vi.importMock` are forbidden, and lint enforces the ban (`biome-plugins/no-vi-mock.grit`).
- Wanting a hand-written mock of a module is a signal to extract the pure
  part into a function and test that instead. There is no interface or
  dependency-injection layer for testability.
- Test observable behavior, not component internals, so that internal
  refactoring does not break tests.
- Every MSW server is started with `onUnhandledFrame: "error"`, so a request
  that a test did not declare fails the test.
- MSW handlers are plain `http.*` handlers. Fixtures are hand-written,
  anonymized, and typed against the generated types in `src/api/schema.d.ts`;
  see [api-client.md](./api-client.md).
- Stubbing a browser API that the simulated DOM does not provide is allowed
  and is not a mock of project code. Page tests replace
  `IntersectionObserver` with `vi.stubGlobal` and spy on scroll and geometry
  methods with `vi.spyOn`.
- Sizes and positions cannot be asserted: neither happy-dom nor jsdom
  implements layout.
- There are no coverage targets.

### Runner setup

- `vitest.config.ts` is a standalone config that is not merged with
  `vite.config.ts`, so the dev proxy and its environment loading never reach
  test runs.
- The config sets no `environment`. Each suite that needs a DOM opts in with a
  `// @vitest-environment happy-dom` pragma on its first line; suites without
  a pragma run in Node.
- happy-dom is the DOM for every suite except the two that run the sanitizer.
  `src/entities/status/content.test.ts` and
  `src/entities/status/excerpt.test.ts` use `// @vitest-environment jsdom`
  because DOMPurify does not sanitize under happy-dom; see
  [html-sanitizing.md](./html-sanitizing.md).
- `vitest.setup.ts` registers the `@testing-library/jest-dom` matchers.
- `src/test/router.tsx` renders a route table on a memory history, the way
  `src/app/App.tsx` renders the app's own. `src/test/sign-in.ts` signs a test
  in through the real `completeLogin` flow against an MSW token handler.
- The remaining settings in `vitest.config.ts` (`omitQuotes`,
  `--no-webstorage`, inlining `msw`) work around specific tool behavior and
  are explained by the comments next to them.

## Why

- The classical school fits the project's functional style: the ideal test
  subject is a pure function that needs no mock, so design effort goes into
  pushing side effects to the edges rather than into mock machinery.
- MSW intercepts at the network level, so URL construction, status-to-error
  mapping, and the `Result` wrapper are all exercised. That is the code where
  bugs the type checker cannot catch live.
- Every hand-written mock embeds an unverified assumption about API
  behavior. Keeping all such assumptions in HTTP responses typed against the
  schema puts them in one checkable place.
- happy-dom is markedly faster than jsdom.
- Numeric coverage goals invite assertion-thin tests that mirror the
  implementation.
- `@solidjs/vite-plugin` forces two parts of the setup. It adds Solid's
  resolve conditions itself in test mode, so the config sets none. It also
  reads an explicit `environment: "node"` as a server-only setup and resolves
  `@solidjs/web` to its server build, under which DOM suites cannot render,
  so the config leaves `environment` unset.

## Rejected alternatives

- **An interface-separated API layer with injected mocks.** Everything below
  the seam (URL construction, error mapping, the `Result` wrapper) would
  escape testing, and each mock would encode an unchecked guess about the
  server.
- **A DI container or injection machinery.** The API has one implementation,
  the same-origin instance, so an interface plus a resolution layer would be
  indirection with no second implementation.
- **Vitest Browser Mode.** Solid integration rests on an unofficial,
  single-maintainer package (`vitest-browser-solid`), while the official
  Solid testing guide documents only the simulated-DOM path.
- **jsdom as the DOM for every suite.** It is slower, and it would not remove
  the test fakes: jsdom does not implement `IntersectionObserver` at all.
- **openapi-msw for typed handlers.** Plain MSW handlers with fixtures typed
  against the schema are used instead.

## Revisit when

- Failures caused by happy-dom's DOM implementation recur. The first step for
  a single unexplained failure is to switch that file to
  `// @vitest-environment jsdom`; if it keeps happening, jsdom becomes the
  DOM for all suites.
- Solid officially adopts Vitest Browser Mode.
