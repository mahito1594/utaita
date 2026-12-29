import ArrowRightLeft from "@lucide/solid/icons/arrow-right-left";
import AtSign from "@lucide/solid/icons/at-sign";
import Bell from "@lucide/solid/icons/bell";
import ChartBar from "@lucide/solid/icons/chart-bar";
import Pencil from "@lucide/solid/icons/pencil";
import Repeat2 from "@lucide/solid/icons/repeat-2";
import Star from "@lucide/solid/icons/star";
import UserCheck from "@lucide/solid/icons/user-check";
import UserPlus from "@lucide/solid/icons/user-plus";
import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Match, Show, Switch } from "solid-js";
import { css, cx } from "../../../styled-system/css";
import type { components } from "../../api/schema";
import type { ParsedNotification } from "../../entities/notification/notification";
import { EmojiText } from "../../entities/status/EmojiText";
import { plainExcerpt } from "../../entities/status/excerpt";
import { profilePath } from "../../entities/status/mention";
import { opensThread, requestThread } from "../../entities/status/open-thread";
import { StatusCard } from "../../entities/status/StatusCard";
import { relativeTime } from "../../entities/status/time";
import { statusPath } from "../../entities/status/url";

type Account = components["schemas"]["Account"];
type Status = components["schemas"]["Status"];

// Every row carries a 3px left rule, coloured only while the row is unread,
// so the text starts at the same x whether or not the spine shows and nothing
// shifts when a row turns read. The same all-rows-get-a-rule technique as the
// thread's reply rows (ThreadPage.tsx), at 3px instead of 2px. The rest is the
// timeline's rhythm (docs/design.md): one hairline under each
// row on the panel's plane.
const row = css({
  bg: "bg.surface",
  borderBottomWidth: "1px",
  borderColor: "border.default",
  borderLeftWidth: "3px",
  borderLeftColor: "transparent",
  "&[data-unread]": { borderLeftColor: "accent.default" },
});

// The spine in words, for a reader who cannot see its colour. Visually hidden
// and absolutely positioned, so adding or removing it moves nothing on screen.
const UnreadLabel = (props: { unread: boolean }) => (
  <Show when={props.unread}>
    <span class={css({ srOnly: true })}>Unread</span>
  </Show>
);

// The 12px row inset minus the 3px spine, so the text lines up with the
// timeline's rows; Panda's spacing scale has no 9px step (the thread's 2px
// spine uses `pl: "2.5"` the same way). Carried by the element that takes the
// tap, so the inset is not dead space under the thumb (StatusCard.tsx).
const inset = { pl: "[9px]", pr: "3", py: "3" } as const;

const rowBody = css({
  ...inset,
  display: "flex",
  flexDirection: "column",
  gap: "1",
  color: "inherit",
  textDecoration: "none",
});

const tappable = css({ cursor: "pointer" });

const headLine = css({
  display: "flex",
  alignItems: "center",
  gap: "2",
  minWidth: "0",
  fontSize: "sm",
});

const icon = css({ color: "accent.default", flexShrink: 0 });

