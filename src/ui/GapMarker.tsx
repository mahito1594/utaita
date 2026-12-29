import { Show } from "solid-js";
import { css } from "../../styled-system/css";
import { outlineButton } from "./outline-button";

// Sits between two rows, so it takes their inset and their closing rule — a
// band in the same sequence rather than something laid over it.
const gapRow = css({
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  gap: "2",
  px: "3",
  py: "3",
  borderBottomWidth: "1px",
  borderColor: "border.default",
  // Never a scroll-anchor candidate (docs/architecture/data-fetching.md): this
  // row is created/destroyed as gaps open and close, so anchoring to it would
  // slide the viewport. Anchoring should always land on a content row, whose
  // DOM the flat `<For>` keeps stable.
  overflowAnchor: "none",
});

/**
 * Sits at a segment boundary (a gap by definition, per the segment model in
 * src/entities/segments/ — no separate gap type). Clicking it fills the gap
 * by extending the *newer* segment's tail; once the fetch reaches the older
 * segment, the two merge and this row's boundary — and so this row itself —
 * disappears.
 *
 * One persistent `<button>` across idle/loading/error, not a `<Show>`
 * swapping elements: the store clears a failure synchronously as a Retry
 * click dispatches, so an element swap would remove the clicked button and
 * drop keyboard focus to `<body>`. `aria-disabled` + no-op guard rather than
 * `disabled`, for the same reason (ListPanel.tsx's refresh button).
 *
 * The labels name what is missing ("posts", "notifications") and the failure
 * arrives as a finished sentence, since this layer cannot reach entities.
 */
export const GapMarker = (props: {
  loading: boolean;
  errorMessage: string | undefined;
  onFill: () => void;
  idleLabel: string;
  loadingLabel: string;
}) => {
  const handleClick = () => {
    if (props.loading) return;
    props.onFill();
  };

  return (
    <div class={gapRow}>
      <Show when={props.errorMessage}>
        {(message) => (
          <span
            role="alert"
            class={css({ color: "error.default", fontSize: "sm" })}
          >
            {message()}
          </span>
        )}
      </Show>
      <button
        type="button"
        class={outlineButton({ tone: "neutral" })}
        aria-disabled={props.loading ? "true" : undefined}
        onClick={handleClick}
      >
        {props.errorMessage !== undefined
          ? "Retry"
          : props.loading
            ? props.loadingLabel
            : props.idleLabel}
      </button>
    </div>
  );
};
