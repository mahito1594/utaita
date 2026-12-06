import RotateCw from "@lucide/solid/icons/rotate-cw";
import type { JSX } from "@solidjs/web";
import { css } from "../../styled-system/css";
import { ghostIconButton } from "./ghost-icon-button";

// Panel enclosure (wireframe: docs/design/timeline-refresh-20260719.html —
// supersedes the flush-strip and detached-strip interim treatments): a
// flush strip under the header read as a broken second header on desktop
// (the header is viewport-wide, the strip column-wide); a detached
// card-style strip then read as an unrelated card. Containment — one
// bordered, rounded panel whose top edge is the bar — is what shows the bar
// and the list belong together. CRITICAL: never `overflow: hidden` here —
// clipping the panel would re-scope the bar's `position: sticky` away from
// the viewport.
const panel = css({
  // The plane the rows are drawn on (docs/design/timeline-density.md): the
  // surface belongs to the list as a whole, and a row is a rule on it
  // rather than a card of its own.
  bg: "bg.surface",
  // Base (mobile): the column already spans the viewport width, so the panel
  // drops its frame and instead escapes `main`'s own px-4/py-4 (App.tsx) with
  // these negative margins — the whole panel, bar and rows alike, meets the
  // viewport edges the way the header does.
  //
  // `md`, matching App.tsx's `column.maxWidth: { md: "600px" }`: the column
  // is only capped from `md` up, so "flush, full-bleed panel" and "column is
  // uncapped" are the same condition by construction — no viewport width
  // can produce a capped-but-still-flush band (a bespoke 600px breakpoint
  // synced by comment across two files was tried and dropped in favor of
  // this structural invariant).
  mx: "-4",
  mt: "-4",
  md: {
    mx: "0",
    mt: "0",
    borderWidth: "1px",
    borderColor: "border.default",
    // A container's frame, not a card's: soft enough and it reads as a card
    // of its own around the square, full-bleed rows. The bar's top corners
    // and the thread plane (ThreadPage.tsx) carry the same value and have to
    // track it — the bar peels off the panel otherwise. Boxes inside the
    // panel (the pages' error boxes) stay rounder than the frame at their
    // own `lg`, which never reads as an inversion: a 12px margin puts their
    // corners nowhere near these.
    borderRadius: "md",
  },
});

// Body of the panel: no gap and no padding of its own, so the rules the rows
// draw run the full width of the panel and the rows carry the 12px inset
// themselves (docs/design/timeline-density.md). Still a flex column rather
// than a plain block: children whose own margins would otherwise collapse
// through the frameless mobile panel (the pages' error notices) stay
// inside it.
const panelBody = css({
  display: "flex",
  flexDirection: "column",
});

// The panel's top edge: carries the caller's heading or tabs and the manual
// refresh control side by side — kept as its own row rather than folded
// into the refresh button.
const bar = css({
  position: "sticky",
  top: "0",
  bg: "bg.surface",
  borderColor: "border.default",
  // No z-index scale in this project's tokens (only colors are governed by
  // the semantic-token rule) — a raw value just keeps the sticky bar above
  // row internals (MediaGrid, PollView) that create their own stacking
  // context.
  zIndex: "1",
  // Never a scroll-anchor candidate: see GapMarker.tsx / Sentinel.tsx — the
  // bar is sticky, not part of the scrolling content, and must not be
  // chosen over a content row.
  overflowAnchor: "none",
  // Same inset as the rows below it, so the bar's leftmost content and the
  // body text share one vertical line.
  px: "3",
  py: "2",
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  borderBottomWidth: "1px",
  // The panel around this one reaches the viewport edges on its own, so the
  // bar only ever spans it — no escaping to do at any width. `md`+ (see
  // `panel` for why `md` is the right condition): a top radius matching the
  // panel's stands in for the `overflow: hidden` clip we deliberately don't
  // use (CRITICAL, see `panel`).
  md: {
    borderTopRadius: "md",
  },
});

// Rotates while a refresh is in flight; Panda's built-in `spin` keyframe
// (bundled by the default preset-panda preset, confirmed in
// styled-system/tokens) covers it. `_motionReduce` swaps the spin for a
// static, dimmed icon instead of leaving it running (wireframe).
const refreshIconSpinning = css({
  animation: "spin",
  _motionReduce: {
    animation: "none",
    opacity: "0.5",
  },
});

/**
 * A refreshable list's enclosure: the panel, its sticky bar (caller content
 * on the left, the Refresh button on the right), and the body the rows go in.
 */
export const ListPanel = (props: {
  barStart: JSX.Element;
  refreshing: boolean;
  onRefresh: () => void;
  children?: JSX.Element;
}) => {
  // `aria-disabled`, not the `disabled` attribute: the HTML focus-fixup
  // rule forcibly blurs a focused element to `<body>` the instant it
  // becomes disabled, which would fire mid-click here (a refresh sets its
  // loading flag before its first await) and break the focus retention the
  // pages' live regions exist to serve. The stores already absorb re-entrant
  // refreshes; this guard exists so the semantic state (aria-disabled) and
  // the actual behavior (click is a no-op) agree.
  const handleRefreshClick = () => {
    if (props.refreshing) return;
    props.onRefresh();
  };

  return (
    <div class={panel}>
      <div class={bar}>
        {props.barStart}
        <button
          type="button"
          aria-label="Refresh"
          aria-busy={props.refreshing ? "true" : undefined}
          aria-disabled={props.refreshing ? "true" : undefined}
          onClick={handleRefreshClick}
          class={ghostIconButton}
        >
          <RotateCw
            size={20}
            aria-hidden="true"
            {...(props.refreshing ? { class: refreshIconSpinning } : {})}
          />
        </button>
      </div>

      <div class={panelBody}>{props.children}</div>
    </div>
  );
};
