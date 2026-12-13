import type { TestContext } from "node:test";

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

const BYTES = new TextEncoder();

export async function withdrawnFiles<Answer>(
  t: TestContext,
  instance: Instance,
  itemId: number,
  withdraw: () => Promise<Answer>,
) {
  const { db, files } = instance.core;
  const textKey = `items/${String(itemId)}/post-1-1.md`;
  const lateKey = `items/${String(itemId)}/post-9-1.md`;
  const batch = db.batch.bind(db);
  const committed = () =>
    instance.database.count(
      "select count(*) as n from items where id = ? and x_note = 'x-post-absent'",
      itemId,
    ) === 1;
  let landed = false;

  await files.put(textKey, BYTES.encode("withdrawn text"));
  instance.database.exec(
    "update items set post_text = null, post_text_key = ? where id = ?",
    textKey,
    itemId,
  );

  const late = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    const results = await batch(...args);

    if (!landed && committed()) {
      landed = true;
      await files.put(lateKey, BYTES.encode("a file the Restore of the same Item id brought back"));
    }

    return results;
  });
  const answer = await withdraw();

  late.mock.restore();

  return {
    answer,
    text: await files.get(textKey),
    listed: (await files.list(`items/${String(itemId)}/`, null, 10)).keys,
    lateKey,
  };
}
