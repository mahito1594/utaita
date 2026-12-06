// @vitest-environment happy-dom
import { cleanup, waitFor } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import type { ParentProps } from "solid-js";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { renderRoutes } from "../../test/router";
import { NotificationsPage } from "./NotificationsPage";

// happy-dom's IntersectionObserver constructs but never calls back (see
// src/ui/Sentinel.tsx); this fake stands in for the global so the tail-load
// trigger can be fired by hand. A copy of the timeline tests' fake.
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeIntersectionObserver.instances.push(this);
  }

  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  fireVisible(): void {
    this.callback(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

const currentSentinel = (): FakeIntersectionObserver => {
  const observer = FakeIntersectionObserver.instances.at(-1);
  if (observer === undefined) throw new Error("no sentinel is mounted");
  return observer;
};

// Hand-written, anonymized fixtures in the wire's shape, including the fields
// the generated schema lacks (`emoji`, `emoji_url`, `target`, `update`).
// Newest-first with numeric ids, like real pages.
type Wire = Record<string, unknown>;

const account = (n: number | string, acct = `user${n}`) => ({
  id: `a${n}`,
  acct,
  display_name: `User ${n}`,
});

const fav = (id: number, seen = false): Wire => ({
  id: String(id),
  type: "favourite",
  created_at: "2026-12-06T00:00:00.000Z",
  pleroma: { is_seen: seen },
  account: account(id),
  status: { id: `s${id}`, content: `<p>Post ${id}</p>` },
});

// Request logs: whether a request went out, and with what, is the contract.
let listRequests: URL[] = [];
let readBodies: unknown[] = [];

const readOk = http.post(
  "*/api/v1/pleroma/notifications/read",
  async ({ request }) => {
    readBodies.push(await request.json());
    return HttpResponse.json([]);
  },
);

// Serves the first page, then whatever `pages` holds for a forward
// (`since_id`) or older (`max_id`) request.
const serve = (pages: { first: Wire[]; newer?: Wire[]; older?: Wire[] }) =>
  http.get("*/api/v1/notifications", ({ request }) => {
    const url = new URL(request.url);
    listRequests.push(url);
    if (url.searchParams.get("since_id") !== null)
      return HttpResponse.json(pages.newer ?? []);
    if (url.searchParams.get("max_id") !== null)
      return HttpResponse.json(pages.older ?? []);
    return HttpResponse.json(pages.first);
  });

const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
});
afterEach(() => {
  server.resetHandlers();
  cleanup();
  FakeIntersectionObserver.instances = [];
  listRequests = [];
  readBodies = [];
  window.scrollTo(0, 0);
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});

const Chrome = (props: ParentProps) => (
  <>
    <a href="/elsewhere">Leave</a>
    {props.children}
  </>
);

// `renderRoutes` starts on "/"; the page is reached the way the bell does.
const openPage = () => {
  const rendered = renderRoutes(
    [
      { path: "/", component: () => <a href="/notifications">Bell</a> },
      { path: "/notifications", component: NotificationsPage },
      { path: "/elsewhere", component: () => <p>Elsewhere</p> },
      { path: "/statuses/:id", component: () => <p>Thread</p> },
    ],
    { root: Chrome },
  );
  return rendered;
};
const arrive = async () => {
  const rendered = openPage();
  await userEvent.click(await rendered.findByRole("link", { name: "Bell" }));
  return rendered;
};

// Rows whose spine shows, by their text.
const unreadRows = (container: HTMLElement): string[] =>
  [...container.querySelectorAll("[data-unread]")].map(
    (row) => row.textContent ?? "",
  );

const textBefore = (element: HTMLElement): string =>
  element.previousElementSibling?.textContent ?? "";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

