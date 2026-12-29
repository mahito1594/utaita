import type { IdOf, Segment } from "./segments";

// Maps each non-last segment's tail-item id to that segment's index, so the
// page can render a gap marker right after the matching row in a single flat
// list instead of giving each segment its own `<For>` (which would recreate
// every row's DOM whenever `appendOlder` replaces the segment object,
// destroying the browser's scroll-anchor candidates —
// docs/architecture/data-fetching.md). The last segment has no gap below it —
// that boundary is the sentinel, not a marker.
export const gapBoundariesByTailId = <T>(
  segments: readonly Segment<T>[],
  idOf: IdOf<T>,
): ReadonlyMap<string, number> => {
  const map = new Map<string, number>();
  segments.forEach((segment, i) => {
    if (i === segments.length - 1) return;
    const tail = segment.items.at(-1);
    const tailId = tail === undefined ? "" : idOf(tail);
    if (tailId !== "") map.set(tailId, i);
  });
  return map;
};
