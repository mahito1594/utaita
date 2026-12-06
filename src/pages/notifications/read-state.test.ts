import { describe, expect, test } from "vitest";
import {
  clearedAfterRefresh,
  dividerAfterId,
  isUnread,
  PREFETCH_PAGE_LIMIT,
  readPlan,
} from "./read-state";

const unread = (id: string) => ({ id, seen: false });
const read = (id: string) => ({ id, seen: true });

describe("isUnread", () => {
  test("follows the flag the row was loaded with", () => {
    expect(isUnread(unread("12"), null)).toBe(true);
    expect(isUnread(read("12"), null)).toBe(false);
  });

  test("a row a Refresh cleared is read", () => {
    expect(isUnread(unread("12"), 12)).toBe(false);
    expect(isUnread(unread("13"), 12)).toBe(true);
  });

  test("ids compare as numbers, not as strings", () => {
    expect(isUnread(unread("100"), 99)).toBe(true);
  });
});

describe("clearedAfterRefresh", () => {
  test("clears up to the head the Refresh started from", () => {
    expect(clearedAfterRefresh(null, "10")).toBe(10);
    expect(clearedAfterRefresh(8, "10")).toBe(10);
  });

  test("never moves backwards", () => {
    expect(clearedAfterRefresh(20, "10")).toBe(20);
  });
});

describe("readPlan", () => {
  const plan = (
    segments: { id: string; seen: boolean }[][],
    opts: {
      exhausted?: boolean;
      markedThrough?: number | null;
      prefetchedPages?: number;
    } = {},
  ) =>
    readPlan({
      segments: segments.map((items) => ({ items })),
      exhausted: opts.exhausted ?? false,
      markedThrough: opts.markedThrough ?? null,
      prefetchedPages: opts.prefetchedPages ?? 0,
    });

  test("marks through the head once a seen notification is loaded", () => {
    expect(plan([[unread("12"), unread("11"), read("10")]])).toEqual({
      kind: "mark",
      maxId: 12,
    });
  });

  test("loads older first while everything loaded is unread", () => {
    expect(plan([[unread("12"), unread("11")]])).toEqual({ kind: "loadOlder" });
  });

  test("marks when the list has ended", () => {
    expect(plan([[unread("12"), unread("11")]], { exhausted: true })).toEqual({
      kind: "mark",
      maxId: 12,
    });
  });

  test("an ended tail behind a gap is not the end of the head segment", () => {
    expect(
      plan([[unread("30"), unread("29")], [read("12")]], { exhausted: true }),
    ).toEqual({ kind: "loadOlder" });
  });

  test("marks once the head segment reaches what was already marked", () => {
    expect(
      plan([[unread("14"), unread("13"), unread("12")]], { markedThrough: 12 }),
    ).toEqual({ kind: "mark", maxId: 14 });
  });

  test("marks anyway once the prefetch limit is reached", () => {
    expect(
      plan([[unread("12"), unread("11")]], {
        prefetchedPages: PREFETCH_PAGE_LIMIT,
      }),
    ).toEqual({ kind: "mark", maxId: 12 });
  });

  test("nothing to do when nothing loaded is unread", () => {
    expect(plan([[read("12"), read("11")]])).toEqual({ kind: "none" });
  });

  test("nothing to do when every unread row is already marked", () => {
    expect(plan([[unread("12"), unread("11")]], { markedThrough: 12 })).toEqual(
      { kind: "none" },
    );
  });

  test("nothing to do on an empty list", () => {
    expect(plan([])).toEqual({ kind: "none" });
  });

  test("ids compare as numbers, not as strings", () => {
    expect(
      plan([[unread("100"), unread("99")]], { markedThrough: 99 }),
    ).toEqual({ kind: "mark", maxId: 100 });
  });
});

describe("dividerAfterId", () => {
  test("after the run of unread rows at the top", () => {
    expect(dividerAfterId([unread("12"), unread("11"), read("10")], null)).toBe(
      "11",
    );
  });

  test("only after the top run when unread rows recur further down", () => {
    expect(
      dividerAfterId(
        [unread("13"), read("12"), unread("11"), read("10")],
        null,
      ),
    ).toBe("13");
  });

  test("null when the top row is read", () => {
    expect(dividerAfterId([read("12"), unread("11")], null)).toBeNull();
  });

  test("null when every row is unread", () => {
    expect(dividerAfterId([unread("12"), unread("11")], null)).toBeNull();
  });

  test("rows a Refresh cleared count as read", () => {
    expect(dividerAfterId([unread("14"), unread("12"), unread("11")], 12)).toBe(
      "14",
    );
  });
});