test("each kind gets its own wording", async () => {
  server.use(
    readOk,
    serve({
      first: [
        {
          ...fav(30),
          type: "mention",
          status: {
            id: "s30",
            content: "<p>Hello there</p>",
            account: account(30),
          },
        },
        fav(29),
        { ...fav(28), type: "reblog" },
        { ...fav(27), type: "update" },
        { ...fav(26), type: "poll" },
        {
          ...fav(25),
          type: "pleroma:emoji_reaction",
          emoji: "👍",
          emoji_url: null,
        },
        {
          ...fav(24),
          type: "pleroma:emoji_reaction",
          emoji: ":blob:",
          emoji_url: "https://example.test/blob.png",
        },
        { ...fav(23), type: "follow", status: null },
        { ...fav(22), type: "follow_request", status: null },
        {
          ...fav(21),
          type: "move",
          status: null,
          target: account("new", "user21@new.example"),
        },
        { ...fav(20), type: "something_new" },
      ],
    }),
  );
  const { findByText, getByText, getByAltText, container } = await arrive();

  expect(await findByText("Mentioned you")).toBeInTheDocument();
  expect(getByText("Hello there")).toBeInTheDocument();
  expect(container).toHaveTextContent("User 29 favourited your post");
  expect(container).toHaveTextContent("User 28 boosted your post");
  expect(container).toHaveTextContent("User 27 edited a post");
  expect(container).toHaveTextContent("A poll has ended");
  // A poll has no actor to name.
  expect(container).not.toHaveTextContent("User 26");
  expect(container).toHaveTextContent("👍User 25 reacted to your post");
  expect(getByAltText(":blob:")).toHaveAttribute(
    "src",
    "https://example.test/blob.png",
  );
  expect(container).toHaveTextContent("User 23 followed you");
  expect(container).toHaveTextContent("User 22 requested to follow you");
  expect(container).toHaveTextContent("User 21 moved to User new");
  // A type the code does not know still renders, by its own name.
  expect(container).toHaveTextContent("User 20 something_new");
  expect(getByText("Post 29")).toBeInTheDocument();
});

test("a follow row is one link to the profile; without an acct it is no link", async () => {
  server.use(
    readOk,
    serve({
      first: [
        { ...fav(12), type: "follow", status: null },
        {
          ...fav(11),
          type: "follow",
          status: null,
          account: { id: "a11", acct: "", display_name: "No Acct" },
        },
      ],
    }),
  );
  const { findByText, getByRole, container } = await arrive();

  expect(await findByText(/No Acct/)).toBeInTheDocument();
  const link = getByRole("link", { name: /User 12/ });
  expect(link).toHaveAttribute("href", "/accounts/user12");
  const followRows = container.querySelectorAll("[data-unread]");
  expect(followRows[0]?.querySelectorAll("a")).toHaveLength(1);
  expect(followRows[1]?.querySelectorAll("a")).toHaveLength(0);
});

test("a favourite row links its time to the thread, and its excerpt holds no link", async () => {
  server.use(
    readOk,
    serve({
      first: [
        {
          ...fav(12),
          status: {
            id: "s12",
            content: '<p>see <a href="https://example.test/x">this</a></p>',
          },
        },
      ],
    }),
  );
  const { findByText, getByRole } = await arrive();

  const excerpt = await findByText("see this");
  expect(excerpt.querySelector("a")).toBeNull();
  expect(getByRole("link", { name: /Conversation/ })).toHaveAttribute(
    "href",
    "/statuses/s12",
  );
});

test("tapping a favourite row opens its thread", async () => {
  server.use(readOk, serve({ first: [fav(12)] }));
  const { findByText } = await arrive();

  await userEvent.click(await findByText("Post 12"));
  expect(await findByText("Thread")).toBeInTheDocument();
});

test("unread rows get the spine, with Earlier after the last of them", async () => {
  server.use(
    readOk,
    serve({ first: [fav(12), fav(11), fav(10, true), fav(9, true)] }),
  );
  const { findByText, container } = await arrive();

  const earlier = await findByText("Earlier");
  expect(unreadRows(container)).toEqual([
    expect.stringContaining("Post 12"),
    expect.stringContaining("Post 11"),
  ]);
  expect(textBefore(earlier)).toContain("Post 11");
});

