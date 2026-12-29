import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { css } from "../../styled-system/css";
import { outlineButton } from "./outline-button";

// The list's own end while more is coming: no closing rule, since the last
// row's rule already sits above it and nothing follows.
const sentinelRow = css({
  display: "flex",
  justifyContent: "center",
  px: "3",
  py: "3",
  // Never a scroll-anchor candidate (docs/architecture/data-fetching.md): a
  // tail-append would otherwise slide the viewport down by the inserted page's
  // height instead of holding still on the existing rows.
  overflowAnchor: "none",
});

// Vertical padding is the enclosing row's (`sentinelRow`), not this line's —
// stacking the two would leave the failure state taller than the loading state
// it replaces in place.
const inlineErrorRow = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "2",
  color: "error.default",
  fontSize: "sm",
});

/**
 * The bottom of an infinitely scrolled list: asks for the next older page
 * when it scrolls into view, and offers Retry when that fetch failed.
 *
 * A thin shim over IntersectionObserver: visibility alone decides to call
 * `onVisible`; the exhausted/in-flight/failed guards belong to the caller's
 * store and gate. happy-dom's IntersectionObserver never actually calls back
 * — page tests substitute a fake that captures this callback for manual
 * invocation instead.
 *
 * The failure arrives as a finished sentence (the page words it with the
 * session's failure wording) because this layer cannot reach entities.
 */
export const Sentinel = (props: {
  loading: boolean;
  errorMessage: string | undefined;
  onVisible: () => void;
  // Distinct from `onVisible`, which the caller gates on the current state
  // (exhausted / busy / failed): Retry is the user explicitly overriding a
  // failure, so it goes straight to the store.
  onRetry: () => void;
}) => {
  let target: HTMLDivElement | undefined;

  // Keeps the error row (and its Retry button) mounted through a retry cycle.
  // The error goes undefined the instant Retry dispatches — the stores clear a
  // failure synchronously, before the fetch even starts — so gating the row
  // on the error alone would swap it out for the plain "Loading more…" row
  // mid-click and drop focus to `<body>`. `retrying` bridges that gap.
  const [retrying, setRetrying] = createSignal(false);

  // `defer: true`: only `loading`'s own transitions clear `retrying`, not
  // the effect's first run — without it, the mount-time baseline (`loading`
  // already settled to whatever it was) would immediately clear a
  // `retrying` the click just set.
  createEffect(
    () => props.loading,
    (loading) => {
      if (!loading) setRetrying(false);
    },
    { defer: true },
  );

  // `aria-disabled` + no-op rather than `disabled`: the HTML focus-fixup rule
  // would blur a focused button to `<body>` the instant it became disabled.
  const handleRetryClick = () => {
    if (props.loading) return;
    setRetrying(true);
    props.onRetry();
  };

  onSettled(() => {
    if (target === undefined) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) props.onVisible();
    });
    observer.observe(target);
    return () => observer.disconnect();
  });

  return (
    <div ref={target} class={sentinelRow}>
      <Show when={props.errorMessage !== undefined || retrying()}>
        <p
          role={props.errorMessage === undefined ? undefined : "alert"}
          class={inlineErrorRow}
        >
          {props.errorMessage}
          <button
            type="button"
            class={outlineButton({ tone: "neutral" })}
            aria-disabled={props.loading ? "true" : undefined}
            onClick={handleRetryClick}
          >
            {props.loading ? "Retrying…" : "Retry"}
          </button>
        </p>
      </Show>
      <Show
        when={props.errorMessage === undefined && !retrying() && props.loading}
      >
        <p role="status" class={css({ color: "text.muted", fontSize: "sm" })}>
          Loading more…
        </p>
      </Show>
    </div>
  );
};
