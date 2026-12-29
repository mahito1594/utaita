import { For, Show } from "solid-js";
import { css } from "../../../styled-system/css";
import { useArrivalLanding } from "../../entities/arrival/arrival-focus";
import { EmojiText } from "../../entities/status/EmojiText";
import { StatusContent } from "../../entities/status/StatusContent";
import { safeExternalHref } from "../../entities/status/url";
import {
  type FollowList,
  followers,
  following,
  followListPath,
  listHidden,
} from "./follow-list";
import type { Account } from "./profile-api";
import { posts, profileTabPath } from "./profile-tabs";

// A band across the top of the plane, not a framed image: the account's own
// header when it has one, a plain field of `bg.subtle` when it doesn't (the
// instance's default header is a blank image, so there is nothing to show).
const headerBandShape = {
  height: "24",
  width: "100%",
  bg: "bg.subtle",
} as const;

const headerBand = css(headerBandShape);
const headerImage = css({ ...headerBandShape, objectFit: "cover" });

// The avatar straddles the band's bottom edge and carries a ring of the plane
// it sits on, so the circle reads as one shape over two backgrounds.
const avatarShape = {
  width: "20",
  height: "20",
  borderRadius: "full",
  bg: "bg.subtle",
  borderWidth: "3px",
  borderColor: "bg.surface",
  flexShrink: 0,
} as const;

const avatarFallback = css(avatarShape);
const avatarImage = css({ ...avatarShape, objectFit: "cover" });

const identity = css({
  display: "flex",
  flexDirection: "column",
  gap: "2",
  // Same 12px inset as the post rows below, so the names and the posts share
  // one vertical line (docs/design/timeline-density.md).
  p: "3",
});

const avatarRow = css({
  display: "flex",
  // Top-aligned so the geometry does not depend on the names' height: with
  // `flex-end`, a names block taller than the avatar (origin link, badges)
  // would push the avatar down until it cleared the band entirely.
  alignItems: "flex-start",
  gap: "3",
  minWidth: 0,
  // Only the avatar hangs over the band above; the names cancel the pull
  // with a matching `mt` so they start at the band's edge.
  mt: "-10",
});

// Name and handle share the ellipsis treatment of the card header
// (StatusCard.tsx): a long remote acct must not push the layout wider than
// the column.
const truncated = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
} as const;

const displayNameStyle = css({
  ...truncated,
  fontSize: "md",
  fontWeight: "semibold",
});

const acctStyle = css({ ...truncated, fontSize: "sm", color: "text.muted" });

// Under the handle it qualifies and in the same muted key: this page is where
// the account is read, and the origin server is only the way out to what this
// instance cannot show.
const originLinkStyle = css({
  ...truncated,
  display: "inline-block",
  maxWidth: "100%",
  mt: "1",
  fontSize: "xs",
  color: "text.muted",
  textDecoration: "underline",
});

const badgeRow = css({ display: "flex", gap: "1.5", mt: "1" });

// A state of the relationship, not something to press here: the filled,
// borderless pill is what keeps it from reading as a control.
const badge = css({
  display: "inline-flex",
  px: "2",
  py: "0.5",
  borderRadius: "full",
  bg: "bg.subtle",
  color: "text.muted",
  fontSize: "xs",
});

// Name/value pairs in one grid rather than two columns of blocks, so every
// value starts at the same offset however long the names are.
const fieldList = css({
  display: "grid",
  gridTemplateColumns: "auto 1fr",
  columnGap: "3",
  rowGap: "1",
  fontSize: "sm",
  borderWidth: "1px",
  borderColor: "border.default",
  borderRadius: "md",
  p: "2",
});

const fieldName = css({ ...truncated, color: "text.muted" });
const fieldValue = css({ minWidth: 0 });

const countsRow = css({ display: "flex", gap: "4", fontSize: "sm" });

// Router-driven active styling, as in the tab bar (ProfilePage.tsx): the
// router sets `aria-current="page"` on an exact match, so a count is only marked
// while its own list is the page below.
const countLink = css({ "&[aria-current=page]": { color: "text.brand" } });

const countLabel = css({ color: "text.muted" });

// One count, with or without the list behind it. On the page its list is
// showing, the router marks it `aria-current="page"`. A withheld number is shown as
// the word instead: Akkoma sends a number either way — the real one, or 0 once
// the list is hidden too — so the flag, not the value, is what can be read. A
// count the payload omits renders nothing; a zero would be a claim the
// instance never made.
const Count = (props: {
  value: number | undefined;
  label: string;
  withheld: boolean;
  href: string | undefined;
}) => {
  const body = () => (
    <>
      <Show when={props.withheld} fallback={<b>{props.value}</b>}>
        hidden
      </Show>{" "}
      <span class={countLabel}>{props.label}</span>
    </>
  );
  return (
    <Show when={props.withheld || props.value !== undefined}>
      <Show when={props.href} fallback={<span>{body()}</span>}>
        {(href) => (
          // `noscroll` for the same reason as the tab bar's links
          // (ProfilePage.tsx): the count leads inside the page it sits on.
          <a href={href()} class={countLink} noscroll>
            {body()}
          </a>
        )}
      </Show>
    </Show>
  );
};