test("the first load asks for a full page and marks it read with a numeric max_id", async () => {
  server.use(readOk, serve({ first: [fav(12), fav(11, true)] }));
  await arrive();

  await waitFor(() => expect(readBodies).toEqual([{ max_id: 12 }]));
  expect(listRequests[0]?.searchParams.get("limit")).toBe("40");
});

test("nothing is marked read when nothing loaded is unread", async () => {
  server.use(readOk, serve({ first: [fav(12, true)] }));
  const { findByText } = await arrive();

  expect(await findByText("Post 12")).toBeInTheDocument();
  await settle();
  expect(readBodies).toEqual([]);
});

test("unread rows say so in words; read rows do not", async () => {
  server.use(
    readOk,
    serve({
      first: [
        fav(12),
        { ...fav(11), type: "follow", status: null },
        fav(10, true),
      ],
    }),
  );
  const { findByText, getByRole, getAllByText } = await arrive();

  expect(await findByText("Post 12")).toBeInTheDocument();
  expect(getAllByText("Unread")).toHaveLength(2);
  // A row that is one link carries it in the link's name.
  expect(getByRole("link", { name: /^Unread User 11/ })).toBeInTheDocument();
});

test("a failed mark-read shows a notice with Retry; a Retry that succeeds clears it and moves focus to the heading", async () => {
  let fail = true;
  let releaseRetry: (() => void) | undefined;
  const retryHeld = new Promise<void>((resolve) => {
    releaseRetry = resolve;
  });
  server.use(
    serve({ first: [fav(12), fav(11, true)] }),
    http.post("*/api/v1/pleroma/notifications/read", async ({ request }) => {
      readBodies.push(await request.json());
      if (fail) return HttpResponse.error();
      await retryHeld;
      return HttpResponse.json([]);
    }),
  );
  const { findByText, queryByText, getByRole, container } = await arrive();

  expect(
    await findByText("Couldn't mark notifications as read."),
  ).toBeInTheDocument();
  // The list stays readable, marked as it was.
  expect(unreadRows(container)).toEqual([expect.stringContaining("Post 12")]);

  fail = false;
  await userEvent.click(getByRole("button", { name: "Retry" }));

  // While the retry is out, the button stays put and keeps focus.
  const retrying = getByRole("button", { name: "Retrying…" });
  expect(retrying).toHaveAttribute("aria-disabled", "true");
  expect(retrying).toHaveFocus();

  releaseRetry?.();
  await waitFor(() =>
    expect(
      queryByText("Couldn't mark notifications as read."),
    ).not.toBeInTheDocument(),
  );
  expect(getByRole("heading", { name: "Notifications" })).toHaveFocus();
  expect(await findByText("Marked notifications as read")).toBeInTheDocument();
  expect(readBodies).toEqual([{ max_id: 12 }, { max_id: 12 }]);
  expect(unreadRows(container)).toEqual([expect.stringContaining("Post 12")]);
});

test("a later mark-read that succeeds clears an earlier failure", async () => {
  let fail = true;
  server.use(
    serve({ first: [fav(12)], newer: [fav(13)] }),
    http.post("*/api/v1/pleroma/notifications/read", async ({ request }) => {
      readBodies.push(await request.json());
      return fail ? HttpResponse.error() : HttpResponse.json([]);
    }),
  );
  const { findByText, queryByText, getByRole } = await arrive();

  expect(
    await findByText("Couldn't mark notifications as read."),
  ).toBeInTheDocument();
  fail = false;
  await userEvent.click(getByRole("button", { name: "Refresh" }));

  await waitFor(() =>
    expect(
      queryByText("Couldn't mark notifications as read."),
    ).not.toBeInTheDocument(),
  );
  expect(readBodies).toEqual([{ max_id: 12 }, { max_id: 13 }]);
});

