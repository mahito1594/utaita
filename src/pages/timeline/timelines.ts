import { client, toResult } from "../../api/client";
import type { FetchPage } from "../../entities/segments/segment-store";
import type { Status } from "../../entities/status/types";

export type TimelineDefinition = {
  label: string;
  path: string;
  // The store's paging vocabulary (src/entities/segments/segment-store.ts):
  // each wrapper below plugs one endpoint into it, so the store stays
  // endpoint-agnostic.
  fetchPage: FetchPage<Status>;
};

// openapi-fetch's per-path typing doesn't parametrize over the path string
// (each `client.GET(path, ...)` call site is where the query type gets
// resolved), so each timeline gets its own thin wrapper rather than one
// function taking a path argument.
export const home: TimelineDefinition = {
  label: "Home",
  path: "/",
  fetchPage: (params) =>
    toResult(
      client.GET("/api/v1/timelines/home", { params: { query: params } }),
    ),
};

export const local: TimelineDefinition = {
  label: "Local",
  path: "/local",
  fetchPage: (params) =>
    toResult(
      client.GET("/api/v1/timelines/public", {
        params: { query: { ...params, local: true } },
      }),
    ),
};

export const bubble: TimelineDefinition = {
  label: "Bubble",
  path: "/bubble",
  fetchPage: (params) =>
    toResult(
      client.GET("/api/v1/timelines/bubble", { params: { query: params } }),
    ),
};

export const federated: TimelineDefinition = {
  label: "Federated",
  path: "/federated",
  fetchPage: (params) =>
    toResult(
      client.GET("/api/v1/timelines/public", { params: { query: params } }),
    ),
};
