import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  onSettled,
  Show,
} from "solid-js";
import { css } from "../../../styled-system/css";
import type { ApiError } from "../../api/client";
import { claimRetentionFrame } from "../../entities/retention/retention";
import { gapBoundariesByTailId } from "../../entities/segments/gap-lookup";
import {
  createSegmentStore,
  type SegmentSnapshot,
} from "../../entities/segments/segment-store";
import {
  failureMessage,
  failureMessageIfAny,
} from "../../entities/session/failure-message";
import { authenticated } from "../../entities/session/session";
import { StatusCard } from "../../entities/status/StatusCard";
import type { Status } from "../../entities/status/types";
import { GapMarker } from "../../ui/GapMarker";
import { caughtUpRow, refreshNotice, visuallyHidden } from "../../ui/list-rows";
import { noticeRow } from "../../ui/notice-row";
import { outlineButton } from "../../ui/outline-button";
import { Sentinel } from "../../ui/Sentinel";
import { publishTimelineControls } from "./TimelineShell";
import type { TimelineDefinition } from "./timelines";

// `id` is optional in the generated type (spec lags the wire, per
// entities/status/parse.ts precedent) even though every real status carries
// one; falling back to "" only affects malformed input, never real data —
// the segment store treats "" as "no id" (src/entities/segments/).
const statusId = (status: Status): string => status.id ?? "";

// The list's unit of rhythm (docs/design.md): a status is a
// full-bleed row on the panel's plane — 12px inset, one hairline underneath —
// with no frame, radius or gap of its own. The chrome lives here rather than
// in StatusCard because the thread view frames the same component differently.
const statusRow = css({
  borderBottomWidth: "1px",
  borderColor: "border.default",
});

// The inset is the card's, not the wrapper's: the card is what opens the
// conversation on tap, so 12px of padding around it has to be padding *inside*
// it to stay reachable by a thumb (StatusCard.tsx).
const statusRowBody = css({ px: "3", py: "3" });

// A box, not a row: it is the only thing in the panel when it shows, so it
// keeps its frame and takes the row inset as a margin instead — nothing to
// separate itself from with a rule.
const errorBox = css({
  bg: "error.subtle",
  color: "error.default",
  borderWidth: "1px",
  borderColor: "error.default",
  borderRadius: "lg",
  p: "3",
  m: "3",
  fontSize: "sm",
});

// Errors are ordinary render branches, not exceptions
// (docs/architecture/api-errors.md): a 401 is the timeline's normal answer
// until auth exists, and a network failure is everyday weather on mobile. This
// is the full-page rendering for the initial load only — the store still has no
// content to fall back to.
const TimelineError = (props: { error: ApiError; onRetry: () => void }) => {
  // Non-reactive switch on purpose — but only sound because the page's
  // <Show keyed> recreates this component whenever the error *value*
  // changes. A non-keyed <Show> re-renders children only on falsy↔truthy
  // flips (Solid's condition memo compares `!a === !b`), which left a
  // network error's Retry on screen after a retry came back 403.
  switch (props.error.kind) {
    case "http":
      return (
        <p class={errorBox} role="alert">
          {failureMessage(props.error, "this timeline", authenticated())}
        </p>
      );
    case "network":
      return (
        <p class={errorBox} role="alert">
          {failureMessage(props.error, "this timeline", authenticated())}{" "}
          <button
            type="button"
            class={outlineButton({ tone: "error" })}
            onClick={() => props.onRetry()}
          >
            Retry
          </button>
        </p>
      );
  }
};

// A forward-fetch failure while the store already holds content (a refresh
// gone wrong) must not blank the timeline out from under the reader — it
// surfaces as a small notice above the existing rows instead.
const RefreshError = (props: { error: ApiError }) => (
  <p role="alert" class={refreshNotice}>
    {failureMessage(props.error, "newer posts", authenticated())}
  </p>
);

// Failures of older-page fetches (gap fill and infinite scroll) are worded
// here, where the session is known, and handed to the ui rows as text.
const olderFailure = (error: ApiError | undefined): string | undefined =>
  failureMessageIfAny(error, "older posts", authenticated());

