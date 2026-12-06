// @vitest-environment happy-dom
// What survives leaving the notifications for a post or a profile and coming
// Back: the same rows with the same spines, and no request — neither the list
// nor the mark-read — sent again. The scroll position itself cannot be
// measured without layout; keeping the same elements on screen is what lets
// the browser restore it, and that is checked by hand.
import { memoryHistory, useParams } from "@solidjs/router";
import { cleanup } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import type { ParentProps } from "solid-js";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { Retention } from "../../entities/retention/retention";
import { renderRoutes } from "../../test/router";
import { NotificationsPage } from "./NotificationsPage";

// happy-dom's IntersectionObserver never calls back (src/ui/Sentinel.tsx);
// nothing here scrolls, so an inert stand-in is enough.
class InertIntersectionObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

const notifications = [
  {
    id: "12",
    type: "favourite",
    created_at: "2026-12-06T00:00:00.000Z",
    pleroma: { is_seen: false },
    account: { id: "a1", acct: "alice", display_name: "Alice" },
    status: { id: "s12", content: "<p>Liked post</p>" },
  },
  {
    id: "11",
    type: "follow",
    created_at: "2026-12-06T00:00:00.000Z",
    pleroma: { is_seen: false },
    account: { id: "a2", acct: "bob", display_name: "Bob" },
  },
  {
    id: "10",
    type: "follow",
    created_at: "2026-12-06T00:00:00.000Z",
    pleroma: { is_seen: true },
    account: { id: "a3", acct: "carol", display_name: "Carol" },
  },
];

let listRequests = 0;
let readRequests = 0;
let readFails = false;

const server = setupServer(
  http.get("*/api/v1/notifications", () => {
    listRequests += 1;
    return HttpResponse.json(notifications);
  }),
  http.post("*/api/v1/pleroma/notifications/read", () => {
    readRequests += 1;
    return readFails ? HttpResponse.error() : HttpResponse.json([]);
  }),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
  vi.stubGlobal("IntersectionObserver", InertIntersectionObserver);
});
afterEach(() => {
  cleanup();
  listRequests = 0;
  readRequests = 0;
  readFails = false;
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});

// The bell stands in for the header's: a push onto /notifications.
const Chrome = (props: ParentProps) => (
  <>
    <a href="/notifications">Bell</a>
    {props.children}
  </>
);

const ThreadStub = () => {
  const params = useParams<{ id: string }>();
  return <p>Thread {params.id}</p>;
};
const ProfileStub = () => {
  const params = useParams<{ acct: string }>();
  return <p>Profile {params.acct}</p>;
};

// Mirrors App.tsx: retention wraps the notifications and the detail routes.
const renderApp = (history = memoryHistory()) => {
  const RetainingRoutes = (props: ParentProps) => (
    <Retention signedIn={true}>{props.children}</Retention>
  );
  return renderRoutes(
    [
      {
        component: RetainingRoutes,
        children: [
          { path: "/", component: () => <p>Home</p> },
          { path: "/notifications", component: NotificationsPage },
          { path: "/statuses/:id", component: ThreadStub },
          { path: "/accounts/:acct", component: ProfileStub },
        ],
      },
    ],
    { history, root: Chrome },
  );
};

const unreadRows = (container: HTMLElement): string[] =>
  [...container.querySelectorAll("[data-unread]")].map(
    (row) => row.textContent ?? "",
  );

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

const openNotifications = async (history = memoryHistory()) => {
  const rendered = renderApp(history);
  await userEvent.click(await rendered.findByRole("link", { name: "Bell" }));
  expect(await rendered.findByText("Liked post")).toBeInTheDocument();
  await settle();
  expect(listRequests).toBe(1);
  expect(readRequests).toBe(1);
  return rendered;
};

test("Back from a post shows the same rows marked the same way, without any request", async () => {
  const history = memoryHistory();
  const { findByText, container } = await openNotifications(history);
  const before = unreadRows(container);
  expect(before).toHaveLength(2);

  await userEvent.click(await findByText("Liked post"));
  expect(await findByText("Thread s12")).toBeInTheDocument();
  history.back();

  expect(await findByText("Liked post")).toBeInTheDocument();
  expect(unreadRows(container)).toEqual(before);
  await settle();
  expect(listRequests).toBe(1);
  expect(readRequests).toBe(1);
});

test("Back from a profile shows the same rows marked the same way, without any request", async () => {
  const history = memoryHistory();
  const { findByText, findByRole, container } =
    await openNotifications(history);
  const before = unreadRows(container);

  await userEvent.click(await findByRole("link", { name: /Bob/ }));
  expect(await findByText("Profile bob")).toBeInTheDocument();
  history.back();

  expect(await findByText("Liked post")).toBeInTheDocument();
  expect(unreadRows(container)).toEqual(before);
  await settle();
  expect(listRequests).toBe(1);
  expect(readRequests).toBe(1);
});

test("opening the page again from the bell fetches and marks read again", async () => {
  const { findByText, findByRole } = await openNotifications();

  await userEvent.click(await findByRole("link", { name: /Bob/ }));
  expect(await findByText("Profile bob")).toBeInTheDocument();
  await userEvent.click(await findByRole("link", { name: "Bell" }));

  expect(await findByText("Liked post")).toBeInTheDocument();
  await settle();
  expect(listRequests).toBe(2);
  expect(readRequests).toBe(2);
});

test("a Refresh after Back does not mark again what the visit already marked", async () => {
  const history = memoryHistory();
  const { findByText, getByRole } = await openNotifications(history);

  await userEvent.click(await findByText("Liked post"));
  expect(await findByText("Thread s12")).toBeInTheDocument();
  history.back();
  expect(await findByText("Liked post")).toBeInTheDocument();

  // The server has nothing new: the restored rows are all there is.
  await userEvent.click(getByRole("button", { name: "Refresh" }));
  expect(await findByText("No new notifications")).toBeInTheDocument();
  await settle();
  expect(listRequests).toBe(2);
  expect(readRequests).toBe(1);
});

test("a mark-read that failed before Back is sent again by a Refresh", async () => {
  readFails = true;
  const history = memoryHistory();
  const { findByText, getByRole } = await openNotifications(history);
  expect(
    await findByText("Couldn't mark notifications as read."),
  ).toBeInTheDocument();

  await userEvent.click(await findByText("Liked post"));
  expect(await findByText("Thread s12")).toBeInTheDocument();
  history.back();
  expect(await findByText("Liked post")).toBeInTheDocument();

  readFails = false;
  await userEvent.click(getByRole("button", { name: "Refresh" }));
  expect(await findByText("No new notifications")).toBeInTheDocument();
  await settle();
  expect(readRequests).toBe(2);
});
