import ChevronDown from "@lucide/solid/icons/chevron-down";
import Globe from "@lucide/solid/icons/globe";
import House from "@lucide/solid/icons/house";
import Lock from "@lucide/solid/icons/lock";
import LockOpen from "@lucide/solid/icons/lock-open";
import Mail from "@lucide/solid/icons/mail";
import Pin from "@lucide/solid/icons/pin";
import Repeat2 from "@lucide/solid/icons/repeat-2";
import Reply from "@lucide/solid/icons/reply";
import { useLocation, useNavigate } from "@solidjs/router";
import { Dynamic } from "@solidjs/web";
import { createSignal, createUniqueId, For, Show } from "solid-js";
import { css, cx } from "../../../styled-system/css";
import type { components } from "../../api/schema";
import { ActionBar } from "./ActionBar";
import { EmojiText } from "./EmojiText";
import { LinkPreview } from "./LinkPreview";
import { MediaGrid } from "./MediaGrid";
import { profilePath } from "./mention";
import { opensThread, requestThread } from "./open-thread";
import { PollView } from "./PollView";
import { parseEmojiReactions } from "./parse";
import { QuoteCard } from "./QuoteCard";
import { ReactionChips } from "./ReactionChips";
import { StatusContent } from "./StatusContent";
import { preciseTime, relativeTime } from "./time";
import type { Status } from "./types";
import { safeExternalHref, statusPath, whoListPaths } from "./url";

export type { Status } from "./types";

type Account = Status["account"];
type VisibilityScope = components["schemas"]["VisibilityScope"];

const displayName = (account: Account): string =>
  account?.display_name || account?.acct || "?";

// Total over the closed VisibilityScope union; icons inherit the muted
// header color via currentColor.
const VISIBILITY_ICONS: Record<VisibilityScope, typeof Globe> = {
  public: Globe,
  unlisted: LockOpen,
  local: House,
  private: Lock,
  direct: Mail,
};

// The links that lead out of the card rather than decorating it — the
// author's profile, the post's permalink, the stats row's lists — borrow the
// colour of the text they sit in instead of announcing themselves in every
// row; a count that leads somewhere is still a count.
const headerLinkStyle = css({
  color: "inherit",
  textDecoration: "none",
  _hover: { textDecoration: "underline" },
});

// The card-wide tap is the only thing that makes a card pressable, and it is
// off on the thread's own subject and on a status without an id (`threadPath`).
const tappableStyle = css({ cursor: "pointer" });

// The way out to what this instance cannot show, in the muted key of the
// stats row it follows. Same shape as `originLinkStyle` in
// src/pages/profile/ProfileHeader.tsx, duplicated concretely (second
// occurrence); `alignSelf` keeps the rule under the words in a column.
const originLinkStyle = css({
  alignSelf: "flex-start",
  maxWidth: "full",
  fontSize: "xs",
  color: "text.muted",
  textDecoration: "underline",
});

const avatarShape = {
  width: "10",
  height: "10",
  borderRadius: "full",
  flexShrink: 0,
} as const;

const avatarFallback = css({ ...avatarShape, bg: "bg.subtle" });
const avatarImage = css({ ...avatarShape, objectFit: "cover" });

// The lines that frame the post rather than being it — pinned, boosted by,
// replying to — share one rhythm.
const metaLine = {
  fontSize: "xs",
  color: "text.muted",
  display: "flex",
  gap: "1",
  alignItems: "center",
} as const;

