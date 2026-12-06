import { describe, expect, test } from "vitest";
import type { components } from "../../api/schema";
import { appendOlder, applyRefresh, type Segment } from "./segments";

type Status = components["schemas"]["Status"];

// Only `id` matters to the merge logic under test; every other field is
// irrelevant payload the pure functions never look at.
const status = (id: string): Status => ({ id });
const idOf = (s: Status): string => s.id ?? "";
const ids = (statuses: readonly Status[]): string[] =>
  statuses.map((s) => s.id ?? "");
const segment = (...idList: string[]): Segment<Status> => ({
  items: idList.map(status),
});

describe("appendOlder", () => {
  test("extends the tail of the last segment with an older page", () => {
    const segments = [segment("s10", "s09")];
    const result = appendOlder(
      segments,
      0,
      [status("s08"), status("s07")],
      idOf,
    );
    expect(result).toHaveLength(1);
    expect(ids(result[0]?.items ?? [])).toEqual(["s10", "s09", "s08", "s07"]);
  });

  test("dedupes a page that repeats statuses already in the target segment", () => {
    const segments = [segment("s10", "s09")];
    // A retried fetch could hand back an already-known status alongside new
    // ones; only the new ones should be appended.
    const result = appendOlder(
      segments,
      0,
      [status("s09"), status("s08")],
      idOf,
    );
    expect(ids(result[0]?.items ?? [])).toEqual(["s10", "s09", "s08"]);
  });

  test("an empty page is a no-op", () => {
    const segments = [segment("s10", "s09")];
    const result = appendOlder(segments, 0, [], idOf);
    expect(result).toEqual(segments);
  });

  test("an out-of-range segment index is a no-op", () => {
    const result = appendOlder([], 0, [status("s01")], idOf);
    expect(result).toEqual([]);
  });

  test("merges with the following segment once the page reaches it (gap fill)", () => {
    // Two segments with a gap between s07 and s05: filling the gap walks
    // from s07 down and discovers s05 already belongs to the next segment.
    const segments = [segment("s10", "s09", "s07"), segment("s05", "s04")];
    const result = appendOlder(
      segments,
      0,
      [status("s06"), status("s05")],
      idOf,
    );
    expect(result).toHaveLength(1);
    expect(ids(result[0]?.items ?? [])).toEqual([
      "s10",
      "s09",
      "s07",
      "s06",
      "s05",
      "s04",
    ]);
  });

  test("a fully-overlapping page collapses without duplicating the next segment", () => {
    // The entire page turns out to already be the next segment's content —
    // there was never a real gap.
    const segments = [segment("s10", "s09"), segment("s07", "s06")];
    const result = appendOlder(
      segments,
      0,
      [status("s07"), status("s06")],
      idOf,
    );
    expect(result).toHaveLength(1);
    expect(ids(result[0]?.items ?? [])).toEqual(["s10", "s09", "s07", "s06"]);
  });

  test("keeps the part of the page that extends past the next segment's tail", () => {
    // The gap-fill page overshoots: it reaches the next segment AND carries
    // older statuses beyond its tail (routine when the next segment is
    // short, e.g. a small initial load). Pre-fix, everything after the
    // first overlap was silently dropped and had to be re-fetched.
    const segments = [segment("s10", "s09"), segment("s05", "s04")];
    const result = appendOlder(
      segments,
      0,
      [
        status("s08"),
        status("s07"),
        status("s06"),
        status("s05"),
        status("s04"),
        status("s03"),
        status("s02"),
      ],
      idOf,
    );
    expect(result).toHaveLength(1);
    expect(ids(result[0]?.items ?? [])).toEqual([
      "s10",
      "s09",
      "s08",
      "s07",
      "s06",
      "s05",
      "s04",
      "s03",
      "s02",
    ]);
  });

  test("one page spanning several small segments merges them all without duplicates", () => {
    const segments = [
      segment("s10", "s09"),
      segment("s06", "s05"),
      segment("s03", "s02"),
    ];
    const result = appendOlder(
      segments,
      0,
      [
        status("s08"),
        status("s07"),
        status("s06"),
        status("s05"),
        status("s04"),
        status("s03"),
        status("s02"),
        status("s01"),
      ],
      idOf,
    );
    expect(result).toHaveLength(1);
    expect(ids(result[0]?.items ?? [])).toEqual([
      "s10",
      "s09",
      "s08",
      "s07",
      "s06",
      "s05",
      "s04",
      "s03",
      "s02",
      "s01",
    ]);
  });

  test("closing one gap among several leaves the other segments untouched", () => {
    const segments = [
      segment("s30", "s29"),
      segment("s20", "s19"),
      segment("s10", "s09"),
    ];
    const result = appendOlder(
      segments,
      1,
      [status("s11"), status("s10")],
      idOf,
    );
    expect(result).toHaveLength(2);
    expect(ids(result[0]?.items ?? [])).toEqual(["s30", "s29"]);
    expect(ids(result[1]?.items ?? [])).toEqual([
      "s20",
      "s19",
      "s11",
      "s10",
      "s09",
    ]);
  });
});

