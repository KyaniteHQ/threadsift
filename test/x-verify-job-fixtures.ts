import { AsyncLocalStorage } from "node:async_hooks";
import type { TestContext } from "node:test";

import { z } from "zod";

import type { Judged } from "../src/core/contract/x-verdict.ts";
import { XThreadSchema } from "../src/core/contract/x-wire.ts";
import type { XThreadValue } from "../src/core/contract/x-wire.ts";
import { enqueueItemJobs } from "../src/core/kernel/job-rows.ts";
import type { Applied } from "../src/features/x/core/x-check-apply.ts";
import { startingJudged } from "../src/features/x/core/x-verify-state.ts";
import { queuedVerification, savedProgress } from "../src/features/x/core/x-verify-store.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import type { digestOf } from "./x-intake-bodies.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { commentCount, verifyJobStates } from "./x-intake-rows.ts";
import { authored, reply, SECOND_FACT, thread } from "./x-thread-fixtures.ts";

export const valueOf = (statusId: string): XThreadValue => XThreadSchema.parse(authored(statusId));

export const withOneReply = (statusId: string): XThreadValue =>
  XThreadSchema.parse(thread([reply(1_000_000_000_000_000_031n, statusId)], { id: statusId }));

export const allJudged = (value: XThreadValue, verdicts: Judged = {}): Judged => ({
  ...Object.fromEntries([value.post, ...value.replies].map(({ id }) => [id, "verified"] as const)),
  ...startingJudged(value),
  ...verdicts,
});

export async function storedForVerification(
  instance: Instance,
  itemId: number,
  statusId: string,
  value: XThreadValue,
  {
    judged,
    digest = null,
    waiting = false,
  }: Readonly<{
    judged: Judged;
    digest?: string | null;
    waiting?: boolean;
  }>,
): Promise<void> {
  const { db } = instance.core;

  await db.batch([
    ...queuedVerification(db, {
      itemId,
      address: xAddressOf(statusId),
      thread: value,
      digest,
    }),
    savedProgress(db, itemId, 0, judged, value),
  ]);

  if (waiting) return;

  await enqueueItemJobs(instance.core, itemId);
  await until(
    `every x_verify job of Item ${String(itemId)} is done`,
    () => verifyJobStates(instance, itemId),
    (found) => found.length > 0 && found.every(({ state }) => state === "done"),
  );
}

type Withdraw = (...statusIds: ReadonlyArray<string>) => Promise<Applied>;

type Checked = (gone: ReadonlyArray<string>, edited?: ReadonlyArray<string>) => Promise<Applied>;

interface Stored {
  readonly quote?: string;
  readonly followUp?: string;
  readonly replies?: ReadonlyArray<{ readonly id: string; readonly kept: boolean }>;
}

function storedXItem(
  instance: Instance,
  statusId: string,
  { quote, followUp, replies = [] }: Stored,
): number {
  const itemId = insertedXItem(instance, statusId);

  instance.database.exec(
    "insert into threads (item_id, source, generation, follow_up_ids, x_attribution) values (?, 'x', 0, ?, ?)",
    itemId,
    JSON.stringify(followUp === undefined ? [] : [followUp]),
    JSON.stringify([{ quotes: quote === undefined ? [] : [{ id: quote }] }]),
  );
  replies.forEach(({ id, kept }, position) => {
    instance.database.exec(
      "insert into thread_comments (item_id, source, generation, position, id, depth, kind, eligible, kept) values (?, 'x', 0, ?, ?, 0, 'comment', 1, ?)",
      itemId,
      position,
      id,
      Number(kept),
    );
  });

  return itemId;
}

interface Overtaking<Answer> {
  answer?: Promise<Answer>;
}

async function overtaken<Other>(
  t: TestContext,
  instance: Instance,
  withdraw: () => Promise<Applied>,
  overtaking: () => Promise<Other>,
) {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  const first = new AsyncLocalStorage<true>();
  const between: Overtaking<Other> = {};
  const writing = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    if (first.getStore() === true) {
      between.answer ??= first.exit(overtaking);
      await between.answer;
    }

    return batch(...args);
  });

  try {
    return { overtaken: await first.run(true, withdraw), overtaking: await between.answer };
  } finally {
    writing.mock.restore();
  }
}

