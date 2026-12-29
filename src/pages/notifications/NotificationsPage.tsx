import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  onSettled,
  Show,
} from "solid-js";
import { css, cx } from "../../../styled-system/css";
import type { ApiError } from "../../api/client";
import { useArrivalLanding } from "../../entities/arrival/arrival-focus";
import {
  notificationId,
  type ParsedNotification,
} from "../../entities/notification/notification";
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
import { ErrorCard } from "../../ui/ErrorCard";
import { GapMarker } from "../../ui/GapMarker";
import { ListPanel } from "../../ui/ListPanel";
import { caughtUpRow, refreshNotice, visuallyHidden } from "../../ui/list-rows";
import { noticeRow } from "../../ui/notice-row";
import { outlineButton } from "../../ui/outline-button";
import { Sentinel } from "../../ui/Sentinel";
import { NotificationRow } from "./NotificationRow";
import {
  fetchNotificationsPage,
  markNotificationsRead,
} from "./notifications-api";
import { NOTIFICATIONS_PATH } from "./path";
import {
  clearedAfterRefresh,
  dividerAfterId,
  isUnread,
  readPlan,
} from "./read-state";

/**
 * What the page hands its history frame on the way out: the store's content,
 * what Refresh cleared and what was marked read, so coming Back shows the
 * same rows marked the same way without fetching or marking anything again.
 */
type NotificationsSnapshot = SegmentSnapshot<ParsedNotification> & {
  readonly clearedThrough: number | null;
  readonly markedThrough: number | null;
};

/** What a settle step decides from: a store outcome's segments and verdict. */
type ListState = Pick<
  SegmentSnapshot<ParsedNotification>,
  "segments" | "exhausted"
>;

const heading = css({ fontSize: "sm", fontWeight: "semibold" });

// Same frame as the list's other notices (list-rows.ts), with room for the
// Retry button beside the sentence.
const readErrorBox = css({
  display: "flex",
  alignItems: "center",
  gap: "2",
  flexWrap: "wrap",
});

// Below the last unread row: where what was new on arrival ends. Never a
// scroll-anchor candidate (docs/architecture/data-fetching.md) — it moves as
// rows turn read.
const earlierRow = css({
  fontSize: "xs",
  color: "text.muted",
  px: "3",
  py: "1",
  borderBottomWidth: "1px",
  borderColor: "border.default",
  overflowAnchor: "none",
});

// The signed-in reader is the only one who reaches this page (the route sits
// under the sign-in gate), so the failure wording always takes `signedIn`.
const olderFailure = (error: ApiError | undefined): string | undefined =>
  failureMessageIfAny(error, "older notifications", true);

/**
 * The reader's notifications, newest first, refreshed by hand and extended by
 * scrolling like the home timeline (the same segment store).
 *
 * Opening the page marks what it loaded as read on the server, while the rows
 * that were unread on arrival keep their spine for the rest of the visit. The
 * request waits until the list reaches a notification read before the visit,
 * loading older pages first when it must (read-state.ts).
 */
