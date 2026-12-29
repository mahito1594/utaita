# Design

The visual principles and layout rules a screen has to follow. Color values
live in `panda.config.ts`, where each raw color carries a comment on its use,
derivation and measured contrast; this file holds the reasons that span more than one token or more
than one screen.

## Color

### The UI is light-only

There is no dark theme and no theme toggle. This is a personal-use client, and
a second color face costs more to maintain than it returns.

- Semantic tokens keep role names (`bg.*`, `text.*`, …), so a dark face could
  be added later without touching the components that consume them.
- The global CSS declares `color-scheme: light`, so native widgets (form
  controls, scrollbars) stay light when the OS prefers dark.

### The palette is an identity palette, extended by mixing

The five anchor colors (chocolate cosmos, dun, white, jet, amaranth purple)
come from a personal palette the author uses across their apps and services.
They were chosen for identity continuity, not derived from any screen.

Five colors are not enough for a UI, so the in-between shades are derived
rather than picked: surfaces are mixed along white → dun, muted text along
jet → dun, and the accent's hover shade is a darkened amaranth. A new shade
follows the same rule: it is mixed from the anchors and contrast-checked
against the surface it will sit on before it gets a semantic name.

### Amaranth on dun is for large elements only

The accent on dun itself reaches about 3.9:1, which passes for large elements
(buttons, icons) but not for body-size text. No surface is that dark today:
the cream surfaces mixed toward dun all keep the accent above 5:1, so links
and other small accent text are allowed on them. A new surface darker than the
border tone has to be checked against the accent before it carries small
accent text.

### Errors use a hue of their own

The accent is already red, so a red error would be indistinguishable from an
accented control at a glance. Errors use burnt sienna: adjacent to the
palette's warm tone, but clearly not amaranth.

### The semantic set stays minimal

Components consume semantic tokens only, and the set grows on demand: a new
semantic name is added when a consumer needs a role the existing names do not
cover. The raw palette is a constant inside `panda.config.ts` and not a set of
tokens, and Panda's `strictTokens` is on, so a palette name or a color literal
in a component does not type-check. Two places escape the types: Panda's
bracketed escape hatch (`"[85vh]"`), which is for dimensions with no token,
and inline `style` attributes. A color in either is a bug.

Spacing, radii and the type scale ride on Panda's preset tokens; nothing is
overridden until a real screen demands it. The font is the preset's `sans`
stack (system UI). The app is distributed as static files with no webfont
hosting, and Japanese text falls to system fonts anyway.

## Layout

### One centered column

Every screen is a single column, shared by the header and the content so their
edges align. The column is capped at a reading width from the `md` breakpoint
up and spans the viewport below it.

### Lists are full-bleed rows on one plane

A list of posts, notifications or accounts is drawn as rows on a single
surface, not as a stack of cards.

- Each row carries a 12px inset on all four sides and one hairline underneath.
  A row has no border, radius, background or gap of its own.
- The list as a whole is the surface plane; the canvas color stays with the
  app chrome around it.
- From `md` up, the list — not the row — carries the card feel: one bordered,
  rounded panel around the whole list. Below `md` the panel drops its frame
  and meets the viewport edges.
- The conversation view uses the same plane, so the background does not flip
  on a timeline ⇄ conversation round trip.
- A quoted post stays a bordered, rounded mini-card inside its row. The frame
  is the signal that the quote is foreign material.
- In the conversation view the reply spine sits inside the left gutter at the
  plane's edge, so it never pushes the text inward. The subject post keeps two
  marks, an accent spine and a subtle background.

The reasons:

- A timeline is a continuous scan over homogeneous items. Per-item chrome
  repeats "this is one standalone unit" for every item, where a single
  hairline is enough to separate them. Cards earn their cost when items are
  heterogeneous, and a feed is not.
- Horizontal width is the scarcest resource on a phone. A card's border plus
  the list gap spend it twice before the text starts. Full-bleed is not zero
  padding: the 12px inset stays for legibility and edge-swipe gestures.
- Rows put about a third less chrome between two post bodies than cards
  would (padding + rule + padding, against padding + border + gap + border +
  padding).
- akkoma-fe, the reference frontend, separates posts the same way: a 1px
  bottom border, 12px inner padding, and no column chrome on narrow screens.

### The panel's frame and the column's cap share one breakpoint

The frameless, full-bleed panel is correct exactly while the column spans the
viewport. Both the column's cap and the switch from full-bleed to framed panel
are therefore keyed to the same `md` breakpoint, so no viewport width can
produce a capped column with a frameless panel.

The accepted cost is that between the cap width and `md` the column runs
full-width, so body lines are longer than the reading width on that band of
viewports.

### A list's controls live in its sticky top bar

The panel's top edge is a sticky bar that holds the list's heading or
navigation (such as the timeline tabs) on the left and its refresh control on
the right. One strip is
the home for every control that acts on the list.

- The bar and the list are one panel, because containment is what shows they
  belong together.
- A plane with a sticky child must never use `overflow: hidden`. `hidden` is
  a scrolling mechanism, so it would re-scope `position: sticky` from the
  viewport to the plane, and the document is the scroll container that scroll
  restoration relies on. Where a plane has to clip, it uses `overflow: clip`.
- The bottom-right corner is left free for a future compose control, and no
  floating control covers list content.
- Icon-only controls in a bar are 40px ghost buttons drawn with an SVG icon. A
  Unicode glyph is font-dependent and renders as an emoji on Android.

Reaching the top of the screen is harder one-handed than reaching a floating
button. The cost is accepted because a refresh typically happens when picking
the phone up, not mid-scroll, and a successful refresh scrolls to the top
anyway, which is where the bar is.

## Rejected alternatives

- **A multi-column deck.** It conflicts with one-handed use and forces
  horizontal scrolling on a phone.
- **Per-post cards with tighter spacing.** Posts would still feel stretched
  out on a phone, each card's border would still spend horizontal width, and
  the conversation view's spine would still push its text to the right.
- **Full-bleed rows on mobile, per-post cards on desktop.** Two layouts would
  have to be maintained for the payoff of one; akkoma-fe also only toggles the
  column's chrome, never the per-post treatment.
- **A conversation view without the spine.** Separator rules alone drop the
  subject mark to a single visual channel. The spine pushing the text was the
  problem, not the spine existing.
- **A floating refresh button**, stacked above the compose slot or mirrored in
  the bottom-left corner. Either covers list content, and the first crowds the
  compose corner.
- **A refresh strip flush under the header, or a detached card-style strip.**
  On desktop the first reads as a broken second header, because the header is
  viewport-wide and the strip column-wide; the second reads as an unrelated
  card.
- **A custom breakpoint equal to the column's cap.** The invariant would rest
  on a numeric match across files, and Panda emits breakpoints in rem while
  the cap is in px, so an enlarged root font size silently reopens a broken
  band.
