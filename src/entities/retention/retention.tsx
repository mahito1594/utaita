import { useBeforeLeave, useLocation } from "@solidjs/router";
import {
  createContext,
  createRenderEffect,
  createSignal,
  type ParentProps,
  untrack,
  useContext,
} from "solid-js";

/**
 * What a page holds for as long as it is mounted: the content its history
 * frame was keeping for this path (undefined unless the reader came back onto
 * that entry), and the channel to hand its own content back on the way out.
 */
export type RetentionClaim<T> = {
  readonly restored: T | undefined;
  readonly retain: (snapshot: T) => void;
};

// Paths are compared as the router's own `location.pathname` spells them, so
// a navigation target is put through the same parse before it is matched
// against one. The origin is a placeholder; only the path is read back.
const targetPathname = (to: string): string =>
  new URL(to, "http://router.invalid").pathname;

// One history entry, as far as retention is concerned. The snapshot stays
// `unknown` so this module depends on no page's content shape. `canGoBack` is
// whether the entry below this one is the app's own; it is settled when the
// entry is made and holds however often the reader comes back onto it.
type Frame = {
  readonly path: string;
  readonly canGoBack: boolean;
  snapshot: unknown;
};

// The last navigation the router announced: a push or a replace by its target,
// a browser traversal by its history delta.
type Announcement =
  | { readonly to: string; readonly replace: boolean }
  | { readonly delta: number };

type RetentionStack = {
  claim: (path: string) => RetentionClaim<unknown>;
  mark: (path: string) => void;
  canGoBack: () => boolean;
};

// Every retaining route is mounted under the provider today; the no-op
// default only decides how a hypothetical provider-less one would fail — it
// degrades to a page that always fetches from the top, never throws.
const RetentionStackContext = createContext<RetentionStack>({
  claim: () => ({ restored: undefined, retain: () => {} }),
  mark: () => {},
  canGoBack: () => false,
});

/**
 * Called by a page during setup, before it builds its store: the claim
 * decides whether that store resumes or fetches its first page. `T` is the
 * caller's own snapshot shape — the stack never interprets it, and a given
 * path is only ever claimed by the one page that route resolves to. The
 * overload is what carries that shape across the untyped frame.
 */
export function claimRetentionFrame<T>(path: string): RetentionClaim<T>;
export function claimRetentionFrame(path: string): RetentionClaim<unknown> {
  return useContext(RetentionStackContext).claim(path);
}

/**
 * Called by a page that has no snapshot of its own, during setup, for the
 * function that takes its place in the stack anyway. Skipping the mark would
 * misalign the stack with the history: a profile, a conversation opened from
 * it, and the same profile pushed again from inside that conversation leave
 * two frames for one path, and a pop past an unmarked conversation would land
 * on the newer of the two.
 *
 * The stack is looked up here rather than when marking because a page marks
 * per arrival, from an effect, and an effect's callback runs without the
 * owner the context is read through.
 */
export const useRetentionFrameMarker = (): ((path: string) => void) => {
  const { mark } = useContext(RetentionStackContext);
  return mark;
};

/**
 * Whether a history back from the marked page stays inside the app, for the
 * page to choose between a back button and a link. Answers for pages that mark
 * their frame (`useRetentionFrameMarker`), as of the latest mark; a page that
 * claims one is a place to go back to and draws no back control.
 *
 * The preload's `intent` cannot answer this: it describes the navigation, and
 * a traversal back onto the entry the app was opened on is "native" like any
 * other. Where the stack does not know the entry (a traversal after a reload)
 * the answer is no, because a link is a safe way out and a history back may
 * leave the app.
 */
export const useCanGoBack = (): (() => boolean) =>
  useContext(RetentionStackContext).canGoBack;

/**
 * Pathless layout route holding the reading position of every page the reader
 * still has a history entry for (docs/architecture/data-fetching.md).
 *
 * The frames mirror that history, and a page resumes only when the reader
 * pops back onto its entry. A replace overwrites the frame it leaves, as it
 * does the entry, and keeps that entry's `canGoBack`; the only one under this
 * provider is the tab switch under a post (src/pages/thread/WhoListsPage.tsx).
 * The sign-in return leg (src/app/OAuthCallback.tsx) replaces from a route
 * outside it, so the page it lands on is the first frame of a new stack, with
 * the instance's authorize page behind it. Pushing a path that is
 * already in the stack is a fresh visit and starts from the top — the same
 * verdict the router's scroll restoration reaches, which restores nothing
 * for a push, so a resuming push would hand back old content scrolled to the
 * top. Pops
 * truncate the stack down to the frame they land on. Forward entries keep
 * their history slot but lose their frame, so a forward traversal refetches —
 * the safe side of the trade.
 *
 * What a frame keeps is a snapshot — content by reference plus whatever
 * verdict rode along with it — and never a live store. A store builds memos,
 * and a memo belongs to the owner active when it is created; a store built
 * lazily from inside a page would be owned by that page and freeze the moment
 * the page is disposed, leaving the next one reading dead signals and firing
 * fetches against a gate that can no longer close.
 *
 * `signedIn` is the session as the caller sees it, not something read from
 * storage here: `src/entities` does not depend on `src/app` (see
 * .dependency-cruiser.cjs).
 */
