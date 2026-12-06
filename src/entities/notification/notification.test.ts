import { describe, expect, test } from "vitest";
import {
  parseNotification,
  parseNotifications,
  type RawNotification,
} from "./notification";

const alice = { id: "a1", acct: "alice", display_name: "Alice" };
const post = { id: "s1", content: "<p>hi</p>" };

// Fields beyond the generated type (`emoji`, `emoji_url`, `target`, an
// `update` type) are what the wire actually carries; the fixtures reach them
// through a plain object, as JSON parsing would.
const raw = (fields: Record<string, unknown>): RawNotification => {
  const value: RawNotification = {
    id: "10",
    created_at: "2026-12-06T00:00:00.000Z",
    pleroma: { is_seen: false },
    account: alice,
  };
  return Object.assign(value, fields);
};

describe("parseNotification: known types", () => {
  test("mention", () => {
    expect(parseNotification(raw({ type: "mention", status: post }))).toEqual({
      kind: "mention",
      id: "10",
      seen: false,
      createdAt: "2026-12-06T00:00:00.000Z",
      account: alice,
      status: post,
    });
  });

  test.each(["favourite", "reblog", "poll"])("%s", (type) => {
    expect(parseNotification(raw({ type, status: post }))).toMatchObject({
      kind: "status",
      type,
      account: alice,
      status: post,
    });
  });

  test("update, which the generated enum lacks, gets the status row", () => {
    expect(
      parseNotification(raw({ type: "update", status: post })),
    ).toMatchObject({ kind: "status", type: "update", status: post });
  });

  test.each(["follow", "follow_request"])("%s", (type) => {
    expect(parseNotification(raw({ type }))).toMatchObject({
      kind: "follow",
      type,
      account: alice,
    });
  });

  test("a Unicode reaction has no emoji URL", () => {
    expect(
      parseNotification(
        raw({
          type: "pleroma:emoji_reaction",
          status: post,
          emoji: "👍",
          emoji_url: null,
        }),
      ),
    ).toMatchObject({ kind: "reaction", emoji: "👍", emojiUrl: null });
  });

  test("a custom-emoji reaction keeps its URL", () => {
    expect(
      parseNotification(
        raw({
          type: "pleroma:emoji_reaction",
          status: post,
          emoji: ":blob:",
          emoji_url: "https://example.test/blob.png",
        }),
      ),
    ).toMatchObject({
      kind: "reaction",
      emoji: ":blob:",
      emojiUrl: "https://example.test/blob.png",
    });
  });

  test("move carries its target account", () => {
    const target = { id: "a2", acct: "alice@new.example" };
    expect(parseNotification(raw({ type: "move", target }))).toMatchObject({
      kind: "move",
      account: alice,
      target,
    });
  });
});

describe("parseNotification: types the code does not know", () => {
  test.each(["pleroma:report", "something_new"])("%s becomes other", (type) => {
    expect(parseNotification(raw({ type, status: post }))).toMatchObject({
      kind: "other",
      type,
      account: alice,
      status: post,
    });
  });

  test("a missing type becomes other with type unknown", () => {
    expect(parseNotification(raw({}))).toMatchObject({
      kind: "other",
      type: "unknown",
      status: null,
    });
  });
});

describe("parseNotification: missing fields", () => {
  test("a favourite without a status becomes other", () => {
    expect(parseNotification(raw({ type: "favourite" }))).toMatchObject({
      kind: "other",
      type: "favourite",
      status: null,
    });
  });

  test("a reaction without an emoji becomes other", () => {
    expect(
      parseNotification(raw({ type: "pleroma:emoji_reaction", status: post })),
    ).toMatchObject({ kind: "other", type: "pleroma:emoji_reaction" });
  });

  test("a move without a target becomes other", () => {
    expect(parseNotification(raw({ type: "move" }))).toMatchObject({
      kind: "other",
      type: "move",
    });
  });

  test("a follow without an account becomes other with a null account", () => {
    expect(
      parseNotification(raw({ type: "follow", account: undefined })),
    ).toMatchObject({ kind: "other", type: "follow", account: null });
  });

  test("a missing created_at becomes an empty timestamp", () => {
    expect(
      parseNotification(raw({ type: "follow", created_at: undefined })),
    ).toMatchObject({ createdAt: "" });
  });

  test("a missing id drops the element", () => {
    expect(
      parseNotification(raw({ type: "follow", id: undefined })),
    ).toBeNull();
  });

  test("a missing pleroma block counts as unread", () => {
    expect(
      parseNotification(raw({ type: "follow", pleroma: undefined })),
    ).toMatchObject({ seen: false });
  });

  test("is_seen true is the only way to seen", () => {
    expect(
      parseNotification(raw({ type: "follow", pleroma: { is_seen: true } })),
    ).toMatchObject({ seen: true });
  });
});

test("parseNotifications drops id-less elements and keeps the order", () => {
  const parsed = parseNotifications([
    raw({ id: "12", type: "follow" }),
    raw({ id: undefined, type: "follow" }),
    raw({ id: "11", type: "follow" }),
  ]);
  expect(parsed.map((n) => n.id)).toEqual(["12", "11"]);
});
