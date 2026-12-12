import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { DAY_MS, startOfUtcDay } from "../src/core/contract/time-units.ts";
import { TodayListResponseSchema } from "../src/core/contract/today-contract.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { topicApiPath } from "../src/core/contract/topic-path.ts";
import { appliedResults } from "../src/features/x/core/x-check-apply.ts";
import { atClock } from "./clock-fixtures.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { storePage } from "./overview-gap-fixtures.ts";
import { digestOf } from "./x-intake-bodies.ts";

export const WITHDRAWN_DIGEST = digestOf();

export async function withdrawalTopic(instance: Instance, overview: string) {
  const { topic } = WITHDRAWN_DIGEST;
  const kept = await paste(instance, "kept", { title: "Kept", topic });
  storePage(instance, topic, { builtFrom: "all", overview });
  const key = catalogKey(topic);

  const day = startOfUtcDay(Date.now()) + DAY_MS;

  return {
    kept,
    readToday: () =>
      atClock(
        () => day,
        () => instance.read("GET", "/api/today", TodayListResponseSchema),
      ),
    readPage: () => instance.read("GET", topicApiPath(key), TopicPageSchema),
    revision: () =>
      instance.database.count(
        "select revision as n from topic_pages join topics on topics.id = topic_pages.topic_id where topics.key = ?",
        key,
      ),
    withdraw: (statusId: string) =>
      appliedResults(instance.core, [{ id: statusId, action: "delete" }], Date.now()),
  };
}
