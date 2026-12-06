import { createRoot } from "solid-js";
import { describe, expect, test } from "vitest";
import type { ApiError } from "../../api/client";
import { err, ok, type Result } from "../../api/result";
import type { components } from "../../api/schema";
import {
  createSegmentStore,
  type FetchPage,
  type PageParams,
  type SegmentSnapshot,
  type SegmentStore,
} from "./segment-store";
import type { Segment } from "./segments";

type Status = components["schemas"]["Status"];

// Ids are fixed-length and lexicographically ordered so that reading them in
// a fixture matches the newest-first order the store keeps them in.
const status = (id: string): Status => ({ id });
const statusId = (s: Status): string => s.id ?? "";
const segment = (...idList: string[]): Segment<Status> => ({
  items: idList.map(status),
});
const ids = (store: SegmentStore<Status>): string[] =>
  store
    .segments()
    .flatMap((s) => s.items)
    .map(statusId);

type FetchStatusPage = FetchPage<Status>;
const createStatusStore = (
  fetchPage: FetchStatusPage,
  initial?: SegmentSnapshot<Status>,
): SegmentStore<Status> => createSegmentStore(fetchPage, statusId, initial);

const snapshot = (
  segments: readonly Segment<Status>[],
  exhausted = false,
): SegmentSnapshot<Status> => ({ segments, exhausted });

const offline: ApiError = { kind: "network", cause: new Error("offline") };

// The store's paging seam (src/pages/timeline/timelines.ts supplies four of these in
// production) stands in for the network here: the contract under test is
// which requests the store decides to make, so the responses are canned and
// the params recorded.
const fetcher = (
  ...responses: readonly Result<Status[], ApiError>[]
): { calls: PageParams[]; fetchPage: FetchStatusPage } => {
  const calls: PageParams[] = [];
  const fetchPage: FetchStatusPage = (params) => {
    const response = responses[calls.length] ?? ok([]);
    calls.push(params);
    return Promise.resolve(response);
  };
  return { calls, fetchPage };
};

// The store builds memos, and Solid disposes computations through their
// owner: giving each case its own root keeps one test's reactive graph from
// outliving it.
const withStore = async (
  build: () => SegmentStore<Status>,
  body: (store: SegmentStore<Status>) => Promise<void>,
): Promise<void> => {
  let dispose = (): void => {};
  const store = createRoot((disposeRoot) => {
    dispose = disposeRoot;
    return build();
  });
  try {
    await body(store);
  } finally {
    dispose();
  }
};

describe("createSegmentStore without retained content", () => {
  test("shows loading from creation and fetches nothing until loadInitial", async () => {
    const { calls, fetchPage } = fetcher();
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        expect(store.loading()).toBe(true);
        expect(store.segments()).toEqual([]);
        expect(calls).toEqual([]);
      },
    );
  });

  test("loadInitial fetches the first page with no paging params", async () => {
    const { calls, fetchPage } = fetcher(ok([status("s10"), status("s09")]));
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        await store.loadInitial();
        expect(calls).toEqual([{}]);
        expect(ids(store)).toEqual(["s10", "s09"]);
        expect(store.loading()).toBe(false);
      },
    );
  });

  test("a second loadInitial does not fetch again", async () => {
    const { calls, fetchPage } = fetcher(ok([status("s10")]));
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        await store.loadInitial();
        await store.loadInitial();
        expect(calls).toHaveLength(1);
      },
    );
  });

  test("a failed first load is retried through refresh, not through loadInitial", async () => {
    const { calls, fetchPage } = fetcher(err(offline), ok([status("s10")]));
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        await store.loadInitial();
        expect(store.error()).toEqual(offline);

        // The debt is settled even though the fetch failed: recovery is the
        // Retry affordance's job, and a mount hook firing again must not
        // silently re-request.
        await store.loadInitial();
        expect(calls).toHaveLength(1);

        await store.refresh();
        expect(calls).toHaveLength(2);
        expect(store.error()).toBeUndefined();
        expect(ids(store)).toEqual(["s10"]);
      },
    );
  });
});