test("a refresh's mark-read goes out while the first one is still pending", async () => {
  let releaseFirst: (() => void) | undefined;
  const firstHeld = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  server.use(
    serve({ first: [fav(12)], newer: [fav(13)] }),
    http.post("*/api/v1/pleroma/notifications/read", async ({ request }) => {
      const body = await request.json();
      readBodies.push(body);
      if (readBodies.length === 1) await firstHeld;
      return HttpResponse.json([]);
    }),
  );
  const { findByText, getByRole } = await arrive();

  await waitFor(() => expect(readBodies).toHaveLength(1));
  await userEvent.click(getByRole("button", { name: "Refresh" }));
  expect(await findByText("Post 13")).toBeInTheDocument();

  await waitFor(() =>
    expect(readBodies).toEqual([{ max_id: 12 }, { max_id: 13 }]),
  );
  releaseFirst?.();
});

test("a first load lost to the network offers Retry, which loads and marks read", async () => {
  let offline = true;
  server.use(
    readOk,
    http.get("*/api/v1/notifications", () =>
      offline ? HttpResponse.error() : HttpResponse.json([fav(12)]),
    ),
  );
  const { findByRole, findByText, container } = await arrive();

  const retry = await findByRole("button", { name: "Retry" });
  offline = false;
  await userEvent.click(retry);

  expect(await findByText("Post 12")).toBeInTheDocument();
  expect(unreadRows(container)).toEqual([expect.stringContaining("Post 12")]);
  await waitFor(() => expect(readBodies).toEqual([{ max_id: 12 }]));
});

test("refresh puts the spine on the new arrivals only, keeping the old rows' DOM", async () => {
  server.use(
    readOk,
    serve({
      first: [fav(12), fav(11), fav(10, true)],
      newer: [fav(14), fav(13)],
    }),
  );
  const { findByText, getByRole, container } = await arrive();

  const before = await findByText("Post 12");
  await userEvent.click(getByRole("button", { name: "Refresh" }));
  expect(await findByText("Post 14")).toBeInTheDocument();

  expect(unreadRows(container)).toEqual([
    expect.stringContaining("Post 14"),
    expect.stringContaining("Post 13"),
  ]);
  expect(textBefore(await findByText("Earlier"))).toContain("Post 13");
  // The row that turned read is the same element, not a rebuilt one.
  expect(container.contains(before)).toBe(true);
  expect(await findByText("Post 12")).toBe(before);
  await waitFor(() =>
    expect(readBodies).toEqual([{ max_id: 12 }, { max_id: 14 }]),
  );
  expect(await findByText("2 new notifications loaded")).toBeInTheDocument();
});

test("a refresh with nothing new clears the spines and the divider", async () => {
  server.use(readOk, serve({ first: [fav(12), fav(11, true)], newer: [] }));
  const { findByText, getByRole, queryByText, container } = await arrive();

  expect(await findByText("Earlier")).toBeInTheDocument();
  await userEvent.click(getByRole("button", { name: "Refresh" }));

  expect(await findByText("No new notifications")).toBeInTheDocument();
  expect(unreadRows(container)).toEqual([]);
  expect(queryByText("Earlier")).not.toBeInTheDocument();
  // Nothing new to mark: only the first load's request went out.
  expect(readBodies).toEqual([{ max_id: 12 }]);
});

test("arrivals another client already read get no spine and are not marked again", async () => {
  server.use(
    readOk,
    serve({ first: [fav(12, true)], newer: [fav(14, true), fav(13, true)] }),
  );
  const { findByText, getByRole, container } = await arrive();

  expect(await findByText("Post 12")).toBeInTheDocument();
  await userEvent.click(getByRole("button", { name: "Refresh" }));
  expect(await findByText("Post 14")).toBeInTheDocument();

  expect(unreadRows(container)).toEqual([]);
  await settle();
  expect(readBodies).toEqual([]);
});