export const Retention = (props: ParentProps<{ signedIn: boolean }>) => {
  // Deliberately not signals: a snapshot is read once, when a page builds its
  // store, and written once, when that page goes away. Reactive storage would
  // let a mounted page re-render from content it no longer owns.
  let stack: Frame[] = [];
  let announced: Announcement | undefined;

  // The one thing here a mounted page does re-render from. `ownedWrite`
  // because a page's first mark runs while the page is being created; the
  // marking effect never reads it, so the write cannot feed back.
  const [canGoBack, setCanGoBack] = createSignal(false, { ownedWrite: true });

  const location = useLocation();

  // How a pop is told from a push. The router announces a push or a replace
  // with a string `to` (`navigatorFactory` in
  // node_modules/@solidjs/router/dist/routing.js) and a browser back/forward
  // with a number, the history delta (`browserHistory` and
  // `notifyIfNotBlocked` in node_modules/@solidjs/router/dist/routers/history.js)
  // — or not at all, when the entry carries no depth the delta could be taken
  // from. A memory history traverses without announcing either. A string is
  // therefore the only positive signal of a push, and "no push was announced"
  // identifies a pop on both integrations. A positive delta does single out a
  // forward traversal, where the browser gives one.
  //
  // The target is remembered rather than a bare flag because the announcement
  // is not addressed to anyone: a route that claims no frame (a conversation
  // still loading, say) would leave a flag set for whichever page comes next.
  // Matching the announcement against where the reader actually ended up
  // answers the question per arrival instead.
  useBeforeLeave((e) => {
    const to = e.to;
    announced =
      typeof to === "string"
        ? { to: targetPathname(to), replace: e.options?.replace === true }
        : { delta: to };
  });

  // Dropping the stack is explicit rather than a consequence of this component
  // being disposed. The gate above it is a non-keyed `<Show>`: widen its
  // condition (to let public routes render signed-out, say) and signing out
  // becomes a truthy→truthy transition that disposes nothing, silently
  // carrying one reader's history into the next session. A render effect, so
  // the reset settles in the same pure phase the routes below are recreated
  // in — a post-render effect could run after the next page has claimed.
  createRenderEffect(
    () => props.signedIn,
    (signedIn) => {
      if (signedIn) return;
      stack = [];
      setCanGoBack(false);
    },
  );

  const push = (path: string, canGoBack: boolean): Frame => {
    const frame: Frame = { path, canGoBack, snapshot: undefined };
    stack.push(frame);
    return frame;
  };

  const enter = (path: string): Frame => {
    // Untracked: a page claims from its setup, which the router may well run
    // inside a computation — subscribing it to the location would have every
    // navigation rebuild the page.
    const last = announced;
    announced = undefined;
    if (
      last !== undefined &&
      "to" in last &&
      last.to === untrack(() => location.pathname)
    ) {
      const replaced = last.replace ? stack.pop() : undefined;
      return push(path, last.replace ? replaced?.canGoBack === true : true);
    }
    // A forward traversal lands above where the reader stands, so an older
    // frame for the same path is not its own.
    if (last !== undefined && "delta" in last && last.delta > 0) {
      return push(path, true);
    }
    const landing = stack.findLast((frame) => frame.path === path);
    // The first arrival of the session, or a traversal onto an entry no frame
    // describes. Nothing to resume, and nothing known to be behind it.
    if (landing === undefined) return push(path, false);
    stack.length = stack.indexOf(landing) + 1;
    return landing;
  };

  const claim = (path: string): RetentionClaim<unknown> => {
    const frame = enter(path);
    return {
      restored: frame.snapshot,
      // Writes to this page's own frame rather than to the top of the stack,
      // which is what makes the router creating the next page before disposing
      // this one harmless: the write lands in the frame a pop back onto this
      // entry will find, never in the successor's, and a frame a pop has
      // already truncated away is one nobody will read.
      retain: (snapshot) => {
        frame.snapshot = snapshot;
      },
    };
  };

  return (
    <RetentionStackContext
      value={{
        claim,
        mark: (path) => {
          setCanGoBack(enter(path).canGoBack);
        },
        canGoBack,
      }}
    >
      {props.children}
    </RetentionStackContext>
  );
};
