import type { components, paths } from "../../api/schema";

type Account = components["schemas"]["Account"];
type Status = components["schemas"]["Status"];

/** One element of `GET /api/v1/notifications`, as the generated types see it. */
export type RawNotification =
  paths["/api/v1/notifications"]["get"]["responses"][200]["content"]["application/json"][number];

type Common = {
  readonly id: string;
  /** The server's `pleroma.is_seen`; a missing flag counts as unread. */
  readonly seen: boolean;
  /** ISO timestamp, or "" when the server sent none. */
  readonly createdAt: string;
};

/**
 * A notification parsed once at the boundary into the shape its row needs.
 * Every kind but `other` is guaranteed the fields its row draws; anything the
 * code does not know, or a known type missing a field it needs, lands in
 * `other` and is drawn generically rather than breaking the list.
 */
export type ParsedNotification = Common &
  (
    | {
        readonly kind: "mention";
        readonly account: Account;
        readonly status: Status;
      }
    | {
        readonly kind: "status";
        readonly type: "favourite" | "reblog" | "update" | "poll";
        readonly account: Account;
        readonly status: Status;
      }
    | {
        readonly kind: "reaction";
        readonly account: Account;
        readonly status: Status;
        /** Unicode emoji, or `:shortcode:` for a custom one. */
        readonly emoji: string;
        /** Image URL of a custom emoji; null for Unicode. */
        readonly emojiUrl: string | null;
      }
    | {
        readonly kind: "follow";
        readonly type: "follow" | "follow_request";
        readonly account: Account;
      }
    | {
        readonly kind: "move";
        readonly account: Account;
        readonly target: Account;
      }
    | {
        readonly kind: "other";
        readonly type: string;
        readonly account: Account | null;
        readonly status: Status | null;
      }
  );

// The instance spec lags the wire (measured against the reference instance,
// 2026-12-06): reactions carry top-level `emoji` / `emoji_url`, `move`
// carries `target`, and `update` arrives by default although the generated
// `type` enum lacks it. Those are recovered here with `in` narrowing, once;
// rows trust the parsed shape.
const emojiOf = (raw: RawNotification): string | undefined =>
  "emoji" in raw && typeof raw.emoji === "string" && raw.emoji !== ""
    ? raw.emoji
    : undefined;

const emojiUrlOf = (raw: RawNotification): string | null =>
  "emoji_url" in raw &&
  typeof raw.emoji_url === "string" &&
  raw.emoji_url !== ""
    ? raw.emoji_url
    : null;

const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null;

// `target` is an Account the generated type does not declare. Every Account
// field is optional there, so any object already is one as far as the types
// go — the same trust they extend to every nested account.
const targetOf = (raw: RawNotification): Account | undefined => {
  if (!("target" in raw)) return undefined;
  const target: unknown = raw.target;
  return isObject(target) ? target : undefined;
};

// The kinds that need only the actor (and, for `move`, its target).
const parseAccountKind = (
  raw: RawNotification,
  type: string | undefined,
  common: Common,
  account: Account,
): ParsedNotification | undefined => {
  switch (type) {
    case "follow":
    case "follow_request":
      return { ...common, kind: "follow", type, account };
    case "move": {
      const target = targetOf(raw);
      return target === undefined
        ? undefined
        : { ...common, kind: "move", account, target };
    }
    default:
      return undefined;
  }
};

// The kinds that are about one of the reader's posts.
const parseStatusKind = (
  raw: RawNotification,
  type: string | undefined,
  common: Common,
  account: Account,
  status: Status,
): ParsedNotification | undefined => {
  switch (type) {
    case "mention":
      return { ...common, kind: "mention", account, status };
    case "favourite":
    case "reblog":
    case "update":
    case "poll":
      return { ...common, kind: "status", type, account, status };
    case "pleroma:emoji_reaction": {
      const emoji = emojiOf(raw);
      return emoji === undefined
        ? undefined
        : {
            ...common,
            kind: "reaction",
            account,
            status,
            emoji,
            emojiUrl: emojiUrlOf(raw),
          };
    }
    default:
      return undefined;
  }
};

/**
 * Parses one raw notification, or returns null when it has no id: such an
 * element can be neither paged from nor marked read, so it is dropped.
 */
export const parseNotification = (
  raw: RawNotification,
): ParsedNotification | null => {
  const id = raw.id ?? "";
  if (id === "") return null;
  const common: Common = {
    id,
    seen: raw.pleroma?.is_seen === true,
    createdAt: raw.created_at ?? "",
  };
  // Widened before branching: the generated enum is closed and lacks
  // `update`, and the server may add types this code has never seen.
  const type: string | undefined = raw.type;
  const account = raw.account ?? null;
  const status = raw.status ?? null;
  const known =
    account === null
      ? undefined
      : (parseAccountKind(raw, type, common, account) ??
        (status === null
          ? undefined
          : parseStatusKind(raw, type, common, account, status)));
  return (
    known ?? {
      ...common,
      kind: "other",
      type: type ?? "unknown",
      account,
      status,
    }
  );
};

export const parseNotifications = (
  raw: readonly RawNotification[],
): ParsedNotification[] =>
  raw.flatMap((item) => {
    const parsed = parseNotification(item);
    return parsed === null ? [] : [parsed];
  });

export const notificationId = (notification: ParsedNotification): string =>
  notification.id;
