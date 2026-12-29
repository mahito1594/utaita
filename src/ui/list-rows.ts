import { css } from "../../styled-system/css";

// Rows a refreshable list (ListPanel.tsx) draws besides its content rows.

// Replaces the sentinel once nothing older exists, so it has to be just as
// anchor-inert as the row it replaces (Sentinel.tsx,
// docs/architecture/data-fetching.md).
export const caughtUpRow = css({
  color: "text.muted",
  fontSize: "sm",
  textAlign: "center",
  px: "3",
  py: "3",
  overflowAnchor: "none",
});

// A failure while the list already holds content (a refresh gone wrong) must
// not blank the list out from under the reader — it surfaces as a small
// notice above the existing rows instead.
export const refreshNotice = css({
  bg: "error.subtle",
  color: "error.default",
  borderRadius: "md",
  p: "2",
  m: "3",
  fontSize: "sm",
  // Never a scroll-anchor candidate (docs/architecture/data-fetching.md): this
  // row appears above existing rows and vanishes on success — anchoring to it
  // would slide the viewport.
  overflowAnchor: "none",
});

// SR-only text, for the refresh outcome's aria-live region: focus stays on the
// bar's Refresh button, and the outcome is spoken instead of moving focus.
export const visuallyHidden = css({
  position: "absolute",
  width: "[1px]",
  height: "[1px]",
  padding: "0",
  margin: "[-1px]",
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  borderWidth: "0",
});