const words = css({
  flex: "[1]",
  minWidth: "0",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

const actorName = css({ fontWeight: "semibold" });

const plainLink = css({
  color: "inherit",
  textDecoration: "none",
  _hover: { textDecoration: "underline" },
});

const timeStyle = css({
  color: "text.muted",
  fontSize: "xs",
  whiteSpace: "nowrap",
  flexShrink: 0,
});

const excerpt = css({
  color: "text.muted",
  fontSize: "sm",
  lineClamp: 2,
  overflowWrap: "anywhere",
});

const reactionEmoji = css({
  flexShrink: 0,
  width: "5",
  height: "5",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: "md",
  lineHeight: "none",
});

const reactionImage = css({ width: "5", height: "5", objectFit: "contain" });

const avatarShape = {
  width: "10",
  height: "10",
  borderRadius: "full",
  flexShrink: 0,
} as const;
const avatarFallback = css({ ...avatarShape, bg: "bg.subtle" });
const avatarImage = css({ ...avatarShape, objectFit: "cover" });

const acctLine = css({
  color: "text.muted",
  fontSize: "xs",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

// Same rule as StatusCard's (private there): a blank display name falls back
// to the acct.
const displayName = (account: Account | null): string =>
  account?.display_name || (account?.acct ? `@${account.acct}` : "?");

const ActorName = (props: { account: Account | null; link: boolean }) => {
  const name = () => (
    <span class={actorName}>
      <EmojiText
        text={displayName(props.account)}
        emojis={props.account?.emojis ?? []}
      />
    </span>
  );
  return (
    <Show
      when={props.link && props.account?.acct ? props.account.acct : undefined}
      fallback={name()}
    >
      {(acct) => (
        <a href={profilePath(acct())} class={plainLink}>
          {name()}
        </a>
      )}
    </Show>
  );
};

const Time = (props: { iso: string }) => (
  <Show when={props.iso !== ""}>
    <time datetime={props.iso} title={props.iso}>
      {relativeTime(props.iso, new Date())}
    </time>
  </Show>
);

const Excerpt = (props: { status: Status }) => (
  <Show
    when={props.status.spoiler_text}
    fallback={
      <div class={excerpt}>
        <EmojiText
          text={plainExcerpt(props.status.content ?? "")}
          emojis={props.status.emojis ?? []}
        />
      </div>
    }
  >
    {(spoiler) => (
      <div class={excerpt}>
        <EmojiText text={spoiler()} emojis={props.status.emojis ?? []} />
      </div>
    )}
  </Show>
);

/**
 * A row that opens a post's conversation, shaped like StatusCard: the time is
 * a real link (what a keyboard and assistive tech reach), and a tap anywhere
 * else on the row is routed through the same navigation. Links inside (the
 * actor) and a text selection keep their own meaning (`opensThread`).
 */
const ThreadRow = (props: {
  unread: boolean;
  status: Status;
  createdAt: string;
  head: JSX.Element;
}) => {
  const navigate = useNavigate();
  const id = () => props.status.id ?? "";
  let ownLink: HTMLAnchorElement | undefined;
  const open = (event: MouseEvent) => {
    if (id() === "" || !opensThread(event, ownLink)) return;
    event.preventDefault();
    requestThread(id());
    navigate(statusPath(id()));
  };

  return (
    // An article, as a status card is: the row is one self-contained item of
    // the list, and the click handler sits on it for the card-wide tap.
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation stays on the time link inside, as on a status card (StatusCard.tsx)
    <article
      class={row}
      data-unread={props.unread ? "" : undefined}
      onClick={open}
    >
      <UnreadLabel unread={props.unread} />
      <div class={cx(rowBody, id() !== "" && tappable)}>
        <div class={headLine}>
          {props.head}
          <Show when={id() !== ""} fallback={<Time iso={props.createdAt} />}>
            <a
              ref={ownLink}
              href={statusPath(id())}
              class={cx(plainLink, timeStyle)}
            >
              {/* Keeps the visible time inside the accessible name while
                  saying where the link goes (as StatusCard.tsx). */}
              <span class={css({ srOnly: true })}>Conversation</span>
              <Time iso={props.createdAt} />
            </a>
          </Show>
        </div>
        <Excerpt status={props.status} />
      </div>
    </article>
  );
};

/**
 * A row that opens a profile. Nothing inside competes for the tap, so the
 * whole row is one native link: keyboard, new-tab and assistive tech work as
 * for any anchor. Without an acct there is no profile URL, so the row renders
 * as plain content rather than a link leading nowhere (as AccountRow.tsx).
 */
const ProfileRow = (props: {
  unread: boolean;
  account: Account | null;
  children: JSX.Element;
}) => (
  <div class={row} data-unread={props.unread ? "" : undefined}>
    <Show
      when={props.account?.acct ? props.account.acct : undefined}
      fallback={
        <div class={rowBody}>
          <UnreadLabel unread={props.unread} />
          {props.children}
        </div>
      }
    >
      {(acct) => (
        // Inside the link, so that its accessible name says it is unread.
        <a href={profilePath(acct())} class={rowBody}>
          <UnreadLabel unread={props.unread} />
          {props.children}
        </a>
      )}
    </Show>
  </div>
);

const Head = (props: {
  icon: JSX.Element;
  actor: Account | null;
  // False inside a row that is itself a link: anchors do not nest.
  actorLink: boolean;
  text: string;
}) => (
  <>
    {props.icon}
    <span class={words}>
      <Show when={props.actor !== null}>
        <ActorName account={props.actor} link={props.actorLink} />{" "}
      </Show>
      {props.text}
    </span>
  </>
);

const statusText = {
  favourite: "favourited your post",
  reblog: "boosted your post",
  update: "edited a post",
  poll: "A poll has ended",
} as const;

const StatusIcon = (props: { type: keyof typeof statusText }) => (
  <Switch>
    <Match when={props.type === "favourite"}>
      <Star size={16} aria-hidden="true" class={icon} />
    </Match>
    <Match when={props.type === "reblog"}>
      <Repeat2 size={16} aria-hidden="true" class={icon} />
    </Match>
    <Match when={props.type === "update"}>
      <Pencil size={16} aria-hidden="true" class={icon} />
    </Match>
    <Match when={props.type === "poll"}>
      <ChartBar size={16} aria-hidden="true" class={icon} />
    </Match>
  </Switch>
);

type Kind = ParsedNotification["kind"];
type OfKind<K extends Kind> = Extract<ParsedNotification, { kind: K }>;

const isKind =
  <K extends Kind>(kind: K) =>
  (n: ParsedNotification): n is OfKind<K> =>
    n.kind === kind;

// For `<Match when>`: the notification narrowed to one kind, or undefined.
const asKind = <K extends Kind>(
  n: ParsedNotification,
  kind: K,
): OfKind<K> | undefined => {
  const matches = isKind(kind);
  return matches(n) ? n : undefined;
};

const ReactionGlyph = (props: { emoji: string; url: string | null }) => (
  <span class={reactionEmoji}>
    <Show when={props.url} fallback={props.emoji}>
      {(url) => (
        <img
          src={url()}
          alt={props.emoji}
          title={props.emoji}
          loading="lazy"
          class={reactionImage}
        />
      )}
    </Show>
  </span>
);

const FollowBody = (props: {
  account: Account;
  text: string;
  createdAt: string;
  icon: JSX.Element;
}) => (
  <div class={headLine}>
    <Show when={props.account.avatar} fallback={<div class={avatarFallback} />}>
      {(avatar) => (
        <img src={avatar()} alt="" loading="lazy" class={avatarImage} />
      )}
    </Show>
    <div class={css({ flex: "[1]", minWidth: "0" })}>
      <div
        class={css({
          display: "flex",
          alignItems: "center",
          gap: "1.5",
          minWidth: "0",
        })}
      >
        {props.icon}
        <span class={words}>
          <ActorName account={props.account} link={false} /> {props.text}
        </span>
      </div>
      <Show when={props.account.acct}>
        {(acct) => <div class={acctLine}>@{acct()}</div>}
      </Show>
    </div>
    <span class={timeStyle}>
      <Time iso={props.createdAt} />
    </span>
  </div>
);

/**
 * One notification. The row's look follows its kind; `unread` only colours
 * the spine and toggles a visually hidden label, so a row that turns read
 * keeps its element (and the reader's scroll anchor) intact.
 */
export const NotificationRow = (props: {
  notification: ParsedNotification;
  unread: boolean;
}) => (
  <Switch>
    <Match when={asKind(props.notification, "mention")}>
      {(m) => (
        <div class={row} data-unread={props.unread ? "" : undefined}>
          <UnreadLabel unread={props.unread} />
          <div class={css({ ...inset, pb: "0" })}>
            <div class={headLine}>
              <AtSign size={16} aria-hidden="true" class={icon} />
              <span class={words}>Mentioned you</span>
            </div>
          </div>
          <StatusCard status={m().status} class={css(inset)} />
        </div>
      )}
    </Match>
    <Match when={asKind(props.notification, "status")}>
      {(s) => (
        <ThreadRow
          unread={props.unread}
          status={s().status}
          createdAt={s().createdAt}
          head={
            <Head
              icon={<StatusIcon type={s().type} />}
              actor={s().type === "poll" ? null : s().account}
              actorLink={true}
              text={statusText[s().type]}
            />
          }
        />
      )}
    </Match>
    <Match when={asKind(props.notification, "reaction")}>
      {(r) => (
        <ThreadRow
          unread={props.unread}
          status={r().status}
          createdAt={r().createdAt}
          head={
            <Head
              icon={<ReactionGlyph emoji={r().emoji} url={r().emojiUrl} />}
              actor={r().account}
              actorLink={true}
              text="reacted to your post"
            />
          }
        />
      )}
    </Match>
    <Match when={asKind(props.notification, "follow")}>
      {(f) => (
        <ProfileRow unread={props.unread} account={f().account}>
          <FollowBody
            account={f().account}
            createdAt={f().createdAt}
            text={
              f().type === "follow" ? "followed you" : "requested to follow you"
            }
            icon={
              f().type === "follow" ? (
                <UserPlus size={16} aria-hidden="true" class={icon} />
              ) : (
                <UserCheck size={16} aria-hidden="true" class={icon} />
              )
            }
          />
        </ProfileRow>
      )}
    </Match>
    <Match when={asKind(props.notification, "move")}>
      {(m) => (
        <div class={row} data-unread={props.unread ? "" : undefined}>
          <UnreadLabel unread={props.unread} />
          <div class={rowBody}>
            <div class={headLine}>
              <ArrowRightLeft size={16} aria-hidden="true" class={icon} />
              <span class={words}>
                <ActorName account={m().account} link={true} /> moved to{" "}
                <ActorName account={m().target} link={true} />
              </span>
              <span class={timeStyle}>
                <Time iso={m().createdAt} />
              </span>
            </div>
          </div>
        </div>
      )}
    </Match>
    <Match when={asKind(props.notification, "other")}>
      {(o) => (
        <Show
          when={o().status}
          fallback={
            <ProfileRow unread={props.unread} account={o().account}>
              <div class={headLine}>
                <Head
                  icon={<Bell size={16} aria-hidden="true" class={icon} />}
                  actor={o().account}
                  actorLink={false}
                  text={o().type}
                />
                <span class={timeStyle}>
                  <Time iso={o().createdAt} />
                </span>
              </div>
            </ProfileRow>
          }
        >
          {(status) => (
            <ThreadRow
              unread={props.unread}
              status={status()}
              createdAt={o().createdAt}
              head={
                <Head
                  icon={<Bell size={16} aria-hidden="true" class={icon} />}
                  actor={o().account}
                  actorLink={true}
                  text={o().type}
                />
              }
            />
          )}
        </Show>
      )}
    </Match>
  </Switch>
);