export async function overlappingWithdrawals(
  t: TestContext,
  instance: Instance,
  withdraw: Withdraw,
) {
  const generationOf = (itemId: number) =>
    instance.database.count("select generation as n from items where id = ?", itemId);
  const raced = (ids: ReadonlyArray<string>, others: ReadonlyArray<string> = ids) =>
    overtaken(
      t,
      instance,
      () => withdraw(...ids),
      () => withdraw(...others),
    );
  const withdrawnOnce = async (statusId: string, stored: Stored, gone: string) => {
    const itemId = storedXItem(instance, statusId, stored);

    return { ...(await raced([gone])), generation: generationOf(itemId) };
  };

  const root = await withdrawnOnce("1000000000000000015", {}, "1000000000000000015");
  const quote = await withdrawnOnce(
    "1000000000000000016",
    { quote: "1000000000000000017" },
    "1000000000000000017",
  );
  const followUp = await withdrawnOnce(
    "1000000000000000018",
    { followUp: "1000000000000000019" },
    "1000000000000000019",
  );
  const keptReply = await withdrawnOnce(
    "1000000000000000020",
    { replies: [{ id: "1000000000000000021", kept: true }] },
    "1000000000000000021",
  );
  const [first, later] = ["1000000000000000023", "1000000000000000024"];
  const replied = storedXItem(instance, "1000000000000000022", {
    replies: [
      { id: first, kept: false },
      { id: later, kept: false },
    ],
  });
  const unkeptReplies = {
    ...(await raced([first, later], [first])),
    replies: commentCount(instance, replied),
  };
  const lone = "1000000000000000026";
  storedXItem(instance, "1000000000000000025", { replies: [{ id: lone, kept: false }] });
  const droppedReply = await raced([lone]);

  return { root, quote, followUp, keptReply, unkeptReplies, droppedReply };
}

export async function publishingRaces(
  t: TestContext,
  instance: Instance,
  checked: Checked,
  digest: Readonly<ReturnType<typeof digestOf>>,
) {
  const count = (query: string, ...values: ReadonlyArray<number | string>) =>
    instance.database.count(query, ...values);
  const published = async (
    statusId: string,
    value: XThreadValue,
    kept: ReadonlyArray<string> = [],
  ) => {
    const [found] = instance.database.rows(
      z.object({ id: z.number() }),
      "select id from items where normalized_url = ?",
      `https://x.com/i/status/${statusId}`,
    );
    const itemId = found?.id ?? insertedXItem(instance, statusId);

    await storedForVerification(instance, itemId, statusId, value, {
      judged: allJudged(
        value,
        Object.fromEntries(value.post.quoted.map(({ id }) => [id, "verified"] as const)),
      ),
      digest: JSON.stringify({ ...digest, keptComments: kept }),
    });
    await until(
      `Item ${String(itemId)} holds its Digest`,
      () => [
        count("select count(*) as n from digests where item_id = ?", itemId),
        count("select count(*) as n from thread_comments where item_id = ? and kept", itemId),
      ],
      ([digests, marked]) => digests === 1 && marked === kept.length,
    );

    return itemId;
  };

  const quoteReplaced = async (root: bigint, replyAuthor: string) => {
    const [statusId, quoted, added] = [String(root), String(root + 1n), String(root + 2n)];
    const plain = XThreadSchema.parse(thread([], { id: statusId }));
    const itemId = await published(statusId, {
      ...plain,
      post: {
        ...plain.post,
        quoted: [{ id: quoted, author: "someone", text: "Quoted", postedAt: null, images: [] }],
      },
    });
    instance.database.exec(
      "insert into highlights (item_id, exact, prefix, suffix, hint, created_at, status, start) values (?, 'root', '', '', 0, 1, 'attached', 0)",
      itemId,
    );
    const replaced = await overtaken(
      t,
      instance,
      () => checked([quoted, added]),
      () =>
        published(
          statusId,
          XThreadSchema.parse(
            thread([reply(root + 2n, statusId, { author: replyAuthor })], { id: statusId }),
          ),
        ),
    );

    return {
      overtaken: replaced.overtaken,
      threads: count("select count(*) as n from threads where item_id = ?", itemId),
      highlights: count("select count(*) as n from highlights where item_id = ?", itemId),
    };
  };

  const digestKeeps = async (root: bigint, keepsGone: boolean) => {
    const statusId = String(root);
    const [gone, survivor] = [String(root + 1n), String(root + 2n)];
    const value = XThreadSchema.parse(
      thread([reply(root + 1n, statusId), reply(root + 2n, statusId, { text: SECOND_FACT })], {
        id: statusId,
      }),
    );
    const itemId = await published(statusId, value);
    const raced = await overtaken(
      t,
      instance,
      () => checked([gone], [statusId]),
      () => published(statusId, value, keepsGone ? [gone, survivor] : [survivor]),
    );

    return {
      overtaken: raced.overtaken,
      digests: count("select count(*) as n from digests where item_id = ?", itemId),
      gone: count(
        "select count(*) as n from thread_comments where item_id = ? and id = ?",
        itemId,
        gone,
      ),
      indexed: count(
        "select count(*) as n from search_parts where item_id = ? and kind = 'comment' and body = ?",
        itemId,
        SECOND_FACT,
      ),
    };
  };

  return {
    quoteBecameFollowUp: await quoteReplaced(1_000_000_000_000_000_300n, "someone"),
    quoteBecameReply: await quoteReplaced(1_000_000_000_000_000_330n, "other"),
    digestKeepsDropped: await digestKeeps(1_000_000_000_000_000_310n, true),
    digestKeepsSurvivor: await digestKeeps(1_000_000_000_000_000_320n, false),
  };
}
