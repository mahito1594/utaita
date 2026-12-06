import { type Accessor, createMemo, createSignal } from "solid-js";
import type { ApiError } from "../../api/client";
import { PAGE_LIMIT } from "../../api/pagination";
import type { Result } from "../../api/result";
import type { components } from "../../api/schema";
import { appendOlder, applyRefresh, type Segment } from "./segments";

type Status = components["schemas"]["Status"];

// The store's own paging vocabulary: every fetchPage wrapper plugs an
// endpoint into this same shape, so the store stays endpoint-agnostic.
export type TimelinePageParams = {
  since_id?: string;
  max_id?: string;
  limit?: number;
};

export type FetchTimelinePage = (
  params: TimelinePageParams,
) => Promise<Result<Status[], ApiError>>;

/**
 * Content a store can resume from instead of fetching its first page: the
 * accumulated segments and the `exhausted` verdict they were left with.
 * Held by reference (never serialised) — `Status` object identity is what
 * keeps the rendered cards, and with them the browser's scroll anchors,
 * stable across the resume.
 */
export type TimelineSnapshot = {
  readonly segments: readonly Segment[];
  readonly exhausted: boolean;
};

export type TimelineStore = {
  segments: Accessor<readonly Segment[]>;
  /**
   * True while a forward fetch (initial load or manual refresh — `refresh`
   * serves both) is in flight, and, for a store that has to fetch its first
   * page, from creation until `loadInitial` starts that fetch.
   */
  loading: Accessor<boolean>;
  /**
   * Last forward-fetch failure. While `segments` is empty this is the
   * initial-load error (full-page rendering); once there is content, a
   * later failure here is a refresh failure and must not clear it
   * (non-destructive per ADR-0004 amendment).
   */
  error: Accessor<ApiError | undefined>;
  /**
   * Both `loadingOlder`/`loadOlderError` take a UI-facing segment index and
   * resolve it against the *current* segment list on every call — by
   * membership (is a pending/failed anchor id one of this segment's own
   * statuses), not by comparing to the segment's tail id. A cascade merge
   * (see `appendOlder`) can carry a segment's tail past an anchor queued
   * behind it, leaving that anchor interior to the merged segment; a
   * tail-identity comparison would then lose track of it, showing neither a
   * spinner nor an error on any row. Membership keeps tracking the right
   * row through such a merge, and also across a concurrent `refresh`
   * shifting every segment's index.
   *
   * `loadingOlder` reflects both the anchor currently being fetched AND any
   * queued behind it (see `pendingOlderAnchors`): the store serialises
   * older-fetches, so a segment whose fetch is queued is still "busy" from
   * the UI's point of view.
   */
  loadingOlder: (segmentIndex: number) => boolean;
  loadOlderError: (segmentIndex: number) => ApiError | undefined;
  /**
   * True once a short (below page-limit) older-fetch proves nothing older
   * exists: judged against the post-merge segment list as the response is
   * applied (not when the request went out), so a gap fill that collapses
   * into the tail segment counts too. Sticky — the timeline only ever
   * grows from the front, so this never has reason to flip back to false.
   * A store resuming from a snapshot inherits the verdict that snapshot
   * carried.
   */
  exhausted: Accessor<boolean>;
  /**
   * Resolves with the number of statuses this refresh actually applied
   * (post-dedup), or undefined when nothing was applied — the fetch failed
   * (see `error`) or another refresh was already in flight. The count
   * comes from the store rather than a caller-side total diff so that an
   * older-fetch completing concurrently is never blamed on the refresh
   * (the announcement layer reads this).
   */
  refresh: () => Promise<number | undefined>;
  /**
   * Mount-time entry point: fetches the first page, or does nothing when
   * the store was created from a snapshot. Callers mount it
   * unconditionally — whether the first load is still owed is the store's
   * own state, and a caller-side "is this store new" flag would eventually
   * disagree with it and leave the page loading forever.
   */
  loadInitial: () => Promise<void>;
  loadOlder: (segmentIndex: number) => Promise<void>;
};