describe("applyRefresh", () => {
  test("first load into an empty store adopts the page as the sole segment", () => {
    const result = applyRefresh(
      [],
      [status("s10"), status("s09")],
      false,
      idOf,
    );
    expect(result).toHaveLength(1);
    expect(ids(result[0]?.items ?? [])).toEqual(["s10", "s09"]);
  });

  test("an empty page is a no-op", () => {
    const segments = [segment("s10", "s09")];
    expect(applyRefresh(segments, [], false, idOf)).toEqual(segments);
    expect(applyRefresh(segments, [], true, idOf)).toEqual(segments);
  });

  test("a contiguous page (mayHaveGap=false) merges into the head segment", () => {
    const segments = [segment("s10", "s09")];
    const result = applyRefresh(
      segments,
      [status("s12"), status("s11")],
      false,
      idOf,
    );
    expect(result).toHaveLength(1);
    expect(ids(result[0]?.items ?? [])).toEqual(["s12", "s11", "s10", "s09"]);
  });

  test("dedupes a contiguous page that repeats a status already at the head", () => {
    const segments = [segment("s10", "s09")];
    const result = applyRefresh(
      segments,
      [status("s11"), status("s10")],
      false,
      idOf,
    );
    expect(ids(result[0]?.items ?? [])).toEqual(["s11", "s10", "s09"]);
  });

  test("a full page (mayHaveGap=true) is pushed as a new head, not merged", () => {
    const segments = [segment("s10", "s09")];
    const result = applyRefresh(
      segments,
      [status("s14"), status("s13"), status("s12"), status("s11")],
      true,
      idOf,
    );
    expect(result).toHaveLength(2);
    expect(ids(result[0]?.items ?? [])).toEqual(["s14", "s13", "s12", "s11"]);
    expect(ids(result[1]?.items ?? [])).toEqual(["s10", "s09"]);
  });

  test("a gap opened by a full-page refresh self-heals once appendOlder proves contiguity", () => {
    const original = [segment("s10", "s09")];
    // Refresh returns a full page: length alone can't rule out a gap, so it
    // is pushed as its own segment above the old head.
    const afterRefresh = applyRefresh(
      original,
      [status("s14"), status("s13"), status("s12"), status("s11")],
      true,
      idOf,
    );
    expect(afterRefresh).toHaveLength(2);

    // Filling "the gap" walks older from the new head and immediately meets
    // the old head's newest status: there was no gap after all, and the
    // store ends up identical to a direct contiguous merge.
    const healed = appendOlder(afterRefresh, 0, [status("s10")], idOf);
    expect(healed).toHaveLength(1);
    expect(ids(healed[0]?.items ?? [])).toEqual([
      "s14",
      "s13",
      "s12",
      "s11",
      "s10",
      "s09",
    ]);
  });
});

// The functions look at an item only through `idOf`; any item shape behaves
// the same. A minimal non-Status type pins that down.
describe("with an item type other than Status", () => {
  type Item = { id: string; n: number };
  const item = (id: string): Item => ({ id, n: Number(id.slice(1)) });
  const itemSegment = (...idList: string[]): Segment<Item> => ({
    items: idList.map(item),
  });
  const itemId = (i: Item): string => i.id;
  const itemIds = (items: readonly Item[]): string[] => items.map(itemId);

  test("dedupes a page that repeats items already in the target segment", () => {
    const result = appendOlder(
      [itemSegment("i10", "i09")],
      0,
      [item("i09"), item("i08")],
      itemId,
    );
    expect(itemIds(result[0]?.items ?? [])).toEqual(["i10", "i09", "i08"]);
  });

  test("cascades one page through several segments", () => {
    const result = appendOlder(
      [
        itemSegment("i10", "i09"),
        itemSegment("i06", "i05"),
        itemSegment("i03"),
      ],
      0,
      [
        item("i08"),
        item("i07"),
        item("i06"),
        item("i05"),
        item("i04"),
        item("i03"),
      ],
      itemId,
    );
    expect(result).toHaveLength(1);
    expect(itemIds(result[0]?.items ?? [])).toEqual([
      "i10",
      "i09",
      "i08",
      "i07",
      "i06",
      "i05",
      "i04",
      "i03",
    ]);
  });

  test("a full refresh page opens a gap above the old head", () => {
    const result = applyRefresh(
      [itemSegment("i10", "i09")],
      [item("i14"), item("i13")],
      true,
      itemId,
    );
    expect(result).toHaveLength(2);
    expect(itemIds(result[0]?.items ?? [])).toEqual(["i14", "i13"]);
    expect(itemIds(result[1]?.items ?? [])).toEqual(["i10", "i09"]);
  });
});
