// The store is a list of segments, newest segment first, each holding a
// contiguous run of items (also newest-first). A boundary between two
// segments *is* the gap — there is no separate gap type to keep in sync
// (docs/architecture/data-fetching.md).
//
// Generic over the item type: these functions look at an item only through
// `idOf` (id equality), never at what it means. `idOf` returning "" marks an
// item without an id.
export type Segment<T> = {
  readonly items: readonly T[];
};

export type IdOf<T> = (item: T) => string;

const dedupeAgainst = <T>(
  page: readonly T[],
  known: ReadonlySet<string>,
  idOf: IdOf<T>,
): T[] => page.filter((item) => !known.has(idOf(item)));

const replaceAt = <T>(
  segments: readonly Segment<T>[],
  i: number,
  segment: Segment<T>,
): Segment<T>[] => [...segments.slice(0, i), segment, ...segments.slice(i + 1)];

/**
 * Extends segment `i`'s tail with an older page (fetched via that segment's
 * last item as `max_id`). If the page's IDs reach into the following
 * segment, the two segments merge into one — this is how a gap closes,
 * whether the caller is walking infinite-scroll pages (no following segment
 * yet) or filling a known gap (a following segment already exists). A page
 * can also outrun the segment it merges into (a short following segment from
 * an early load, or one 40-item page spanning several small segments): the
 * leftover keeps cascading into each following segment until it no longer
 * overlaps, so no fetched item is dropped and no deeper segment ends up
 * duplicated in the merged run.
 */
export const appendOlder = <T>(
  segments: readonly Segment<T>[],
  i: number,
  page: readonly T[],
  idOf: IdOf<T>,
): Segment<T>[] => {
  if (page.length === 0) return [...segments];
  const target = segments[i];
  if (target === undefined) return [...segments];

  const merged = [...target.items];
  let fresh = dedupeAgainst(page, new Set(target.items.map(idOf)), idOf);
  // Index of the first following segment the (remaining) page does not
  // reach into; everything in segments[i+1 .. j-1] collapses into `merged`.
  let j = i + 1;
  while (j < segments.length) {
    const next = segments[j];
    if (next === undefined) break;
    const nextIds = new Set(next.items.map(idOf));
    const overlapIndex = fresh.findIndex((item) => nextIds.has(idOf(item)));
    if (overlapIndex === -1) break;
    // The page reached items already present in this segment: the runs
    // are one continuous whole, so the boundary (the gap) disappears. What
    // remains of the page past this segment's own items cascades into
    // the next boundary check.
    merged.push(...fresh.slice(0, overlapIndex), ...next.items);
    fresh = fresh
      .slice(overlapIndex)
      .filter((item) => !nextIds.has(idOf(item)));
    j += 1;
  }
  merged.push(...fresh);
  return [...segments.slice(0, i), { items: merged }, ...segments.slice(j)];
};

/**
 * Applies a forward (`since_id`) page to the head of the store. `mayHaveGap`
 * is the caller's verdict from the page size (a full page leaves it unknown
 * whether more items exist beyond it): when false, the page is known
 * contiguous with the current head and merges into it; when true, the page
 * becomes a new head segment with an unresolved gap below it, to be closed
 * later by `appendOlder`. An empty store just adopts the page as its first
 * segment (this also covers the initial, param-less load).
 */
export const applyRefresh = <T>(
  segments: readonly Segment<T>[],
  page: readonly T[],
  mayHaveGap: boolean,
  idOf: IdOf<T>,
): Segment<T>[] => {
  if (page.length === 0) return [...segments];

  const head = segments[0];
  if (head === undefined) return [{ items: [...page] }];

  if (mayHaveGap) return [{ items: [...page] }, ...segments];

  const known = new Set(head.items.map(idOf));
  const fresh = dedupeAgainst(page, known, idOf);
  return replaceAt(segments, 0, { items: [...fresh, ...head.items] });
};