// Imperative shell (FCIS): plain async functions call the API and hand the
// result to Unit 1's pure segment functions. No throws (ADR-0008) — every
// outcome is a `Result` value this module inspects itself. Component-scoped
// (created inside TimelinePage, not a module singleton, per ADR-0004
// amendment) so a login/logout page transition simply discards and
// recreates it. What outlives a page transition is the snapshot the
// retention frame holds (src/entities/retention/retention.tsx), never a
// live store.
//
// `fetchPage` is injected rather than hardcoded to one endpoint: the store's
// paging logic (segments, gap detection, queued older-fetches) is the same
// regardless of which timeline's page the caller supplies
// (src/pages/timeline/timelines.ts).
export const createTimelineStore = (
  fetchPage: FetchTimelinePage,
  initial?: TimelineSnapshot,
): TimelineStore => {
  const [segments, setSegments] = createSignal<readonly Segment[]>(
    initial?.segments ?? [],
  );
  // Starting false without a snapshot would flash the empty-success row until
  // the mount effect fires; starting true with one would strand the page on
  // "Loading…", since a resumed store has content and no fetch coming.
  const [loading, setLoading] = createSignal(initial === undefined);
  const [error, setError] = createSignal<ApiError>();
  // FIFO of anchor ids (target segment's tail id, not its index — see the
  // index-shift race handling below): head = currently in flight, rest =
  // queued. A concurrent `refresh` can shift every segment's index by +1
  // while an older-fetch is in flight; anchoring by tail id keeps the
  // response landing on the right segment across that shift.
  //
  // Serialised on purpose: concurrent older-fetches would race the pure
  // `appendOlder` reducer (each response could merge segments away, moving
  // the other's target). Approach A in the review — later fetches queue
  // rather than being silently dropped; a per-anchor parallel model is
  // iceboxed in stories.ja.md pending dogfooding evidence.
  //
  // The queue itself is a plain variable, mirrored into the signal for the
  // busy rows: a signal write is only read back after the next flush, and
  // the drain loop and the dedup below must see their own writes at once.
  let olderQueue: readonly string[] = [];
  const [pendingOlderAnchors, setPendingOlderAnchors] = createSignal<
    readonly string[]
  >([]);
  const setOlderQueue = (next: readonly string[]): void => {
    olderQueue = next;
    setPendingOlderAnchors(next);
  };
  // One entry per anchor that most recently failed. A single-signal design
  // was fine when only one older-fetch could be in flight, but once the
  // queue lets a *following* fetch start before the user has seen the
  // previous failure, the earlier anchor's error would be silently wiped.
  // Keeping failures per anchor lets each GapMarker/Sentinel row keep
  // showing its own retry affordance independently.
  const [loadOlderFailures, setLoadOlderFailures] = createSignal<
    readonly { anchorId: string; error: ApiError }[]
  >([]);
  const [exhausted, setExhausted] = createSignal(initial?.exhausted ?? false);

  // Reentry guard for `refresh`. Deliberately not the `loading` signal:
  // `loading` is true before the mount-time call on purpose whenever the
  // first page still has to be fetched, so it can't tell "in flight" apart
  // from "not started yet". Without this guard, the initial-error Retry
  // could race two param-less fetches — the slower response would then
  // merge as though its page were newer than the freshly-adopted head,
  // prepending older statuses and breaking the newest-first invariant.
  let refreshInFlight = false;

  // Whether the very first forward fetch is still owed. Only `loadInitial`
  // reads it; a manual `refresh` is an explicit user action and runs
  // regardless.
  let initialLoadOwed = initial === undefined;

  const countStatuses = (segs: readonly Segment[]): number =>
    segs.reduce((sum, segment) => sum + segment.statuses.length, 0);

  // Forward fetch, reused for both the very first load and manual refresh:
  // an empty store has no head to filter with `since_id`, so it degrades to
  // the param-less initial request (ADR-0004 amendment, "Segment model").
  const refresh = async (): Promise<number | undefined> => {
    if (refreshInFlight) return undefined;
    refreshInFlight = true;
    const headId = segments()[0]?.statuses[0]?.id;
    setLoading(true);
    const result =
      headId === undefined
        ? await fetchPage({})
        : await fetchPage({ since_id: headId, limit: PAGE_LIMIT });
    setLoading(false);
    refreshInFlight = false;

    if (!result.ok) {
      setError(result.error);
      return undefined;
    }
    setError(undefined);
    // Gap uncertainty only makes sense relative to an existing head; the
    // empty-store case always adopts the page outright regardless of size.
    const mayHaveGap =
      headId !== undefined && result.value.length === PAGE_LIMIT;
    // Applied through the setter's updater, not to a read of `segments()`: a
    // signal write is read back only after the next flush, so an older page
    // that landed earlier in this tick is visible to the updater alone. The
    // delta is taken from the same pair, so it is exactly this refresh's
    // contribution.
    let applied = 0;
    setSegments((current) => {
      const updated = applyRefresh(current, result.value, mayHaveGap);
      applied = countStatuses(updated) - countStatuses(current);
      return updated;
    });
    return applied;
  };

  // A resumed store skips this on purpose: `refresh` prepends what arrived
  // since, pushing the retained content down and moving the very reading
  // position the resume exists to preserve. The flag flips before the await,
  // so a second call can never start a second first-load; a failed one is
  // retried through the error path's Retry.
  const loadInitial = async (): Promise<void> => {
    if (!initialLoadOwed) return;
    initialLoadOwed = false;
    await refresh();
  };

  // Actual older-fetch: one anchor's page, applied to segments. Called only
  // from `drainOlderQueue`, never directly, so serialisation is a property
  // of the queue (single in-flight) rather than a per-call guard.
  const fetchOlderFor = async (anchorId: string): Promise<void> => {
    // Cleared by segment membership, not exact anchor id: a cascade merge
    // can leave a previously failed anchor interior to this segment, and
    // the membership-based accessors would then surface that stale failure
    // forever, even after this retry succeeds. Failures on other segments
    // stay visible so their own rows can still offer Retry. Exact-id clear
    // is the fallback when the anchor is in no segment.
    const containingSegment = segments().find((segment) =>
      segment.statuses.some((status) => status.id === anchorId),
    );
    setLoadOlderFailures((prev) =>
      containingSegment === undefined
        ? prev.filter((f) => f.anchorId !== anchorId)
        : prev.filter(
            (f) =>
              !containingSegment.statuses.some(
                (status) => status.id === f.anchorId,
              ),
          ),
    );
    const result = await fetchPage({ max_id: anchorId, limit: PAGE_LIMIT });

    if (!result.ok) {
      setLoadOlderFailures((prev) => [
        ...prev.filter((f) => f.anchorId !== anchorId),
        { anchorId, error: result.error },
      ]);
      return;
    }

    // Re-resolve the target by anchor id rather than trusting the index
    // captured before the request: a `refresh` completing mid-flight can
    // have unshifted a new head segment, shifting every later index. The
    // lookup is by *membership*, not tail identity: a preceding queued
    // cascade-merge can have carried its segment's tail past this anchor
    // (keeping page items beyond the old tail), leaving the anchor interior
    // to the merged segment. The response is still a contiguous run below
    // the anchor, so handing it to `appendOlder` stays correct — its dedupe
    // strips whatever the merge already brought in and appends the rest.
    // A tail-identity lookup instead dropped such a page outright, and the
    // sentinel stalled until the next IntersectionObserver fire.
    //
    // Resolved inside the setter's updater, which sees a refresh written
    // earlier in this tick; a read of `segments()` would not until the next
    // flush, and the write below would then drop that refresh's statuses.
    let reachedTail = false;
    setSegments((latest) => {
      const idx = latest.findIndex((segment) =>
        segment.statuses.some((status) => status.id === anchorId),
      );
      // The anchor status is in no segment at all. Statuses are never removed
      // from the store, so this shouldn't happen — kept as a safety net so a
      // surprise drops one page instead of corrupting a segment.
      if (idx === -1) return latest;
      const updated = appendOlder(latest, idx, result.value);
      // The merged run keeps index `idx`, so "the anchor's run is the tail"
      // is `idx === updated.length - 1`.
      reachedTail = idx === updated.length - 1;
      return updated;
    });
    // A short page from `max_id=anchor` proves the server holds less than a
    // page below the anchor — everything older is now known. That verdict
    // is about the *post-merge* shape: judged pre-merge, a short gap fill
    // that reaches the tail segment and collapses into it would leave
    // `exhausted` unset and cost the sentinel one provably-empty extra
    // fetch.
    if (reachedTail && result.value.length < PAGE_LIMIT) setExhausted(true);
  };

  // Drains the queue one anchor at a time until empty. Runs at most once
  // concurrently: `loadOlder` only starts a new drain when it observes an
  // empty queue before its own push (see `wasEmpty` below).
  const drainOlderQueue = async (): Promise<void> => {
    while (true) {
      const anchorId = olderQueue[0];
      if (anchorId === undefined) return;
      await fetchOlderFor(anchorId);
      // Errors are absorbed inside `fetchOlderFor` (stored per anchor in
      // `loadOlderFailures`); the queue advances either way so that one
      // failure doesn't strand the remaining anchors.
      setOlderQueue(olderQueue.slice(1));
    }
  };

  // Extends segment `segmentIndex`'s tail with an older page (`max_id` =
  // that segment's last status). Reused for both infinite-scroll and gap
  // fill (ADR-0004 amendment) — the caller (sentinel or gap row, Unit 3)
  // decides which segment to target.
  const loadOlder = async (segmentIndex: number): Promise<void> => {
    const current = segments();
    const anchorId = current[segmentIndex]?.statuses.at(-1)?.id;
    if (anchorId === undefined) return;

    // Dedup: a re-click on the same gap row, or a re-fire from
    // IntersectionObserver, must not stack duplicate work on the queue.
    if (olderQueue.includes(anchorId)) return;

    const wasEmpty = olderQueue.length === 0;
    setOlderQueue([...olderQueue, anchorId]);
    if (!wasEmpty) return;

    await drainOlderQueue();
  };

  // Per-segment busy/error, resolved by membership (see the JSDoc on
  // `loadingOlder`/`loadOlderError` above) and memoized as a single pass
  // over `segments()` per recompute — so a render that queries every row
  // costs O(total statuses), not O(segments × statuses).
  const pendingAnchorIds = createMemo(() => new Set(pendingOlderAnchors()));
  const failureByAnchorId = createMemo(
    () => new Map(loadOlderFailures().map((f) => [f.anchorId, f.error])),
  );
  const busyPerSegment = createMemo(() =>
    segments().map((segment) =>
      segment.statuses.some(
        (status) =>
          status.id !== undefined && pendingAnchorIds().has(status.id),
      ),
    ),
  );
  const errorPerSegment = createMemo(() => {
    const failures = failureByAnchorId();
    return segments().map((segment) => {
      for (const status of segment.statuses) {
        const found =
          status.id === undefined ? undefined : failures.get(status.id);
        if (found !== undefined) return found;
      }
      return undefined;
    });
  });

  return {
    segments,
    loading,
    error,
    loadingOlder: (segmentIndex) => busyPerSegment()[segmentIndex] ?? false,
    loadOlderError: (segmentIndex) => errorPerSegment()[segmentIndex],
    exhausted,
    refresh,
    loadInitial,
    loadOlder,
  };
};