export const TimelinePage = (props: { timeline: TimelineDefinition }) => {
  // Claimed before the store exists, because what the frame hands back is what
  // the store starts from: the accumulated pages of this same timeline when
  // the reader pops back onto this entry, nothing otherwise. The store is
  // still created here, per page — only the snapshot outlives the page
  // (src/entities/retention/retention.tsx).
  const slot = claimRetentionFrame<SegmentSnapshot<Status>>(
    props.timeline.path,
  );
  const store = createSegmentStore(
    props.timeline.fetchPage,
    statusId,
    slot.restored,
  );
  onCleanup(() => {
    // `segments`/`exhausted` are the store's own signals, so this reads the
    // content as it stands at disposal; a derived memo could hand back a value
    // it had already stopped recomputing.
    const segments = store.segments();
    // An empty snapshot is not a reading position, and resuming from one would
    // strand the page: the store would consider its first load already done and
    // settle on the empty-success row with no fetch coming. Failed and
    // still-loading pages leave the frame as it was.
    if (segments.length === 0) return;
    slot.retain({ segments, exhausted: store.exhausted() });
  });
  const [refreshAnnouncement, setRefreshAnnouncement] = createSignal("");

  // Wraps `store.refresh()` to count net new statuses and hand the outcome
  // to the SR-only live region. Only the manual paths (bar button + retry
  // after an initial-load failure) go through this — the initial onSettled
  // load doesn't announce because there is nothing to compare against yet
  // and no user action triggered it.
  //
  // The clear-then-microtask-set pattern is the a11y workaround for
  // consecutive identical announcements: Solid's default signal equality
  // suppresses re-sets of the same string, so a second "No new posts" in
  // a row would leave the DOM text unchanged and screen readers would not
  // re-announce. Clearing first, then setting on the next microtask,
  // forces the DOM text to actually transition.
  const announceRefreshOutcome = (message: string): void => {
    setRefreshAnnouncement("");
    queueMicrotask(() => setRefreshAnnouncement(message));
  };
  // `store.refresh()` is not cancellable, so a request still in flight when
  // the reader leaves settles against whatever route replaced this page —
  // and `window.scrollTo` is global. Nothing this page owns may act on a
  // refresh it no longer has a viewport for.
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const runRefreshWithAnnouncement = async (): Promise<void> => {
    // The applied count comes from the store itself, not a before/after
    // total diff here: an older-fetch completing while the refresh was in
    // flight would land in a total diff and get announced as "new posts".
    // `undefined` means nothing was applied — the
    // fetch failed (RefreshError/TimelineError carry that) or another
    // refresh was already in flight — so there is no outcome to announce.
    const outcome = await store.refresh();
    if (outcome === undefined || disposed) return;
    const { applied } = outcome;
    // Refresh is an explicit ask for the newest content, so land the viewport
    // on it — even when nothing new arrived, so the response to the action
    // doesn't vary by outcome. A refresh that fails, or that finds another
    // already in flight, returns before this point and keeps the reading
    // position (a failure's notice carries role="alert" instead). There is no
    // way back to the place the reader left: after a full page of arrivals
    // the gap marker leads there.
    window.scrollTo(0, 0);
    announceRefreshOutcome(
      applied === 0
        ? "No new posts"
        : `${applied} new post${applied === 1 ? "" : "s"} loaded`,
    );
  };

  // The bar's refresh control belongs to TimelineShell, which outlives this
  // page across a tab switch — this hands it the store it should be driving
  // for as long as this page is the one mounted.
  publishTimelineControls({
    loading: store.loading,
    refresh: () => void runRefreshWithAnnouncement(),
  });

  onSettled(() => {
    void store.loadInitial();
  });

  // Flattened for both the "is there anything to show yet" checks and the
  // render itself: a single `<For>` keyed by Status object reference (which the
  // pure core keeps stable across updates, see
  // src/entities/segments/segments.ts) means an `appendOlder`/`applyRefresh`
  // that replaces a *segment* wrapper no longer recreates the cards inside it —
  // a `<For>` over segments with a `<For>` over cards inside would, which
  // destroys the browser's scroll-anchor candidates and makes the viewport jump
  // on every tail load (docs/architecture/data-fetching.md).
  const statuses = () => store.segments().flatMap((segment) => segment.items);
  const lastSegmentIndex = () => store.segments().length - 1;

  // Non-last segments' tail-status id → that segment's index, recomputed
  // only when `segments()` changes (not per card) so the flat `<For>` can
  // still place a gap marker immediately after the right card.
  const gapBoundaries = createMemo(() =>
    gapBoundariesByTailId(store.segments(), statusId),
  );
  // `{ index }` rather than a bare number: `<Show when>` treats `0` as
  // falsy, which would silently hide a gap marker sitting at segment 0.
  const gapAfter = (
    statusId: string | undefined,
  ): { index: number } | undefined => {
    if (statusId === undefined) return undefined;
    const index = gapBoundaries().get(statusId);
    return index === undefined ? undefined : { index };
  };

  // The sentinel only ever targets the tail segment, so `exhausted` (a
  // tail-only verdict) is a valid gate here; a gap marker's `loadOlder(i)`
  // targets an arbitrary earlier segment and must not be blocked by it, so
  // it calls the store directly instead (below). The store's own dedup
  // (`pendingOlderAnchors.includes(anchorId)`) also absorbs re-fires, so
  // this gate is UX-level ("don't spin the sentinel when we know there's
  // nothing left") rather than a correctness backstop.
  //
  // The failure gate keeps an IntersectionObserver re-fire (any scroll
  // jiggle while the error row is on screen) from silently clearing the
  // failure and re-requesting on its own — once a Retry affordance is
  // shown, retrying is the user's call, via the Sentinel's `onRetry`.
  const requestOlderAtTail = () => {
    const segmentIndex = lastSegmentIndex();
    if (
      store.exhausted() ||
      store.loadingOlder(segmentIndex) ||
      store.loadOlderError(segmentIndex) !== undefined
    )
      return;
    void store.loadOlder(segmentIndex);
  };

  return (
    <>
      {/* SR-only channel for manual-refresh outcomes. Focus stays on the
            bar's refresh button (users hitting Enter twice in a row
            shouldn't lose their place); the count of newly-loaded posts, or
            "no new posts", is spoken here instead of by moving focus.
            Refresh *failures* stay on `RefreshError` (role="alert"), so this
            channel only carries the success/empty-success outcomes. Kept
            permanently mounted so that updating its text actually announces
            (a newly-mounted live region does not). */}
      <p role="status" aria-live="polite" class={visuallyHidden}>
        {refreshAnnouncement()}
      </p>

      <Show when={statuses().length === 0 && store.loading()}>
        <p role="status" class={noticeRow}>
          Loading…
        </p>
      </Show>

      <Show when={statuses().length === 0 && store.error()} keyed>
        {(error) => (
          <TimelineError
            error={error}
            onRetry={() => void runRefreshWithAnnouncement()}
          />
        )}
      </Show>

      <Show when={statuses().length > 0 && store.error()}>
        {(error) => <RefreshError error={error()} />}
      </Show>

      {/* Empty-success state: the fetch settled without content and
            without an error. Distinct from the loading state above and
            from the sentinel/caught-up rows below, both of which require
            at least one segment. */}
      <Show
        when={
          store.segments().length === 0 &&
          !store.loading() &&
          store.error() === undefined
        }
      >
        <p role="status" class={noticeRow}>
          No posts yet.
        </p>
      </Show>

      <For each={statuses()}>
        {(status) => (
          <>
            <div class={statusRow}>
              <StatusCard status={status} class={statusRowBody} />
            </div>
            {/* A segment boundary *is* a gap (segment model —
                  src/entities/segments/segments.ts); `gapAfter` only matches
                  the tail id of
                  a non-last segment — the last segment's boundary is the
                  sentinel instead. */}
            <Show when={gapAfter(status.id)}>
              {(gap) => (
                <GapMarker
                  loading={store.loadingOlder(gap().index)}
                  errorMessage={olderFailure(store.loadOlderError(gap().index))}
                  onFill={() => void store.loadOlder(gap().index)}
                  idleLabel="Load missed posts"
                  loadingLabel="Loading missed posts…"
                />
              )}
            </Show>
          </>
        )}
      </For>

      <Show when={store.segments().length > 0}>
        <Show
          when={!store.exhausted()}
          fallback={
            <p role="status" class={caughtUpRow}>
              You're all caught up.
            </p>
          }
        >
          <Sentinel
            loading={store.loadingOlder(lastSegmentIndex())}
            errorMessage={olderFailure(
              store.loadOlderError(lastSegmentIndex()),
            )}
            onVisible={requestOlderAtTail}
            onRetry={() => void store.loadOlder(lastSegmentIndex())}
          />
        </Show>
      </Show>
    </>
  );
};