export const NotificationsPage = () => {
  // The frame hands back content only when the reader returns to this history
  // entry (Back/Forward); arriving by a link starts empty, fetches, and marks
  // read again (src/entities/retention/retention.tsx).
  const slot = claimRetentionFrame<NotificationsSnapshot>(NOTIFICATIONS_PATH);
  const store = createSegmentStore(
    fetchNotificationsPage,
    notificationId,
    slot.restored,
  );

  // Written only by Refresh, never from an effect.
  const [clearedThrough, setClearedThrough] = createSignal<number | null>(
    slot.restored?.clearedThrough ?? null,
  );
  // Not retained: Back does not restore a failure. The server still has those
  // notifications unread, so the next fresh arrival sends the request again.
  const [readError, setReadError] = createSignal<ApiError>();
  const [refreshAnnouncement, setRefreshAnnouncement] = createSignal("");

  const items = () => store.segments().flatMap((segment) => segment.items);
  const dividerAfter = createMemo(() =>
    dividerAfterId(items(), clearedThrough()),
  );

  // `store.refresh()` is not cancellable: a response that lands after the
  // reader left must not scroll, announce or write anything for a page that
  // is gone. A mark-read request already sent still reaches the server.
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });

  onCleanup(() => {
    // Read from the signals at disposal, as the timeline does: leaving is its
    // own event, after every earlier write has flushed.
    const segments = store.segments();
    // An empty snapshot is no reading position, and resuming from one would
    // leave the page on the empty state with no fetch coming.
    if (segments.length === 0) return;
    slot.retain({
      segments,
      exhausted: store.exhausted(),
      clearedThrough: clearedThrough(),
      markedThrough: confirmedThrough,
    });
  });

  // Mark-read requests go out as soon as `readPlan` allows, without waiting
  // for one another: the server marks "everything up to max_id", so repeats
  // and reordering change nothing. Only the latest request's result decides
  // whether the error shows. Plain variables, because a decision to send can
  // repeat within one tick, before a signal write would read back.
  let readSeq = 0;
  // The highest max_id the server confirmed. This is what Back keeps: the
  // restored rows still carry the flags they were loaded with, and without
  // it a Refresh would settle (and mark) them again. A request that failed
  // or had not returned when the page went is not kept, so a Refresh after
  // Back still sends it (the read error itself is not restored).
  let confirmedThrough: number | null = slot.restored?.markedThrough ?? null;
  // The highest max_id sent, which `readPlan` takes as already marked.
  let readTarget: number | null = confirmedThrough;
  // The request a Retry of the read error sent, so that only its success
  // counts as the Retry's recovery.
  let retrySeq: number | null = null;
  // Keeps the Retry button in place, labelled as busy, until the retried
  // request settles (the same bridge as src/ui/Sentinel.tsx).
  const [retryingRead, setRetryingRead] = createSignal(false);
  let headingEl: HTMLHeadingElement | undefined;
  useArrivalLanding(() => headingEl);

  const finishRead = (seq: number, error: ApiError | undefined): void => {
    if (disposed || seq !== readSeq) return;
    const recovered = error === undefined && seq === retrySeq;
    retrySeq = null;
    setRetryingRead(false);
    setReadError(error);
    if (recovered) {
      // The notice and the Retry button that held focus are about to go:
      // hand focus to the panel's heading instead of letting it fall to
      // `<body>`, and say why the notice went away.
      headingEl?.focus({ preventScroll: true });
      announce("Marked notifications as read");
    }
  };

  const sendRead = (maxId: number): void => {
    const target = readTarget === null ? maxId : Math.max(readTarget, maxId);
    readTarget = target;
    readSeq += 1;
    const seq = readSeq;
    void markNotificationsRead(target).then((result) => {
      if (result.ok) {
        confirmedThrough =
          confirmedThrough === null
            ? target
            : Math.max(confirmedThrough, target);
      }
      finishRead(seq, result.ok ? undefined : result.error);
    });
  };

  const retryRead = () => {
    if (retryingRead() || readTarget === null) return;
    setRetryingRead(true);
    sendRead(readTarget);
    retrySeq = readSeq;
  };

  // Settling: after the first load and after each Refresh, older pages are
  // loaded until `readPlan` allows the mark-read. Every step decides from the
  // segments the store handed back, never from `store.segments()`: a signal
  // write reads back only after the next flush
  // (docs/architecture/data-fetching.md), so the list read here would still be
  // the old one.
  //
  // One settling at a time: a Refresh starts a new one and the older one
  // stops at its next step. When a page fails, settling pauses; the row
  // showing that failure offers Retry, and its success (through `loadOlder`
  // below) resumes it. Nothing is marked meanwhile.
  let settleRun = 0;
  let prefetchedPages = 0;
  let settlePaused = false;

  // One step: marks read and stops, or loads one older page and hands back
  // the list it left; undefined when settling stops here.
  const settleStep = async (
    state: ListState,
    run: number,
  ): Promise<ListState | undefined> => {
    const plan = readPlan({
      segments: state.segments,
      exhausted: state.exhausted,
      markedThrough: readTarget,
      prefetchedPages,
    });
    if (plan.kind === "mark") sendRead(plan.maxId);
    if (plan.kind !== "loadOlder") return undefined;
    const outcome = await store.loadOlder(0);
    if (disposed || run !== settleRun || outcome === undefined)
      return undefined;
    if (!outcome.ok) {
      settlePaused = true;
      return undefined;
    }
    prefetchedPages += 1;
    return outcome;
  };

  const settle = async (from: ListState, run: number): Promise<void> => {
    let state: ListState | undefined = from;
    while (state !== undefined && !disposed && run === settleRun) {
      state = await settleStep(state, run);
    }
  };

  const startSettling = (from: ListState): void => {
    settleRun += 1;
    prefetchedPages = 0;
    settlePaused = false;
    void settle(from, settleRun);
  };

  // Every older-fetch the rows ask for goes through here, so that the failed
  // one landing on its Retry resumes a paused settling. Settling only ever
  // extends the head segment (index 0), so only a load there resumes it: a
  // load further down, past a gap, is not the Retry of the row that failed.
  // The page it brought counts towards the prefetch limit like any other.
  const loadOlder = async (segmentIndex: number): Promise<void> => {
    const outcome = await store.loadOlder(segmentIndex);
    if (
      disposed ||
      !settlePaused ||
      segmentIndex !== 0 ||
      outcome === undefined ||
      !outcome.ok
    )
      return;
    settlePaused = false;
    prefetchedPages += 1;
    void settle(outcome, settleRun);
  };

  onSettled(() => {
    // Not an async callback: onSettled treats a returned value as cleanup.
    void (async () => {
      const outcome = await store.loadInitial();
      if (outcome === undefined || disposed) return;
      startSettling(outcome);
    })();
  });

  // Cleared first, then set on the next microtask, so that the same sentence
  // twice in a row still changes the live region's text and is re-announced.
  const announce = (message: string): void => {
    setRefreshAnnouncement("");
    queueMicrotask(() => setRefreshAnnouncement(message));
  };

  const refresh = async (): Promise<void> => {
    const outcome = await store.refresh();
    if (outcome === undefined || disposed) return;
    const previousHeadId = outcome.previousHeadId;
    // Undefined after a failed first load: the list was empty, so nothing
    // was on screen to clear.
    if (previousHeadId !== undefined) {
      setClearedThrough((prev) => clearedAfterRefresh(prev, previousHeadId));
    }
    startSettling(outcome);
    window.scrollTo(0, 0);
    const { applied } = outcome;
    announce(
      applied === 0
        ? "No new notifications"
        : `${applied} new notification${applied === 1 ? "" : "s"} loaded`,
    );
  };

  const lastSegmentIndex = () => store.segments().length - 1;
  const gapBoundaries = createMemo(() =>
    gapBoundariesByTailId(store.segments(), notificationId),
  );
  // `{ index }`, not a bare number: `<Show when>` would hide index 0.
  const gapAfter = (id: string): { index: number } | undefined => {
    const index = gapBoundaries().get(id);
    return index === undefined ? undefined : { index };
  };

  // Same gate as the timeline's sentinel: nothing when exhausted, busy, or
  // failed (a failure waits for the reader's Retry).
  const requestOlderAtTail = () => {
    const segmentIndex = lastSegmentIndex();
    if (
      store.exhausted() ||
      store.loadingOlder(segmentIndex) ||
      store.loadOlderError(segmentIndex) !== undefined
    )
      return;
    void loadOlder(segmentIndex);
  };

  return (
    <ListPanel
      barStart={
        // Focusable from script only: where focus goes when a link opens the
        // page, and when the read error's Retry succeeds and the notice
        // holding it unmounts.
        <h2 ref={headingEl} tabindex="-1" class={heading}>
          Notifications
        </h2>
      }
      refreshing={store.loading()}
      onRefresh={() => void refresh()}
    >
      {/* Permanently mounted so that changing its text is announced. */}
      <p role="status" aria-live="polite" class={visuallyHidden}>
        {refreshAnnouncement()}
      </p>

      <Show when={readError() !== undefined}>
        <p role="alert" class={cx(refreshNotice, readErrorBox)}>
          Couldn't mark notifications as read.
          {/* `aria-disabled` + no-op rather than `disabled`, which would
              blur the focused button (ListPanel.tsx). */}
          <button
            type="button"
            class={outlineButton({ tone: "error" })}
            aria-disabled={retryingRead() ? "true" : undefined}
            onClick={retryRead}
          >
            {retryingRead() ? "Retrying…" : "Retry"}
          </button>
        </p>
      </Show>

      <Show when={items().length > 0 && store.error()}>
        {(error) => (
          <p role="alert" class={refreshNotice}>
            {failureMessage(error(), "newer notifications", true)}
          </p>
        )}
      </Show>

      <Show when={items().length === 0 && store.loading()}>
        <p role="status" class={noticeRow}>
          Loading…
        </p>
      </Show>

      {/* Keyed: a different error value recreates the card, so a retry that
          comes back with another kind of failure swaps the Retry offer too. */}
      <Show when={items().length === 0 && store.error()} keyed>
        {(error) => (
          <ErrorCard
            message={failureMessage(error, "your notifications", true)}
            onRetry={
              error.kind === "network" ? () => void refresh() : undefined
            }
          />
        )}
      </Show>

      <Show
        when={
          store.segments().length === 0 &&
          !store.loading() &&
          store.error() === undefined
        }
      >
        <p role="status" class={noticeRow}>
          No notifications yet.
        </p>
      </Show>

      {/* One flat list keyed by the notification objects, which the store
          keeps by reference: rows (and the browser's scroll anchors) survive
          refreshes, merges and rows turning read. A gap
          marker, then the divider, follow the row they belong after. */}
      <For each={items()}>
        {(notification) => (
          <>
            <NotificationRow
              notification={notification}
              unread={isUnread(notification, clearedThrough())}
            />
            <Show when={gapAfter(notification.id)}>
              {(gap) => (
                <GapMarker
                  loading={store.loadingOlder(gap().index)}
                  errorMessage={olderFailure(store.loadOlderError(gap().index))}
                  onFill={() => void loadOlder(gap().index)}
                  idleLabel="Load missed notifications"
                  loadingLabel="Loading missed notifications…"
                />
              )}
            </Show>
            <Show when={dividerAfter() === notification.id}>
              <p class={earlierRow}>Earlier</p>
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
            onRetry={() => void loadOlder(lastSegmentIndex())}
          />
        </Show>
      </Show>
    </ListPanel>
  );
};
