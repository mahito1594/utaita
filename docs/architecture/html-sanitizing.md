# HTML sanitizing

This document covers how the HTML body of a status (`status.content`) becomes
DOM: how it is sanitized, which transformations are applied to it, and how the
pipeline is tested.

## Decision

The client sanitizes every status body itself with DOMPurify and does not rely
on the instance's scrubber. The body is built by one function, `renderContent`
in `src/entities/status/content.ts`, which takes the HTML string and returns a
`DocumentFragment`. It works in this order:

1. It sanitizes the HTML with DOMPurify's default HTML allowlist and
   `RETURN_DOM_FRAGMENT`. On top of the defaults it forbids the tags `img`,
   `picture`, `video`, `audio`, `source`, `track`, `iframe`, `form`, `input`
   and `style`, and the `style` attribute. When DOMPurify returns nothing, the
   body is rendered empty.
2. It removes the server-appended `span.quote-inline` when a quote card is
   drawn next to the body. Without a quote card the span stays as the fallback
   link.
3. It replaces `:shortcode:` in text nodes with emoji `<img>` elements built
   from the status's `emojis`. Text inside `code` and `pre` is left as written.
4. It gives every link that is not a mention `target="_blank"` and
   `rel="noopener noreferrer"`.

`src/entities/status/StatusContent.tsx` inserts the fragment through a ref and
handles mention clicks with one delegated listener; where those clicks lead is
described in [in-app-navigation.md](./in-app-navigation.md).

The rules that follow from this:

- A status body reaches the DOM only through `renderContent`.
  `src/entities/status/excerpt.ts` also calls it to produce the one-line plain
  text excerpt, so sanitizing stays in one place.
- A new transformation of body content joins `renderContent` instead of adding
  a second pass over the HTML.
- Fields that the API delivers as plain text (display names, poll options) do
  not go through this pipeline. `src/entities/status/EmojiText.tsx` renders
  them as text nodes and emoji images.
- Tests that exercise the pipeline directly run under jsdom, selected per file
  with `// @vitest-environment jsdom`
  (`src/entities/status/content.test.ts`, `src/entities/status/excerpt.test.ts`).
  Page-level tests stay on happy-dom; see [testing.md](./testing.md).

`dompurify` is a runtime dependency in `package.json`, and `jsdom` is a
development dependency.

## Why

- Timelines carry posts written on arbitrary remote instances. Trusting the
  local instance's scrubber alone would put the whole XSS surface on a
  component the client does not control.
- The server does not do three things the card needs. Custom emoji arrive as
  literal `:shortcode:` text, and the server appends a "RE:" link to a quote
  post's body; both are recorded under "Statuses" in
  [akkoma-quirks.md](../akkoma-quirks.md). Mentions must navigate inside the
  app.
- The default allowlist with a small forbid list is chosen so that benign tags
  the instance starts emitting pass without a client change, while media and
  embedding tags stay out. The body has to render basic tags such as `<small>`,
  `<sub>` and `<ruby>`.
- Body-authored images are forbidden because the emoji `<img>` elements are
  inserted by the client after sanitizing. `source` and `track` are in
  DOMPurify's default allowlist even though their parent elements are
  forbidden, so they are forbidden explicitly.
- The `style` attribute survives DOMPurify's HTML profile. A remote post could
  use it to cover the viewport, for example with
  `style="position:fixed;inset:0"`.
- The fragment is inserted through a ref because the content is static per
  status, so no reactivity is lost.
- DOMPurify does not sanitize correctly under happy-dom: `isSupported` reports
  true, but a `<script>` element survives. This was confirmed on 2026-12-29
  with happy-dom 21.0.4 and dompurify 3.5.2. The pipeline tests therefore need
  jsdom.

## Rejected alternatives

- **Trusting the instance's sanitizer and inserting `content` with a raw
  `innerHTML`.** The reason is the first point under "Why".
- **The browser Sanitizer API (`Element.setHTML`).** Safari has not implemented
  it and it is not Baseline (checked 2026-07-13). The
  targets include mobile WebKit, and tests would need a JavaScript
  implementation in any case.
- **An AST pipeline that parses the body and emits router-aware components.**
  It suits hover cards and rich link components, but it adds a parser
  dependency and a second rendering path for content that is static per
  status. No current feature needs it.
- **A hand-written `ALLOWED_TAGS` allowlist.** An enumerated list silently
  drops whatever tag the instance's scrubber emits next.

## Revisit when

When Safari ships the Sanitizer API, the sanitizing step can be replaced
behind a feature detect without touching the later steps or the components.
