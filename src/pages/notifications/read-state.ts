// Which notifications show as unread on screen, and when it is safe to mark
// them read on the server. All pure: no DOM, no API.
//
// A row is unread when the server reported it unseen as it was loaded (the
// `seen` flag parsed then, which never changes on the loaded object) and it is
// newer than what a Refresh has cleared. The read state is never written into
// the notification objects: new references would make the flat `<For>` rebuild
// every row, losing the browser's scroll anchors
// (docs/architecture/data-fetching.md).
//
// The flags hold only while the page's own mark-read has not overwritten
// them. Akkoma marks read with `max_id`, which covers every notification up
// to it, loaded or not, so a notification loaded after that request arrives
// seen whatever it was before. `readPlan` therefore sends one only once the
// list contiguous from the head reaches a notification that was already
// seen, a point already marked, or the end of the list: everything it then
// covers out of sight lies below a notification read before the visit.
//
// Notification ids are the server's sequence numbers sent as strings, so every
// comparison is numeric: as strings, "99" > "100". Akkoma's ids are database
// serials, exact as JavaScript numbers below 2^53.

type Item = { readonly id: string; readonly seen: boolean };

const numeric = (id: string): number => Number(id);

/**
 * How many older pages a mark-read may wait for: with the page that started
 * the wait, five pages (200 notifications). Past it the request goes out
 * anyway, and unread notifications further down that are loaded later
 * arrive seen and show as read.
 */
export const PREFETCH_PAGE_LIMIT = 4;

/** Whether a row shows as unread. `clearedThrough` is null before a Refresh. */
export const isUnread = (item: Item, clearedThrough: number | null): boolean =>
  !item.seen && (clearedThrough === null || numeric(item.id) > clearedThrough);

/**
 * What a Refresh clears: everything up to the head it started from, so only
 * its own arrivals keep the unread mark. Never moves backwards.
 */
export const clearedAfterRefresh = (
  clearedThrough: number | null,
  previousHeadId: string,
): number =>
  clearedThrough === null
    ? numeric(previousHeadId)
    : Math.max(clearedThrough, numeric(previousHeadId));

export type ReadPlan =
  | { readonly kind: "none" }
  | { readonly kind: "loadOlder" }
  | { readonly kind: "mark"; readonly maxId: number };

/**
 * The next step towards marking the head segment read.
 *
 * - `none`: nothing in the head segment newer than `markedThrough` is unread.
 * - `mark`: a `max_id` request would cover nothing out of sight that could
 *   still be unread, or `prefetchedPages` reached the limit.
 * - `loadOlder`: extend the head segment by one page first (a gap fill when
 *   another segment follows, the list's tail otherwise).
 *
 * `markedThrough` is the highest `max_id` already sent, or null.
 */
export const readPlan = (input: {
  segments: readonly { readonly items: readonly Item[] }[];
  exhausted: boolean;
  markedThrough: number | null;
  prefetchedPages: number;
}): ReadPlan => {
  const { segments, exhausted, markedThrough, prefetchedPages } = input;
  const items = segments[0]?.items ?? [];
  const head = items[0];
  const tail = items.at(-1);
  if (head === undefined || tail === undefined) return { kind: "none" };

  const notYetMarked = (item: Item): boolean =>
    markedThrough === null || numeric(item.id) > markedThrough;
  if (!items.some((item) => !item.seen && notYetMarked(item))) {
    return { kind: "none" };
  }

  const reachesSeen = items.some((item) => item.seen);
  const reachesMarked = !notYetMarked(tail);
  const reachesEnd = segments.length === 1 && exhausted;
  return reachesSeen ||
    reachesMarked ||
    reachesEnd ||
    prefetchedPages >= PREFETCH_PAGE_LIMIT
    ? { kind: "mark", maxId: numeric(head.id) }
    : { kind: "loadOlder" };
};

/**
 * Where the `Earlier` divider goes: after the run of unread rows at the top
 * of the list, when a read row follows it. Null when the top row is read or
 * nothing read follows. An unread row further down (one another client left
 * unread under a read one) gets its mark but no second divider.
 */
export const dividerAfterId = (
  items: readonly Item[],
  clearedThrough: number | null,
): string | null => {
  const firstRead = items.findIndex((item) => !isUnread(item, clearedThrough));
  if (firstRead <= 0) return null;
  return items[firstRead - 1]?.id ?? null;
};
