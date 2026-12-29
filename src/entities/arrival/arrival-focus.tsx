import { useBeforeLeave, useIsRouting, useLocation } from "@solidjs/router";
import {
  createContext,
  createEffect,
  onCleanup,
  type ParentProps,
  useContext,
} from "solid-js";

// Where one mounted page wants focus to land. `key` tells apart two pages the
// same component draws in turn without being recreated.
type Landing = {
  readonly element: () => HTMLElement | undefined;
  readonly key: () => string;
};

type LandingRegistry = {
  register: (landing: Landing) => void;
  withdraw: (landing: Landing) => void;
};

// The no-op default lets a page render outside the provider, as page tests do.
const LandingContext = createContext<LandingRegistry>({
  register: () => {},
  withdraw: () => {},
});

/**
 * Called by a page during setup to name the element that takes focus when a
 * link opens it (docs/architecture/in-app-navigation.md). The element is asked
 * for when the navigation has settled, so it may depend on what loaded.
 *
 * Navigating between two paths while the same call stays mounted is a move
 * within the page, which keeps focus on a control that is still there. A page whose component survives a
 * change of subject passes `key` to say that the subject changed.
 */
export const useArrivalLanding = (
  element: () => HTMLElement | undefined,
  key: () => string = () => "",
): void => {
  const { register, withdraw } = useContext(LandingContext);
  const landing: Landing = { element, key };
  register(landing);
  onCleanup(() => withdraw(landing));
};

// Made focusable only while it holds focus. A standing `tabindex` on `<main>`
// would make every click on plain text inside it move focus there.
const focusLanding = (element: HTMLElement): void => {
  if (element.tabIndex < 0 && !element.hasAttribute("tabindex")) {
    element.setAttribute("tabindex", "-1");
    element.addEventListener(
      "blur",
      () => element.removeAttribute("tabindex"),
      { once: true },
    );
  }
  element.focus({ preventScroll: true });
};

/**
 * Moves focus when a push opens another page
 * (docs/architecture/in-app-navigation.md), or when a push within one page
 * leaves focus outside `main`. `main` is also where focus goes when the page
 * names no landing or has not drawn it.
 *
 * A push is recognised as retention recognises it
 * (src/entities/retention/retention.tsx): the router announces it with a
 * string target. Whatever is not announced that way leaves focus alone.
 */
export const ArrivalFocus = (
  props: ParentProps<{ main: () => HTMLElement | undefined }>,
) => {
  const location = useLocation();
  const isRouting = useIsRouting();

  let landing: Landing | undefined;
  // The push under way: its target, and the page it leaves.
  let push:
    | {
        readonly to: string;
        readonly from: Landing | undefined;
        readonly fromKey: string | undefined;
      }
    | undefined;

  useBeforeLeave((e) => {
    const { to } = e;
    push = undefined;
    // A replace is a tab switch under a post or the sign-in return, which
    // counts as a first load.
    if (typeof to !== "string" || e.options?.replace === true) return;
    const target = new URL(to, "http://router.invalid").pathname;
    // The media overlay pushes onto the path it is opened from.
    if (target === e.from.pathname) return;
    push = { to: target, from: landing, fromKey: landing?.key() };
  });

  createEffect(
    () => ({ path: location.pathname, routing: isRouting() }),
    ({ path, routing }) => {
      if (routing || push === undefined) return;
      const { to, from, fromKey } = push;
      push = undefined;
      // Something else settled: a memory history does not announce the
      // traversal that overtook this push.
      if (to !== path) return;
      const main = props.main();
      // A tab or a count is still there after a move within the page. A link
      // that went with the section it stood in has left focus on `<body>`, and
      // one in the header is outside the page: both land like an arrival.
      if (
        landing !== undefined &&
        landing === from &&
        landing.key() === fromKey &&
        main?.contains(document.activeElement)
      ) {
        return;
      }
      const element = landing?.element() ?? main;
      if (element !== undefined) focusLanding(element);
    },
  );

  return (
    <LandingContext
      value={{
        register: (next) => {
          landing = next;
        },
        // Checked, because the router may create the next page before it
        // disposes this one.
        withdraw: (gone) => {
          if (landing === gone) landing = undefined;
        },
      }}
    >
      {props.children}
    </LandingContext>
  );
};
