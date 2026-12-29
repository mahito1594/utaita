// @vitest-environment happy-dom
// Where focus is after a navigation (docs/adr/0018-focus-on-navigation.md):
// the real App composition, as the rule spans every page; only HTTP is
// simulated via MSW (ADR-0009).
import { query } from "@solidjs/router";
import { cleanup, render, waitFor } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { delay, HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import type { Status } from "../entities/status/types";
import type { Account } from "../pages/profile/profile-api";
import { signIn } from "../test/sign-in";
import App from "./App";

const account = (id: string, acct: string, name: string): Account => ({
  id,
  acct,
  display_name: name,
  statuses_count: 1,
  following_count: 1,
  followers_count: 1,
});
const alice = account("900000000000000001", "alice", "Alice Example");
const bob = account("900000000000000002", "bob", "Bob Example");

const POST = "110000000000000001";
const REPLY = "110000000000000002";
const post: Status = {
  id: POST,
  content: "<p>The post</p>",
  created_at: "2026-08-01T12:01:00.000Z",
  account: alice,
  favourites_count: 1,
  reblogs_count: 1,
};
const reply: Status = {
  id: REPLY,
  content: "<p>The reply</p>",
  created_at: "2026-08-01T12:02:00.000Z",
  in_reply_to_id: POST,
  account: bob,
};

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  cleanup();
  query.clear();
  window.history.replaceState(null, "", "/");
});
afterAll(() => server.close());

const open = (path: string) => {
  // Answers arrive late enough for the router to hold the navigation.
  const answer = async (body: object) => {
    await delay(5);
    return HttpResponse.json(body);
  };
  server.use(
    http.get("*/api/v1/timelines/*", () => answer([post])),
    http.get("*/api/v1/notifications", () => answer([])),
    http.get<{ id: string }>("*/api/v1/statuses/:id/context", ({ params }) =>
      answer(
        params.id === POST
          ? { ancestors: [], descendants: [reply] }
          : { ancestors: [post], descendants: [] },
      ),
    ),
    http.get("*/api/v1/statuses/:id/:list", () => answer([bob])),
    http.get<{ id: string }>("*/api/v1/statuses/:id", ({ params }) =>
      answer(params.id === POST ? post : reply),
    ),
    http.get("*/api/v1/accounts/:id/statuses", () => answer([])),
    http.get("*/api/v1/accounts/:id/:list", () => answer([bob])),
    http.get<{ id: string }>("*/api/v1/accounts/:id", ({ params }) =>
      answer(params.id === "bob" ? bob : alice),
    ),
  );
  window.history.replaceState(null, "", path);
  return { user: userEvent.setup(), view: render(() => <App />) };
};
type Opened = ReturnType<typeof open>;

/** Activates a link by keyboard and hands the link back. */
const follow = async ({ user, view }: Opened, name: string | RegExp) => {
  const [link] = await view.findAllByRole("link", { name });
  if (link === undefined) throw new Error("no such link");
  link.focus();
  await user.keyboard("{Enter}");
  return link;
};

const arriveAt = (path: string) =>
  waitFor(() => expect(window.location.pathname).toBe(path));

// Past every answer and the effects that follow, for the cases where nothing
// is supposed to happen.
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

const heading = (view: Opened["view"], name: string | RegExp) =>
  view.getByRole("heading", { level: 2, name });

test("a card's author link lands on the account's name", async () => {
  await signIn(server);
  const opened = open("/");
  await follow(opened, "Alice Example");
  await waitFor(() =>
    expect(heading(opened.view, "Alice Example")).toHaveFocus(),
  );
});

test("a link from one profile to another lands on the new account's name", async () => {
  const opened = open("/accounts/alice/following");
  await follow(opened, /Bob Example/);
  await waitFor(() =>
    expect(heading(opened.view, "Bob Example")).toHaveFocus(),
  );
});

test("a count under a post lands on the list's heading", async () => {
  const opened = open(`/statuses/${POST}`);
  await follow(opened, /1 favourite/i);
  await waitFor(() => expect(heading(opened.view, /^Post/)).toHaveFocus());
});

test("the bell lands on the notifications heading, not on the bell", async () => {
  await signIn(server);
  const opened = open("/");
  await follow(opened, "Notifications");
  await waitFor(() =>
    expect(heading(opened.view, "Notifications")).toHaveFocus(),
  );
});

