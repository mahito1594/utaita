import { type ApiError, client, toResult } from "../../api/client";
import { PAGE_LIMIT } from "../../api/pagination";
import { ok, type Result } from "../../api/result";
import {
  type ParsedNotification,
  parseNotifications,
} from "../../entities/notification/notification";
import type { FetchPage } from "../../entities/segments/segment-store";

/**
 * One page of the reader's notifications, parsed at the boundary. Sent
 * without `types`, so the server applies its default set (no reports).
 *
 * The store's first fetch carries no paging params and no `limit`, which
 * Akkoma answers with 20 items. Here it asks for a full page instead: a
 * mark-read waits until the list reaches a notification that was already
 * seen (read-state.ts), and a larger first page reaches it with fewer extra
 * requests. The shared store keeps its own first fetch unchanged.
 */
export const fetchNotificationsPage: FetchPage<ParsedNotification> = async (
  params,
) => {
  const query =
    params.since_id === undefined && params.max_id === undefined
      ? { ...params, limit: PAGE_LIMIT }
      : params;
  const result = await toResult(
    client.GET("/api/v1/notifications", { params: { query } }),
  );
  return result.ok ? ok(parseNotifications(result.value)) : result;
};

/**
 * Marks every notification up to `maxId` as seen on the server, loaded or
 * not. Repeating it, or two arriving out of order, gives the same result:
 * seen only ever grows. The response (the notifications it marked) is not
 * used.
 */
export const markNotificationsRead = async (
  maxId: number,
): Promise<Result<void, ApiError>> => {
  const result = await toResult(
    client.POST("/api/v1/pleroma/notifications/read", {
      body: { max_id: maxId },
    }),
  );
  return result.ok ? ok(undefined) : result;
};