export const StatusCard = (props: {
  status: Status;
  class?: string;
  /** How the header renders the post's age; "relative" unless asked. */
  timeStyle?: "relative" | "precise";
  /**
   * Marks the card as one the author pinned. A caller's framing, not the
   * post's own `pinned` field: the same post in its chronological place is
   * the same status without being a pinned row.
   */
  pinned?: boolean;
  /**
   * Gives the card a stats row of linked counts, the way into the lists of who
   * boosted, favourited and reacted (src/pages/thread/WhoListsPage.tsx); the
   * action bar then shows its icons without numbers. A caller's framing like
   * `pinned`: the same post in a timeline reports the same numbers beside the
   * icons without being a way to open them.
   */
  lists?: boolean;
}) => {
  // A boost (reblog) flattens into one card: the wrapper contributes only
  // the boost line, every other zone reads the boosted status. A
  // nested inner card would break the timeline's vertical rhythm.
  const subject = () => props.status.reblog ?? props.status;
  const spoiler = () => subject().spoiler_text ?? "";
  const [cwExpanded, setCwExpanded] = createSignal(false);
  const bodyId = createUniqueId();
  // "_" is Akkoma's placeholder for replies whose parent is unfetched
  // (docs/akkoma-quirks.md) — it still marks the status as a reply.
  const replyTo = () =>
    subject().in_reply_to_id != null
      ? (subject().pleroma?.in_reply_to_account_acct ?? null)
      : null;

  const navigate = useNavigate();
  const location = useLocation();
  // Where this card leads, or null when it leads nowhere: a card of the post
  // that is already being read is not a way to reach it, and the thread view
  // draws its subject with this very component.
  const subjectId = () => subject().id ?? "";
  const threadPath = (): string | null => {
    if (subjectId() === "") return null;
    const path = statusPath(subjectId());
    return path === location.pathname ? null : path;
  };

  // The counts this card can open, largest scope first, with the empty ones
  // left out so a "0 boosts" link can never lead to an empty list. Nothing to
  // open for a status that arrived without an id, which has no lists to name.
  // Reactions are counted, not reacting accounts — the same derivation as
  // `counts()` in src/pages/thread/WhoListsPage.tsx, duplicated concretely
  // (second occurrence).
  const stats = () => {
    if (props.lists !== true || subjectId() === "") return [];
    const paths = whoListPaths(subjectId());
    return [
      { count: subject().reblogs_count ?? 0, noun: "boost", to: paths.boosts },
      {
        count: subject().favourites_count ?? 0,
        noun: "favourite",
        to: paths.favourites,
      },
      {
        count: parseEmojiReactions(subject()).reduce(
          (total, reaction) => total + reaction.count,
          0,
        ),
        noun: "reaction",
        to: paths.reactions,
      },
    ].filter((entry) => entry.count > 0);
  };

  // Remote posts only, and only where this card is the post being read: the
  // secondary, explicitly external way to what this instance cannot show
  // (docs/architecture/in-app-navigation.md). Same derivation as
  // `origin()` in src/pages/profile/ProfileHeader.tsx, duplicated concretely
  // (second occurrence) — the scheme gate is also what makes the host safe to
  // read back off the parsed URL.
  const origin = (): { href: string; host: string } | null => {
    if (props.lists !== true) return null;
    const href = safeExternalHref(subject().url);
    if (href === null || !(subject().account?.acct ?? "").includes("@")) {
      return null;
    }
    return { href, host: new URL(href).host };
  };

  // The author's profile, or null when the account arrived without an acct
  // to name it: nothing in the header is worth an anchor leading nowhere.
  const authorPath = (): string | null => {
    const acct = subject().account?.acct;
    return acct ? profilePath(acct) : null;
  };

  const Avatar = () => (
    <Show
      when={subject().account?.avatar}
      fallback={<div class={avatarFallback} />}
    >
      {(avatar) => (
        <img src={avatar()} alt="" loading="lazy" class={avatarImage} />
      )}
    </Show>
  );

  const AuthorName = () => (
    <EmojiText
      text={displayName(subject().account)}
      emojis={subject().account?.emojis ?? []}
    />
  );

  let permalink: HTMLAnchorElement | undefined;
  // One navigation for both affordances: the permalink is a real anchor, so a
  // keyboard reaches the conversation and a modified click still opens a tab,
  // while a tap anywhere on the card is routed through the same handler.
  const openThread = (event: MouseEvent) => {
    const path = threadPath();
    if (path === null || !opensThread(event, permalink)) return;
    event.preventDefault();
    requestThread(subjectId());
    navigate(path);
  };

  // Only the rendering changes with `timeStyle`: the machine-readable instant
  // and the hover text stay the raw timestamp in either mode.
  const Timestamp = () => (
    <time datetime={subject().created_at} title={subject().created_at}>
      {props.timeStyle === "precise"
        ? preciseTime(subject().created_at ?? "", new Date())
        : relativeTime(subject().created_at ?? "", new Date())}
    </time>
  );

  return (
    // Chrome-free by design (docs/design.md): a status is a
    // full-bleed row on a plane, so the separating rule and the background
    // belong to whatever frames it — the timeline's row wrapper and the
    // thread's list item need different ones, which is why this is not a
    // variant prop here.
    //
    // The row's inset comes in through `class` instead, because a tap anywhere
    // on the row opens the conversation: padding sitting on the frame would
    // turn the 12px around every post into dead space under the thumb.
    //
    // biome-ignore lint/a11y/useKeyWithClickEvents: a focusable row would nest interactive elements — keyboard activation stays on the permalink, which fires click natively on Enter
    <article
      onClick={openThread}
      class={cx(
        css({
          display: "flex",
          flexDirection: "column",
          gap: "2",
        }),
        threadPath() !== null && tappableStyle,
        props.class,
      )}
    >
      <Show when={props.pinned}>
        <div class={css({ ...metaLine })}>
          <Pin size={14} aria-hidden="true" />
          <span>Pinned</span>
        </div>
      </Show>
      <Show when={props.status.reblog}>
        <div class={css({ ...metaLine, minWidth: "0" })}>
          <Repeat2 size={14} aria-hidden="true" />
          <span
            class={css({
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            })}
          >
            boosted by{" "}
            <EmojiText
              text={displayName(props.status.account)}
              emojis={props.status.account?.emojis ?? []}
            />
          </span>
        </div>
      </Show>
      <header
        class={css({
          display: "flex",
          alignItems: "center",
          gap: "2",
          minWidth: "0",
        })}
      >
        <Show when={authorPath()} fallback={<Avatar />}>
          {/* biome-ignore-start lint/a11y/useAnchorContent: the anchor's only content is the aria-hidden avatar, on purpose — the name link beside it announces the same destination, which the rule cannot see */}
          {(path) => (
            // A second anchor to the destination the name already announces:
            // hidden from assistive tech and from the tab order, since one
            // anchor around both would have to wrap the whole header row.
            // biome-ignore lint/a11y/noAriaHiddenOnFocusable: the rule reads only a camelCase tabIndex, which the Solid 2 JSX types reject, so it misses the tabindex={-1} below
            <a
              href={path()}
              tabindex={-1}
              aria-hidden="true"
              class={css({ display: "flex", flexShrink: 0 })}
            >
              <Avatar />
            </a>
          )}
          {/* biome-ignore-end lint/a11y/useAnchorContent: see the start */}
        </Show>
        <div class={css({ flex: "[1]", minWidth: "0" })}>
          <div
            class={css({
              fontWeight: "semibold",
              fontSize: "sm",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            })}
          >
            <Show when={authorPath()} fallback={<AuthorName />}>
              {(path) => (
                <a href={path()} class={headerLinkStyle}>
                  <AuthorName />
                </a>
              )}
            </Show>
          </div>
          <div
            class={css({
              color: "text.muted",
              fontSize: "xs",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            })}
          >
            @{subject().account?.acct}
          </div>
        </div>
        <div
          class={css({
            color: "text.muted",
            fontSize: "xs",
            whiteSpace: "nowrap",
            flexShrink: 0,
            display: "flex",
            gap: "1.5",
            alignItems: "center",
          })}
        >
          <Show when={threadPath()} fallback={<Timestamp />}>
            {(path) => (
              <a ref={permalink} href={path()} class={headerLinkStyle}>
                {/* Keeps the visible text inside the accessible name (WCAG
                    2.5.3) while saying what the link is for: on its own, a
                    relative time names no destination. */}
                <span class={css({ srOnly: true })}>Conversation</span>
                <Timestamp />
              </a>
            )}
          </Show>
          <Show when={subject().visibility}>
            {(visibility) => (
              <span
                role="img"
                title={visibility()}
                aria-label={visibility()}
                class={css({ display: "inline-flex", alignItems: "center" })}
              >
                <Dynamic
                  component={VISIBILITY_ICONS[visibility()]}
                  size={14}
                  aria-hidden="true"
                />
              </span>
            )}
          </Show>
        </div>
      </header>
      {/* Above the CW bar: who the post answers is metadata, not spoilable
          content, so it stays visible while the CW is collapsed. */}
      <Show when={subject().in_reply_to_id != null}>
        <div class={css({ ...metaLine })}>
          <Reply size={14} aria-hidden="true" />
          <span>
            replying to {replyTo() !== null ? `@${replyTo()}` : "a post"}
          </span>
        </div>
      </Show>
      <Show when={spoiler() !== ""}>
        <button
          type="button"
          aria-expanded={cwExpanded() ? "true" : "false"}
          aria-controls={bodyId}
          onClick={() => setCwExpanded((expanded) => !expanded)}
          class={css({
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "2",
            width: "full",
            textAlign: "left",
            px: "2.5",
            py: "1.5",
            fontSize: "sm",
            bg: "bg.subtle",
            borderWidth: "1px",
            borderColor: "border.default",
            borderRadius: "md",
            cursor: "pointer",
          })}
        >
          <span class={css({ minWidth: "0", wordBreak: "break-word" })}>
            <EmojiText text={spoiler()} emojis={subject().emojis ?? []} />
          </span>
          <span
            aria-hidden="true"
            class={css({
              display: "inline-flex",
              flexShrink: 0,
              color: "text.muted",
              transitionProperty: "transform",
              transitionDuration: "fast",
            })}
            style={{ transform: cwExpanded() ? "rotate(180deg)" : undefined }}
          >
            <ChevronDown size={16} />
          </span>
        </button>
      </Show>
      {/* Everything the author wrote is one block the CW hides together, in
          prose order: text, poll, media, then the link preview, which is
          derived metadata and so goes last. The quote follows the author's
          own content — above the media it would split a quote-reply from the
          images attached to it.

          hidden (not unmounted) while collapsed: reopening must not re-run
          the pipeline or lose revealed-media state, and the toggle button
          itself never moves, so scroll position stays put. */}
      <div
        id={bodyId}
        hidden={spoiler() !== "" && !cwExpanded()}
        class={css({
          display: "flex",
          flexDirection: "column",
          gap: "2",
          // The author display would otherwise beat the UA [hidden] rule.
          "&[hidden]": { display: "none" },
        })}
      >
        <StatusContent
          content={subject().content ?? ""}
          emojis={subject().emojis ?? []}
          mentions={subject().mentions ?? []}
          // With a quote card below, the server's "RE:" link would duplicate
          // the quoted URL; without one it stays as the fallback.
          hasQuoteCard={subject().quote != null}
        />
        <Show when={subject().poll}>
          {(poll) => <PollView poll={poll()} />}
        </Show>
        <Show when={(subject().media_attachments ?? []).length > 0}>
          <MediaGrid
            attachments={subject().media_attachments ?? []}
            sensitive={subject().sensitive ?? false}
            statusId={subject().id ?? ""}
          />
        </Show>
        <Show when={subject().card}>
          {(card) => <LinkPreview card={card()} />}
        </Show>
        <Show when={subject().quote}>
          {(quote) => <QuoteCard status={quote()} />}
        </Show>
      </div>
      {/* Reactions are reader metadata, not spoilable content — they stay
          visible while the CW is collapsed. */}
      <ReactionChips reactions={parseEmojiReactions(subject())} />
      <Show when={stats().length > 0}>
        <div class={css({ ...metaLine, flexWrap: "wrap" })}>
          <For each={stats()}>
            {(entry, index) => (
              <>
                {/* Out of the links' accessible names: the separator is
                    punctuation between counts, not part of any of them. */}
                <Show when={index() > 0}>
                  <span aria-hidden="true">·</span>
                </Show>
                <a href={entry.to} class={headerLinkStyle}>
                  {entry.count} {entry.noun}
                  {entry.count === 1 ? "" : "s"}
                </a>
              </>
            )}
          </For>
        </div>
      </Show>
      <Show when={origin()}>
        {(link) => (
          <a
            href={link().href}
            target="_blank"
            rel="noopener noreferrer"
            class={originLinkStyle}
          >
            View on {link().host}
          </a>
        )}
      </Show>
      <ActionBar status={subject()} counts={props.lists !== true} />
    </article>
  );
};