test("a link to a timeline lands on its tab", async () => {
  await signIn(server);
  const opened = open("/accounts/alice");
  await opened.view.findByRole("heading", { level: 2 });
  await follow(opened, "utaita");
  await waitFor(() =>
    expect(opened.view.getByRole("link", { name: "Home" })).toHaveFocus(),
  );
});

test("the app name on another timeline lands on the Home tab", async () => {
  await signIn(server);
  const opened = open("/local");
  await opened.view.findByRole("navigation");
  await follow(opened, "utaita");
  await waitFor(() =>
    expect(opened.view.getByRole("link", { name: "Home" })).toHaveFocus(),
  );
});

test("a link that goes with the tab it stood in lands on the account's name", async () => {
  const opened = open("/accounts/alice/with_replies");
  server.use(
    http.get("*/api/v1/accounts/:id/statuses", () => HttpResponse.json([post])),
  );
  const link = await follow(opened, "Alice Example");
  await arriveAt("/accounts/alice");
  await waitFor(() =>
    expect(heading(opened.view, "Alice Example")).toHaveFocus(),
  );
  expect(link).not.toBeInTheDocument();
});

test("a card's permalink lands on the opened post", async () => {
  await signIn(server);
  const opened = open("/");
  await follow(opened, /^Conversation/);
  await waitFor(() => {
    expect(document.activeElement).toHaveAttribute("aria-current", "true");
    expect(document.activeElement).toHaveTextContent("The post");
  });
});

test("another post in the conversation lands on that post, without a stop at the heading", async () => {
  const opened = open(`/statuses/${POST}`);
  await opened.view.findByText("The reply");
  const stops: EventTarget[] = [];
  // The opened post draws no permalink to itself, so this is the reply's.
  opened.view.getByRole("link", { name: /^Conversation/ }).focus();
  document.addEventListener("focusin", (e) => {
    if (e.target !== null) stops.push(e.target);
  });
  await opened.user.keyboard("{Enter}");
  await arriveAt(`/statuses/${REPLY}`);
  await waitFor(() =>
    expect(document.activeElement).toHaveTextContent("The reply"),
  );
  await settle();
  expect(document.activeElement).toHaveAttribute("aria-current", "true");
  expect(stops).toEqual([document.activeElement]);
});

test("a post that fails to load lands on the page's heading", async () => {
  await signIn(server);
  const opened = open("/");
  server.use(
    http.get("*/api/v1/statuses/:id", () =>
      HttpResponse.json({ error: "Record not found" }, { status: 404 }),
    ),
  );
  await follow(opened, /^Conversation/);
  await waitFor(() =>
    expect(heading(opened.view, "Conversation")).toHaveFocus(),
  );
});

test("a page without a heading lands on the main region, focusable only meanwhile", async () => {
  const opened = open("/accounts/alice");
  await opened.view.findByRole("heading", { level: 2 });
  await follow(opened, "utaita");
  const main = opened.view.getByRole("main");
  await waitFor(() => expect(main).toHaveFocus());
  await opened.user.tab();
  expect(main).not.toHaveAttribute("tabindex");
});

test.each([
  ["a timeline tab", "/", "Local", "/local", true],
  ["a profile tab", "/accounts/alice", "Media", "/accounts/alice/media", false],
  [
    "a follow count",
    "/accounts/alice",
    /1 followers/,
    "/accounts/alice/followers",
    false,
  ],
  [
    "a tab under a post",
    `/statuses/${POST}/favourited_by`,
    /^Boosts/,
    `/statuses/${POST}/reblogged_by`,
    false,
  ],
] as const)("%s keeps focus", async (_, from, name, to, signedIn) => {
  if (signedIn) await signIn(server);
  const opened = open(from);
  await opened.view.findByRole("navigation");
  const link = await follow(opened, name);
  await arriveAt(to);
  await settle();
  expect(link).toHaveFocus();
});

test("Back does not move focus", async () => {
  await signIn(server);
  const opened = open("/");
  await follow(opened, "Notifications");
  await waitFor(() =>
    expect(heading(opened.view, "Notifications")).toHaveFocus(),
  );
  const bell = opened.view.getByRole("link", { name: "Notifications" });
  bell.focus();
  window.history.back();
  await arriveAt("/");
  await opened.view.findByText("The post");
  await settle();
  expect(bell).toHaveFocus();
});

test("the first load does not move focus", async () => {
  const opened = open("/accounts/alice");
  await opened.view.findByRole("heading", { level: 2 });
  await settle();
  expect(document.body).toHaveFocus();
});