describe("createSegmentStore resumed from a snapshot", () => {
  test("shows the retained content immediately instead of loading", async () => {
    const { calls, fetchPage } = fetcher();
    await withStore(
      () => createStatusStore(fetchPage, snapshot([segment("s10", "s09")])),
      async (store) => {
        expect(store.loading()).toBe(false);
        expect(ids(store)).toEqual(["s10", "s09"]);
        expect(calls).toEqual([]);
      },
    );
  });

  test("loadInitial fetches nothing: refreshing would push the retained content down", async () => {
    const { calls, fetchPage } = fetcher();
    await withStore(
      () => createStatusStore(fetchPage, snapshot([segment("s10", "s09")])),
      async (store) => {
        await store.loadInitial();
        expect(calls).toEqual([]);
        expect(ids(store)).toEqual(["s10", "s09"]);
        expect(store.loading()).toBe(false);
      },
    );
  });

  test("keeps the retained statuses by reference", async () => {
    const { fetchPage } = fetcher();
    // Card identity across the resume rides on these object references (the
    // rendered `<For>` is keyed by them), so the store must hand back the
    // very objects it was given, not copies.
    const retained = status("s10");
    await withStore(
      () => createStatusStore(fetchPage, snapshot([{ items: [retained] }])),
      async (store) => {
        expect(store.segments()[0]?.items[0]).toBe(retained);
      },
    );
  });

  test("inherits the snapshot's exhausted verdict", async () => {
    const { fetchPage } = fetcher();
    await withStore(
      () => createStatusStore(fetchPage, snapshot([segment("s10")], true)),
      async (store) => {
        expect(store.exhausted()).toBe(true);
      },
    );
  });

  test("refresh still updates, anchored on the retained head", async () => {
    const { calls, fetchPage } = fetcher(ok([status("s12"), status("s11")]));
    await withStore(
      () => createStatusStore(fetchPage, snapshot([segment("s10", "s09")])),
      async (store) => {
        const outcome = await store.refresh();
        expect(calls).toEqual([{ since_id: "s10", limit: 40 }]);
        expect(outcome?.applied).toBe(2);
        expect(ids(store)).toEqual(["s12", "s11", "s10", "s09"]);
      },
    );
  });

  test("a refresh and an older page landing in the same tick both stay", async () => {
    // A signal write is read back only after the next flush, so the second of
    // two writes made before it must build on the first rather than on what
    // was last flushed — or one response silently drops the other's statuses.
    const answers: Array<(page: Result<Status[], ApiError>) => void> = [];
    const fetchPage: FetchStatusPage = () =>
      new Promise((resolve) => {
        answers.push(resolve);
      });
    await withStore(
      () => createStatusStore(fetchPage, snapshot([segment("s10", "s09")])),
      async (store) => {
        const refreshed = store.refresh();
        const older = store.loadOlder(0);
        const [newer, below] = answers;
        newer?.(ok([status("s11")]));
        below?.(ok([status("s08")]));
        const [outcome] = await Promise.all([refreshed, older]);

        expect(ids(store)).toEqual(["s11", "s10", "s09", "s08"]);
        // The count is this refresh's own contribution, not the older page's.
        expect(outcome?.applied).toBe(1);
      },
    );
  });
});

