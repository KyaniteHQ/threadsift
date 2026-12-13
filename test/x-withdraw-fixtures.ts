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

function filesOf(instance: Instance, itemId: number) {
  const folder = `items/${String(itemId)}/`;

  return {
    text: `${folder}post-1-1.md`,
    published: `${folder}post-2-1.md`,
    image: `${folder}image-1-1-0.png`,
    late: `${folder}post-9-1.md`,
    named: (key: string) =>
      instance.database.count(
        "select count(*) as n from items where id = ? and post_text_key = ?",
        itemId,
        key,
      ) === 1,
    nameImage: (key: string) => {
      instance.database.exec(
        "insert into media (item_id, kind, source_url, position, outcome, file_key, content_type, size) values (?, 'image', 'https://example.com/withdrawn.png', 0, 'stored', ?, 'image/png', 1)",
        itemId,
        key,
      );
    },
    nameText: (key: string) => {
      instance.database.exec(
        "update items set post_text = null, post_text_key = ? where id = ?",
        key,
        itemId,
      );
    },
  };
}

export async function withdrawnFiles<Answer>(
  t: TestContext,
  instance: Instance,
  itemId: number,
  withdraw: () => Promise<Answer>,
) {
  const { db, files } = instance.core;
  const keys = filesOf(instance, itemId);
  const batch = db.batch.bind(db);
  const committed = () =>
    instance.database.count(
      "select count(*) as n from items where id = ? and x_note = 'x-post-absent'",
      itemId,
    ) === 1;
  let withdrawnKey: string | null = null;
  let published = false;

  await Promise.all(
    [keys.text, keys.published, keys.image].map((key) => files.put(key, BYTES.encode(key))),
  );
  keys.nameText(keys.text);
  keys.nameImage(keys.image);

  const late = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    const namedBefore = [keys.text, keys.published].find((key) => keys.named(key)) ?? null;
    const results = await batch(...args);

    if (withdrawnKey === null && committed()) {
      withdrawnKey = namedBefore;
      keys.nameImage(keys.image);
      await files.put(
        keys.late,
        BYTES.encode("a file the Restore of the same Item id brought back"),
      );
    } else if (!published && !committed()) {
      published = true;
      keys.nameText(keys.published);
    }

    return results;
  });
  const textAt = async (key: string) => {
    const body = await files.get(key);

    return body === null ? null : new Response(body).text();
  };
  const answer = await withdraw();

  late.mock.restore();

  return {
    answer,
    withdrawn: withdrawnKey === null ? "none" : await textAt(withdrawnKey),
    reclaimed: await textAt(keys.image),
    listed: (await files.list(`items/${String(itemId)}/`, null, 10)).keys,
    late: keys.late,
    image: keys.image,
  };
}