// A server that keeps notifications and their seen flags as Akkoma does:
// pages of up to 40, the newest below `max_id` or above `since_id`, and a
// mark-read that sets `seen` on every notification up to `max_id`, loaded or
// not. Older-page requests below an id in `failBelow` fail.
const akkoma = (initial: { unread?: number[]; read?: number[] }) => {
  const seen = new Map<number, boolean>();
  const add = (ids: number[], flag: boolean) => {
    for (const id of ids) seen.set(id, flag);
  };
  add(initial.unread ?? [], false);
  add(initial.read ?? [], true);
  const failBelow = new Set<string>();
  const holdBelow = new Map<string, Promise<void>>();
  const handlers = [
    http.get("*/api/v1/notifications", async ({ request }) => {
      const url = new URL(request.url);
      listRequests.push(url);
      const maxId = url.searchParams.get("max_id");
      const sinceId = url.searchParams.get("since_id");
      if (maxId !== null) {
        await holdBelow.get(maxId);
        if (failBelow.has(maxId)) return HttpResponse.error();
      }
      const page = [...seen.keys()]
        .sort((a, b) => b - a)
        .filter((id) => maxId === null || id < Number(maxId))
        .filter((id) => sinceId === null || id > Number(sinceId))
        .slice(0, 40)
        .map((id) => fav(id, seen.get(id)));
      return HttpResponse.json(page);
    }),
    http.post("*/api/v1/pleroma/notifications/read", async ({ request }) => {
      const body = (await request.json()) as { max_id: number };
      readBodies.push(body);
      for (const id of seen.keys()) if (id <= body.max_id) seen.set(id, true);
      return HttpResponse.json([]);
    }),
  ];
  return { handlers, add, failBelow, holdBelow };
};

const ids = (from: number, to: number): number[] =>
  Array.from({ length: from - to + 1 }, (_, i) => from - i);

test("past a full page of unread, older pages load before the mark-read and keep their unread state", async () => {
  // 80 unread (100–21) above 20 read.
  const server_ = akkoma({ unread: ids(100, 21), read: ids(20, 1) });
  server.use(...server_.handlers);
  const { findByText, container } = await arrive();

  expect(await findByText("Post 100")).toBeInTheDocument();
  await waitFor(() => expect(readBodies).toEqual([{ max_id: 100 }]));
  // The mark-read waited until the list reached a read notification.
  expect(listRequests.map((url) => url.searchParams.get("max_id"))).toEqual([
    null,
    "61",
    "21",
  ]);
  expect(unreadRows(container)).toHaveLength(80);
  expect(textBefore(await findByText("Earlier"))).toContain("Post 21");
});

test("past the prefetch limit, the mark-read goes out and older unread rows show as read", async () => {
  const server_ = akkoma({ unread: ids(300, 1) });
  server.use(...server_.handlers);
  const { findByText, container } = await arrive();

  expect(await findByText("Post 300")).toBeInTheDocument();
  await waitFor(() => expect(readBodies).toEqual([{ max_id: 300 }]));
  // Five pages in all: the first and four more.
  expect(listRequests).toHaveLength(5);
  expect(unreadRows(container)).toHaveLength(200);

  currentSentinel().fireVisible();
  expect(await findByText("Post 101")).toBeInTheDocument();
  expect(unreadRows(container)).toHaveLength(200);
  expect(textBefore(await findByText("Earlier"))).toContain("Post 101");
});

test("when every notification is unread, all show so and the list ends without Earlier", async () => {
  const server_ = akkoma({ unread: ids(60, 1) });
  server.use(...server_.handlers);
  const { findByText, queryByText, container } = await arrive();

  expect(await findByText("You're all caught up.")).toBeInTheDocument();
  await waitFor(() => expect(readBodies).toEqual([{ max_id: 60 }]));
  expect(unreadRows(container)).toHaveLength(60);
  expect(queryByText("Earlier")).not.toBeInTheDocument();
});

test("a notification another client read on its own leaves the unread one below it marked", async () => {
  server.use(
    readOk,
    serve({ first: [fav(13), fav(12, true), fav(11), fav(10, true)] }),
  );
  const { findByText, container } = await arrive();

  const earlier = await findByText("Earlier");
  expect(unreadRows(container)).toEqual([
    expect.stringContaining("Post 13"),
    expect.stringContaining("Post 11"),
  ]);
  // One divider, after the unread run at the top.
  expect(textBefore(earlier)).toContain("Post 13");
  await waitFor(() => expect(readBodies).toEqual([{ max_id: 13 }]));
});

