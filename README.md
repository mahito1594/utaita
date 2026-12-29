# utaita

A modern web frontend for [Akkoma](https://akkoma.social/), distributed as
static files and served by the instance itself from
`$instance_static/frontends/<name>/<ref>`. The API is always same-origin;
there is no instance picker.

Supported Akkoma version: **3.19.0** (the committed [openapi.json](./openapi.json)
was generated from it — see
[docs/architecture/api-client.md](./docs/architecture/api-client.md)).

## Development setup

Requires Node and pnpm. The versions are pinned in [mise.toml](./mise.toml)
and the `packageManager` field of [package.json](./package.json);
[mise](https://mise.jdx.dev/) installs both.

```bash
pnpm install
cp .env.example .env.local   # then fill in your dev instance
pnpm dev
```

The dev server proxies `/api`, `/oauth`, `/nodeinfo`, `/static-fe`, and
`/favicon.png` to `DEV_INSTANCE_URL`, so the app talks to a real instance
while staying same-origin. Sign in through the app itself. Requests carry no
token while you are signed out, so stay signed out to exercise the
unauthenticated paths (401 or 403 — it differs per endpoint; see
[docs/akkoma-quirks.md](./docs/akkoma-quirks.md)).

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Dev server with the instance proxy |
| `pnpm test` | Run the test suite |
| `pnpm check` | Everything CI checks: Biome, TypeScript, module boundaries, licenses, documentation references |
| `pnpm check:lint:fix` | Apply Biome's formatting and lint fixes |
| `pnpm build` | Production build |

`pnpm check && pnpm test && pnpm build` is exactly what CI runs, so green
locally is green there. `package.json` holds the rest — each part of `check`
on its own, `test:watch`, `preview`.

After each Akkoma upgrade, `pnpm api:spec` refetches `openapi.json` from
`DEV_INSTANCE_URL`; diff it against the committed copy. `src/api/schema.d.ts`
has no working generator (openapi-typescript is unmaintained and fails under
TypeScript 7), so a spec change triggers the migration tracked in
[#120](https://github.com/mahito1594/utaita/issues/120) rather than a regeneration.

## Documentation

- Roadmap, unfinished stories and the Icebox (in Japanese): [docs/roadmap.md](./docs/roadmap.md)
- Akkoma behavior the client works around: [docs/akkoma-quirks.md](./docs/akkoma-quirks.md)
- Decisions that span the codebase: [docs/architecture/](./docs/architecture/)
- Visual principles and layout rules: [docs/design.md](./docs/design.md)
- How we work, and where each kind of knowledge is written down: [CLAUDE.md](./CLAUDE.md)

## License

MIT — see [LICENSE](./LICENSE).

Third-party dependencies bundled into the production build are
attributed in `dist/THIRD_PARTY_LICENSES.md`, generated automatically
by Vite's `build.license` during `pnpm build`. `pnpm check:licenses`
guards CI against dependencies with licenses outside the permissive
allowlist.