/**
 * The profile's identity block: header image, avatar, names, bio, fields and
 * counts, in the zone order the wireframe fixes
 * (docs/design/profile-page-20260830.html).
 *
 * Known limit: `note` and the field values are rendered with no mentions, so a
 * mention inside a bio has nothing to resolve against and falls back to
 * opening the remote profile externally (StatusContent.tsx). The account
 * endpoint carries no `Status.mentions` equivalent to resolve them with.
 */
export const ProfileHeader = (props: { account: Account }) => {
  const emojis = () => props.account.emojis ?? [];
  const displayName = () =>
    props.account.display_name || props.account.acct || "?";
  let nameEl: HTMLHeadingElement | undefined;
  // Registered here, not in the page: this header is recreated for another
  // account and kept across the tabs and follow lists of one.
  useArrivalLanding(() => nameEl);

  // Present because the fetch asks for it (profile-api.ts); all-false for an
  // anonymous viewer, so nothing shows. Acting on it is Phase 2.
  const relationship = () => props.account.pleroma?.relationship;
  // The posts count leads back to the profile's own default tab, which is
  // where its list is drawn (profile-tabs.ts).
  const postsHref = (): string | undefined => {
    const acct = props.account.acct;
    return acct ? profileTabPath(acct, posts) : undefined;
  };
  // No link into a list the account withholds: Akkoma answers that one with an
  // empty page to every reader but the owner (follow-list.ts).
  const listHref = (list: FollowList): string | undefined => {
    const acct = props.account.acct;
    if (!acct || listHidden(props.account, list)) return undefined;
    return followListPath(acct, list);
  };
  // Remote accounts only — a local acct's own page is this app. The scheme
  // gate is the one every API-provided URL passes (entities/status/url.ts),
  // and it is also what makes the host safe to read back off the parsed URL.
  const origin = (): { href: string; host: string } | null => {
    const href = safeExternalHref(props.account.url);
    if (href === null || !(props.account.acct ?? "").includes("@")) return null;
    return { href, host: new URL(href).host };
  };

  return (
    <header>
      <Show
        when={props.account.header}
        fallback={<div class={headerBand} aria-hidden="true" />}
      >
        {(header) => (
          <img
            src={header()}
            // The author's own description when they wrote one; decorative
            // otherwise — the name below carries the identity either way.
            alt={props.account.header_description ?? ""}
            class={headerImage}
          />
        )}
      </Show>

      <div class={identity}>
        <div class={avatarRow}>
          <Show
            when={props.account.avatar}
            fallback={<div class={avatarFallback} />}
          >
            {(avatar) => (
              <img
                src={avatar()}
                alt={props.account.avatar_description ?? ""}
                class={avatarImage}
              />
            )}
          </Show>
          <div class={css({ flex: 1, minWidth: 0, mt: "10" })}>
            <h2 ref={nameEl} class={displayNameStyle}>
              <EmojiText text={displayName()} emojis={emojis()} />
            </h2>
            {/* Always the full acct, domain included: a remote handle without
                its domain names a different account on this instance. */}
            <p class={acctStyle}>@{props.account.acct}</p>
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
            <Show
              when={relationship()?.following || relationship()?.followed_by}
            >
              <p class={badgeRow}>
                <Show when={relationship()?.following}>
                  <span class={badge}>Following</span>
                </Show>
                <Show when={relationship()?.followed_by}>
                  <span class={badge}>Follows you</span>
                </Show>
              </p>
            </Show>
          </div>
        </div>

        <Show when={props.account.note}>
          {(note) => (
            <StatusContent
              content={note()}
              emojis={emojis()}
              mentions={[]}
              hasQuoteCard={false}
            />
          )}
        </Show>

        <Show when={(props.account.fields ?? []).length > 0}>
          <dl class={fieldList}>
            <For each={props.account.fields}>
              {(field) => (
                <>
                  <dt class={fieldName}>
                    <EmojiText text={field.name ?? ""} emojis={emojis()} />
                  </dt>
                  {/* HTML, not text: field values are where profile links
                      live, and the instance delivers them as markup. */}
                  <dd class={fieldValue}>
                    <StatusContent
                      content={field.value ?? ""}
                      emojis={emojis()}
                      mentions={[]}
                      hasQuoteCard={false}
                    />
                  </dd>
                </>
              )}
            </For>
          </dl>
        </Show>

        {/* Each follow count carries two independent switches of the account's
            own: `hide_*_count` withholds the number, `hide_*` withholds the
            list it leads to. Posts has neither switch; its list is the Posts
            tab. */}
        <div class={countsRow}>
          <Count
            value={props.account.statuses_count}
            label="posts"
            withheld={false}
            href={postsHref()}
          />
          <Count
            value={props.account.following_count}
            label="following"
            withheld={props.account.pleroma?.hide_follows_count === true}
            href={listHref(following)}
          />
          <Count
            value={props.account.followers_count}
            label="followers"
            withheld={props.account.pleroma?.hide_followers_count === true}
            href={listHref(followers)}
          />
        </div>
      </div>
    </header>
  );
};
