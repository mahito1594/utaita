import {
  type Accessor,
  createContext,
  createSignal,
  onSettled,
  type ParentProps,
  useContext,
} from "solid-js";
import { css } from "../../../styled-system/css";
import { useArrivalLanding } from "../../entities/arrival/arrival-focus";
import { ListPanel } from "../../ui/ListPanel";
import { bubble, federated, home, local } from "./timelines";

// `minWidth: "0"` overrides the flex item default (`auto`), which would
// otherwise keep this row at its content width and defeat its own
// `overflowX: auto` — the row needs to be allowed to shrink before it can
// scroll instead of overflow the bar at narrow widths.
const timelineNav = css({
  display: "flex",
  gap: "3",
  minWidth: "0",
  overflowX: "auto",
});

// Router-driven active styling (`aria-current="page"`, set by the router itself
// on an exact path match) rather than a second, hand-maintained active
// state — the plain link color is the inactive look, matching the weight
// and size of the static "Home" label the tabs replaced.
const timelineNavLink = css({
  color: "text.muted",
  fontWeight: "semibold",
  fontSize: "sm",
  whiteSpace: "nowrap",
  "&[aria-current=page]": {
    color: "text.brand",
  },
});

// What the bar's refresh button needs from whichever timeline page is
// mounted below it. Deliberately narrow: the shell drives the control, the
// page owns the store.
export type TimelineControls = {
  loading: Accessor<boolean>;
  refresh: () => void;
};

type ControlsChannel = {
  publish: (controls: TimelineControls) => void;
  withdraw: (controls: TimelineControls) => void;
};

// The bar outlives the page it belongs to — that is the whole point of the
// shell — so the two cannot be wired by props across the router outlet. The
// page publishes its controls here and withdraws them when it is disposed.
// Every timeline route is mounted under the shell today; the no-op default
// only decides how a hypothetical shell-less one would fail — it degrades
// to a page with no bar controls rather than throwing.
const ControlsChannelContext = createContext<ControlsChannel>({
  publish: () => {},
  withdraw: () => {},
});

// Called by the timeline page during setup. Withdrawal is identity-checked
// so a disposing page can never clobber a successor that already published
// its own controls — the router's dispose/create ordering is its own
// business, not something this contract should depend on.
export const publishTimelineControls = (controls: TimelineControls): void => {
  const channel = useContext(ControlsChannelContext);
  onSettled(() => {
    channel.publish(controls);
    return () => channel.withdraw(controls);
  });
};

// Layout route wrapping the four timeline routes. The switcher tabs live
// here, not in the page, precisely because the page is destroyed and
// recreated on every switch (one `<Route>` per timeline — App.tsx): a nav
// rendered inside it would take the focused `<a>` down with it and drop
// keyboard focus to `<body>` on every tab activation. This route's own
// definition is shared by all four leaves, so solid-router keeps it — and
// the focused link — mounted across the switch.
export const TimelineShell = (props: ParentProps) => {
  const [controls, setControls] = createSignal<TimelineControls>();
  const channel: ControlsChannel = {
    publish: (published) => setControls(published),
    withdraw: (withdrawn) =>
      setControls((current) => (current === withdrawn ? undefined : current)),
  };

  // No heading names a timeline, so the current tab is where a link lands.
  let navEl: HTMLElement | undefined;
  useArrivalLanding(
    () => navEl?.querySelector<HTMLElement>("[aria-current=page]") ?? undefined,
  );

  const loading = () => controls()?.loading() ?? false;

  // ListPanel already drops clicks while `loading` is true (its
  // aria-disabled guard); this only forwards to whichever page is mounted.
  const handleRefresh = () => {
    controls()?.refresh();
  };

  return (
    <ControlsChannelContext value={channel}>
      <ListPanel
        barStart={
          <nav ref={navEl} aria-label="Timelines" class={timelineNav}>
            <a href={home.path} class={timelineNavLink}>
              {home.label}
            </a>
            <a href={local.path} class={timelineNavLink}>
              {local.label}
            </a>
            <a href={bubble.path} class={timelineNavLink}>
              {bubble.label}
            </a>
            <a href={federated.path} class={timelineNavLink}>
              {federated.label}
            </a>
          </nav>
        }
        refreshing={loading()}
        onRefresh={handleRefresh}
      >
        {props.children}
      </ListPanel>
    </ControlsChannelContext>
  );
};
