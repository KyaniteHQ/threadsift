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

  const checkedIn = (
    fence: Parameters<typeof appliedResults>[3],
    results: Parameters<typeof appliedResults>[1],
  ) => appliedResults(instance.core, results, Date.now(), fence);
  const withdrawIn =
    (fence: Parameters<typeof appliedResults>[3]) =>
    (...statusIds: ReadonlyArray<string>) =>
      checkedIn(
        fence,
        statusIds.map((id) => ({ id, action: "delete" })),
      );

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
    withdraw: withdrawIn(null),
    withdrawIn,
    checkedIn,
  };
}

const BYTES = new TextEncoder();

const HOLD_LIBRARY =
  "insert into restores (id, state, phase, restored, bytes, parts, part_bytes, created_at, updated_at) values (1, 'running', 'tables', '{}', 1, 1, 1, 1, 1)";

const RELEASE_LIBRARY = "delete from restores where id = 1";

const withdrawalCommitted = (instance: Instance, itemId: number) =>
  instance.database.count(
    "select count(*) as n from items where id = ? and x_note = 'x-post-absent'",
    itemId,
  ) === 1;

function filesOf(instance: Instance, itemId: number) {
  const folder = `items/${String(itemId)}/`;

  return {
    text: `${folder}post-1-1.md`,
    published: `${folder}post-2-1.md`,
    images: [`${folder}img-1-1-0.png`, `${folder}img-1-1-1.png`] as const,
    late: `${folder}post-9-1.md`,
    named: (key: string) =>
      instance.database.count(
        "select count(*) as n from items where id = ? and post_text_key = ?",
        itemId,
        key,
      ) === 1,
    nameImage: (key: string, position: number) => {
      instance.database.exec(
        "insert into media (item_id, kind, source_url, position, outcome, file_key, content_type, size) values (?, 'image', ?, ?, 'stored', ?, 'image/png', 1)",
        itemId,
        `https://example.com/withdrawn-${String(position)}.png`,
        position,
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

export async function filedXItem(instance: Instance, itemId: number): Promise<number> {
  const keys = filesOf(instance, itemId);

  await instance.core.files.put(keys.text, BYTES.encode(keys.text));
  keys.nameText(keys.text);
  instance.database.exec("update items set title = 'Saved', author = 'saver' where id = ?", itemId);

  return itemId;
}

export function withdrawalStates(instance: Instance, itemIds: ReadonlyArray<number>) {
  const { database, core } = instance;

  return Promise.all(
    itemIds.map(async (itemId) => ({
      generation: database.count("select generation as n from items where id = ?", itemId),
      cleared: database.rowCount(
        "items",
        "id = ? and x_note = 'x-post-absent' and title is null and author is null and post_text is null and post_text_key is null",
        itemId,
      ),
      files: (await core.files.list(`items/${String(itemId)}/`, null, 10)).keys.length,
    })),
  );
}

export async function heldAfterFirstDelete<Answer>(
  t: TestContext,
  instance: Instance,
  withdraw: () => Promise<Answer>,
): Promise<Answer> {
  const { files } = instance.core;
  const remove = files.delete.bind(files);
  let holding = false;
  const deleting = t.mock.method(files, "delete", async (...args: Parameters<typeof remove>) => {
    await remove(...args);

    if (!holding) {
      holding = true;
      instance.database.exec(HOLD_LIBRARY);
    }
  });

  try {
    return await withdraw();
  } finally {
    deleting.mock.restore();
    instance.database.exec(RELEASE_LIBRARY);
  }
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
  const committed = () => withdrawalCommitted(instance, itemId);
  let withdrawnKey: string | null = null;
  let published = false;

  const [reclaimed, unclaimed] = keys.images;

  await Promise.all(
    [keys.text, keys.published, ...keys.images].map((key) => files.put(key, BYTES.encode(key))),
  );
  keys.nameText(keys.text);
  keys.images.forEach((key, position) => {
    keys.nameImage(key, position);
  });

  const late = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    const namedBefore = [keys.text, keys.published].find((key) => keys.named(key)) ?? null;
    const results = await batch(...args);

    if (withdrawnKey === null && committed()) {
      withdrawnKey = namedBefore;
      keys.nameImage(reclaimed, 0);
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
    reclaimed: await textAt(reclaimed),
    unclaimed: await textAt(unclaimed),
    listed: (await files.list(`items/${String(itemId)}/`, null, 10)).keys,
    late: keys.late,
    image: reclaimed,
  };
}

export async function heldWithdrawal<Answer>(
  t: TestContext,
  instance: Instance,
  itemId: number,
  { during, withdraw }: { during: "batch" | "delete" | "listing"; withdraw: () => Promise<Answer> },
) {
  const { db, files } = instance.core;
  const keys = filesOf(instance, itemId);

  instance.database.exec(
    "insert into exports (state, created_at, finished_at, updated_at) values ('ready', 1, 1, 1)",
  );

  const exports = `exports/${String(instance.database.count("select max(id) as n from exports"))}/`;
  const exported = `${exports}part-1-1`;

  await Promise.all([keys.text, exported].map((key) => files.put(key, BYTES.encode(key))));
  keys.nameText(keys.text);

  const batch = db.batch.bind(db);
  const remove = files.delete.bind(files);
  let holding = false;
  const held = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    const results = await batch(...args);

    if (during === "batch" && !holding && withdrawalCommitted(instance, itemId)) {
      holding = true;
      instance.database.exec(HOLD_LIBRARY);
    }

    return results;
  });
  const deleting = t.mock.method(files, "delete", async (...args: Parameters<typeof remove>) => {
    const pending = remove(...args);

    if (during === "delete" && args[0].includes(keys.text)) instance.database.exec(HOLD_LIBRARY);

    await pending;
  });
  const list = files.list.bind(files);
  let exportListed = false;
  const listing = t.mock.method(files, "list", async (...args: Parameters<typeof list>) => {
    const page = await list(...args);

    if (args[0] !== exports) return page;

    if (during === "listing" && !exportListed) instance.database.exec(HOLD_LIBRARY);

    exportListed = true;

    return page;
  });
  const answer = await withdraw();

  held.mock.restore();
  deleting.mock.restore();
  listing.mock.restore();

  const kept = [
    ...(await files.list(`items/${String(itemId)}/`, null, 10)).keys,
    ...(await files.list(exports, null, 10)).keys,
  ];

  instance.database.exec(RELEASE_LIBRARY);

  return { answer, text: keys.text, exported, kept, exportListed };
}
