# docs

Development documentation for utaita, a modern web frontend for [Akkoma](https://akkoma.dev/).

utaita is designed to be served by an Akkoma instance itself via the
[frontends mechanism](https://docs.akkoma.dev/stable/configuration/frontend_management/),
so it always talks to the same-origin API. No instance-specific behavior may be
hardcoded; any Akkoma instance should be able to install it.

| Path | Contents |
| --- | --- |
| [roadmap.md](./roadmap.md) | Goal, current status, unfinished stories and the Icebox (in Japanese; bugs are tracked as GitHub issues) |
| [akkoma-quirks.md](./akkoma-quirks.md) | Akkoma behavior the client works around, with how and when each was confirmed |
| [architecture/](./architecture/) | Decisions that span the codebase, one topic per file, stating what holds now |
| [design.md](./design.md) | Visual principles and layout rules |

How the project works, and which kind of knowledge goes in which of these
files, is in [../CLAUDE.md](../CLAUDE.md).
