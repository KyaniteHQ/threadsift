import {
  OverviewRetryResponseSchema,
  TopicPageSchema,
} from "../../../src/core/contract/topic-overview-contract.ts";
import type { Overview, TopicPage } from "../../../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../../../src/core/contract/topic-path.ts";
import { parsedBody, parsedOrNull, post, withCursor } from "../base/calls.ts";
import { RESTORING, callUnlessRestoring, isRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "../base/write-deadlines.ts";

export type TopicRead =
  | { readonly outcome: "found"; readonly page: TopicPage }
  | { readonly outcome: "missing" };

export async function fetchTopicPage(
  key: string,
  cursor: string | null,
  signal: AbortSignal,
): Promise<TopicRead> {
  const page = await parsedOrNull(
    "GET",
    withCursor(topicApiPath(key), cursor),
    TopicPageSchema,
    404,
    { signal },
  );

  return page === null ? { outcome: "missing" } : { outcome: "found", page };
}

type OverviewRetry =
  | { readonly kind: "started"; readonly overview: Overview }
  | { readonly kind: "refused" }
  | Restoring;

export async function retryTopicOverview(key: string, database: string): Promise<OverviewRetry> {
  const response = await callUnlessRestoring(
    post(DATABASE_WRITE_DEADLINE_MS),
    `${topicApiPath(key)}/overview`,
    { tolerates: [409], database },
  );

  if (isRestoring(response)) return RESTORING;

  if (response.status === 409) return { kind: "refused" };

  const { overview } = await parsedBody(response, OverviewRetryResponseSchema);

  return { kind: "started", overview };
}