describe("createSegmentStore refresh outcome", () => {
  test("loadInitial resolves with the page and no previous head", async () => {
    const page = [status("s10"), status("s09")];
    const { fetchPage } = fetcher(ok(page));
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        const outcome = await store.loadInitial();
        expect(outcome).toEqual({
          applied: 2,
          page,
          previousHeadId: undefined,
          segments: [{ items: page }],
          exhausted: false,
        });
      },
    );
  });

  test("refresh resolves with the page and the head it was applied on top of", async () => {
    const page = [status("s12"), status("s11")];
    const { fetchPage } = fetcher(ok([status("s10")]), ok(page));
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        await store.loadInitial();
        const outcome = await store.refresh();
        expect(outcome).toMatchObject({
          applied: 2,
          page,
          previousHeadId: "s10",
        });
        expect(
          outcome?.segments.flatMap((s) => s.items.map((i) => i.id)),
        ).toEqual(["s12", "s11", "s10"]);
      },
    );
  });

  test("an empty refresh page still reports the previous head", async () => {
    const { fetchPage } = fetcher(ok([status("s10")]), ok([]));
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        await store.loadInitial();
        const outcome = await store.refresh();
        expect(outcome).toEqual({
          applied: 0,
          page: [],
          previousHeadId: "s10",
          segments: [{ items: [status("s10")] }],
          exhausted: false,
        });
      },
    );
  });

  test("loadInitial resolves undefined once the first load is no longer owed", async () => {
    const { fetchPage } = fetcher(ok([status("s10")]));
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        await store.loadInitial();
        expect(await store.loadInitial()).toBeUndefined();
      },
    );
  });

  test("loadInitial resolves undefined for a store resumed from a snapshot", async () => {
    const { fetchPage } = fetcher();
    await withStore(
      () =>
        createStatusStore(fetchPage, {
          segments: [segment("s10")],
          exhausted: false,
        }),
      async (store) => {
        expect(await store.loadInitial()).toBeUndefined();
      },
    );
  });

  test("a failed fetch resolves undefined", async () => {
    const { fetchPage } = fetcher(err(offline));
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        expect(await store.loadInitial()).toBeUndefined();
      },
    );
  });

  test("a refresh started while another is in flight resolves undefined", async () => {
    const answers: Array<(page: Result<Status[], ApiError>) => void> = [];
    const fetchPage: FetchStatusPage = () =>
      new Promise((resolve) => {
        answers.push(resolve);
      });
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        const first = store.refresh();
        expect(await store.refresh()).toBeUndefined();
        answers[0]?.(ok([status("s10")]));
        expect((await first)?.applied).toBe(1);
        expect(answers).toHaveLength(1);
      },
    );
  });
});

describe("createSegmentStore with items lacking an id", () => {
  test("a tail whose id is empty is no older-fetch cursor", async () => {
    const { calls, fetchPage } = fetcher(ok([status("s10"), {}]));
    await withStore(
      () => createStatusStore(fetchPage),
      async (store) => {
        await store.loadInitial();
        await store.loadOlder(0);
        // Only the first load went out: no `max_id: ""` request.
        expect(calls).toEqual([{}]);
      },
    );
  });
});

describe("createSegmentStore older outcome", () => {
  test("loadOlder resolves with the segments and verdict the page left", async () => {
    const { fetchPage } = fetcher(ok([status("s08")]));
    await withStore(
      () => createStatusStore(fetchPage, snapshot([segment("s10", "s09")])),
      async (store) => {
        const outcome = await store.loadOlder(0);
        expect(outcome).toEqual({
          ok: true,
          segments: [segment("s10", "s09", "s08")],
          exhausted: true,
        });
      },
    );
  });

  test("a repeated loadOlder for a queued tail shares its outcome", async () => {
    const { calls, fetchPage } = fetcher(ok([status("s08")]));
    await withStore(
      () => createStatusStore(fetchPage, snapshot([segment("s10", "s09")])),
      async (store) => {
        const first = store.loadOlder(0);
        const second = store.loadOlder(0);
        expect(await second).toEqual(await first);
        expect(calls).toHaveLength(1);
      },
    );
  });

  test("a failed loadOlder resolves with the error", async () => {
    const { fetchPage } = fetcher(err(offline));
    await withStore(
      () => createStatusStore(fetchPage, snapshot([segment("s10", "s09")])),
      async (store) => {
        expect(await store.loadOlder(0)).toEqual({ ok: false, error: offline });
        expect(store.loadOlderError(0)).toBe(offline);
      },
    );
  });
});