test("when an older page fails before the mark-read, nothing is marked until its Retry succeeds", async () => {
  const server_ = akkoma({ unread: ids(100, 21), read: ids(20, 1) });
  server_.failBelow.add("61");
  server.use(...server_.handlers);
  const { findByText, findByRole, queryByText, container } = await arrive();

  expect(
    await findByText("Couldn't load older notifications — check your network."),
  ).toBeInTheDocument();
  await settle();
  expect(readBodies).toEqual([]);
  // No second notice at the top: the row's own Retry is the way on.
  expect(
    queryByText("Couldn't mark notifications as read."),
  ).not.toBeInTheDocument();
  expect(unreadRows(container)).toHaveLength(40);

  server_.failBelow.clear();
  await userEvent.click(await findByRole("button", { name: "Retry" }));

  await waitFor(() => expect(readBodies).toEqual([{ max_id: 100 }]));
  expect(unreadRows(container)).toHaveLength(80);
  expect(textBefore(await findByText("Earlier"))).toContain("Post 21");
});

test("leaving while older pages still load marks nothing read", async () => {
  let release: (() => void) | undefined;
  const server_ = akkoma({ unread: ids(100, 21), read: ids(20, 1) });
  server_.holdBelow.set(
    "61",
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  server.use(...server_.handlers);
  const { findByText, getByRole } = await arrive();

  expect(await findByText("Post 100")).toBeInTheDocument();
  await waitFor(() => expect(listRequests).toHaveLength(2));
  await userEvent.click(getByRole("link", { name: "Leave" }));
  expect(await findByText("Elsewhere")).toBeInTheDocument();

  release?.();
  await settle();
  expect(readBodies).toEqual([]);
});

test("a full refresh page fills its gap before the mark-read, and every arrival shows as unread", async () => {
  const server_ = akkoma({ read: ids(20, 1) });
  server.use(...server_.handlers);
  const { findByText, getByRole, queryByRole, container } = await arrive();

  expect(await findByText("Post 20")).toBeInTheDocument();
  await settle();
  expect(readBodies).toEqual([]);

  // 60 arrivals: the refresh page holds 40, the other 20 fall in a gap.
  server_.add(ids(80, 21), false);
  await userEvent.click(getByRole("button", { name: "Refresh" }));

  await waitFor(() => expect(readBodies).toEqual([{ max_id: 80 }]));
  expect(
    queryByRole("button", { name: "Load missed notifications" }),
  ).not.toBeInTheDocument();
  expect(unreadRows(container)).toHaveLength(60);
  expect(textBefore(await findByText("Earlier"))).toContain("Post 21");
});

test("a refresh's mark-read succeeding while a Retry is out leaves focus where it was", async () => {
  let failFirst = true;
  let releaseRetry: (() => void) | undefined;
  const retryHeld = new Promise<void>((resolve) => {
    releaseRetry = resolve;
  });
  server.use(
    serve({ first: [fav(12), fav(11, true)], newer: [fav(13)] }),
    http.post("*/api/v1/pleroma/notifications/read", async ({ request }) => {
      readBodies.push(await request.json());
      if (failFirst) {
        failFirst = false;
        return HttpResponse.error();
      }
      if (readBodies.length === 2) await retryHeld;
      return HttpResponse.json([]);
    }),
  );
  const { findByText, queryByText, getByRole } = await arrive();

  expect(
    await findByText("Couldn't mark notifications as read."),
  ).toBeInTheDocument();
  await userEvent.click(getByRole("button", { name: "Retry" }));
  const refreshButton = getByRole("button", { name: "Refresh" });
  await userEvent.click(refreshButton);

  await waitFor(() =>
    expect(
      queryByText("Couldn't mark notifications as read."),
    ).not.toBeInTheDocument(),
  );
  expect(refreshButton).toHaveFocus();
  expect(queryByText("Marked notifications as read")).not.toBeInTheDocument();
  releaseRetry?.();
});

test("a refresh that settles after the page is gone neither scrolls nor marks read", async () => {
  let releaseRefresh: (() => void) | undefined;
  const refreshHeld = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  server.use(
    readOk,
    http.get("*/api/v1/notifications", async ({ request }) => {
      const url = new URL(request.url);
      if (url.searchParams.get("since_id") === null)
        return HttpResponse.json([fav(12, true)]);
      await refreshHeld;
      return HttpResponse.json([fav(13)]);
    }),
  );
  const { findByText, getByRole } = await arrive();

  expect(await findByText("Post 12")).toBeInTheDocument();
  await userEvent.click(getByRole("button", { name: "Refresh" }));
  await userEvent.click(getByRole("link", { name: "Leave" }));
  expect(await findByText("Elsewhere")).toBeInTheDocument();
  window.scrollTo(0, 500);

  releaseRefresh?.();
  await settle();

  expect(window.scrollY).toBe(500);
  expect(readBodies).toEqual([]);
});

test("an earlier mark-read failing after a later one succeeded shows no error", async () => {
  // Only the latest request's result counts: the later one already covered
  // everything the earlier one asked for.
  let releaseFirst: (() => void) | undefined;
  const firstHeld = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  server.use(
    serve({ first: [fav(12)], newer: [fav(13)] }),
    http.post("*/api/v1/pleroma/notifications/read", async ({ request }) => {
      readBodies.push(await request.json());
      if (readBodies.length === 1) {
        await firstHeld;
        return HttpResponse.error();
      }
      return HttpResponse.json([]);
    }),
  );
  const { findByText, getByRole, queryByText } = await arrive();

  await waitFor(() => expect(readBodies).toHaveLength(1));
  await userEvent.click(getByRole("button", { name: "Refresh" }));
  expect(await findByText("Post 13")).toBeInTheDocument();
  await waitFor(() => expect(readBodies).toHaveLength(2));
  await settle();

  releaseFirst?.();
  await settle();
  expect(
    queryByText("Couldn't mark notifications as read."),
  ).not.toBeInTheDocument();
});

test("a gap whose fill failed waits for its own Retry, not for a load further down", async () => {
  const server_ = akkoma({ read: ids(100, 1) });
  server.use(...server_.handlers);
  const { findByText, findByRole, getByRole } = await arrive();

  expect(await findByText("Post 100")).toBeInTheDocument();
  // 80 arrivals: the refresh page holds 40, the rest fall in a gap whose
  // fill fails.
  server_.add(ids(180, 101), false);
  server_.failBelow.add("141");
  await userEvent.click(getByRole("button", { name: "Refresh" }));
  expect(
    await findByText("Couldn't load older notifications — check your network."),
  ).toBeInTheDocument();
  const gapRequests = () =>
    listRequests.filter((url) => url.searchParams.get("max_id") === "141")
      .length;
  expect(gapRequests()).toBe(1);

  // The list's tail loads fine; the gap is not asked for again.
  currentSentinel().fireVisible();
  expect(await findByText("Post 21")).toBeInTheDocument();
  await settle();
  expect(gapRequests()).toBe(1);
  expect(readBodies).toEqual([]);

  server_.failBelow.clear();
  await userEvent.click(await findByRole("button", { name: "Retry" }));
  await waitFor(() => expect(readBodies).toEqual([{ max_id: 180 }]));
});

test("a page loaded by a Retry counts towards the prefetch limit", async () => {
  const server_ = akkoma({ unread: ids(500, 1) });
  server_.failBelow.add("461");
  server.use(...server_.handlers);
  const { findByText, findByRole, container } = await arrive();

  expect(
    await findByText("Couldn't load older notifications — check your network."),
  ).toBeInTheDocument();
  server_.failBelow.clear();
  await userEvent.click(await findByRole("button", { name: "Retry" }));

  await waitFor(() => expect(readBodies).toEqual([{ max_id: 500 }]));
  // Five pages in all, the retried one included.
  expect(unreadRows(container)).toHaveLength(200);
});
