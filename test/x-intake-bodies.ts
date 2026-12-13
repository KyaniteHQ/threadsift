import {
  CHECK_QUERIES,
  invocationBudget,
  WITHDRAWALS_PER_INVOCATION,
} from "../src/features/x/core/x-check-budget.ts";
import { LOOKUP_QUERIES, nextLookup } from "../src/features/x/core/x-check-manual.ts";
import type { Looking } from "../src/features/x/core/x-check-manual.ts";
import type { Instance } from "./instance.ts";
import {
  dailyIds,
  deleted,
  plannedDailyStep,
  quotingItem,
  repliedItem,
  textItem,
  textItems,
} from "./x-intake-fixtures.ts";
import {
  HOLD_LIBRARY,
  answeredCheckNow,
  dailyCheckCounts,
  startedCheckNow,
  startedDailyCheck,
} from "./x-intake-rows.ts";
import type { countedDatabaseCalls } from "./x-intake-rows.ts";
import { DIGEST } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

export const contentOf = (statusId: string): string =>
  JSON.stringify(thread([reply(BigInt(statusId) + 1n, statusId)], { id: statusId }));

export const suppliedContent = (statusId: string): string =>
  JSON.stringify(thread([reply(2n, statusId)], { id: statusId }));

export const digestOf = () => ({ ...DIGEST, keptComments: [] });

export const answerOf = (statusId: string) => ({
  content: contentOf(statusId),
  digest: digestOf(),
});

const LONG_TEXT = "a long reply ".repeat(2100);

export function largeThreadOf(statusId: string) {
  const root = BigInt(statusId);
  const entries = Array.from({ length: 100 }, (_, index) =>
    reply(root + BigInt(index + 1), statusId, { text: LONG_TEXT }),
  );

  entries[0] = reply(root + 1n, statusId, { likes: 0 });
  entries[1] = reply(root + 2n, root - 1n, { likes: 999 });
  entries[2] = reply(root + 3n, statusId, { likes: 999, text: " " });
  entries[3] = reply(root + 4n, root + 1n, { text: LONG_TEXT });
  entries[98] = reply(root + 99n, root + 98n, { likes: 0 });
  entries[99] = reply(root + 100n, statusId, { author: "someone", likes: 0 });

  return thread(entries.toReversed(), { id: statusId });
}

export const oversizedAnswerOf = (statusId: string) => ({
  content: JSON.stringify(
    thread(
      Array.from({ length: 20 }, (_, index) =>
        reply(BigInt(statusId) + BigInt(index + 1), statusId, { text: LONG_TEXT.repeat(3) }),
      ),
      { id: statusId },
    ),
  ),
});

async function checkedNow(
  instance: Instance,
  cursor: string | null,
  gone: ReadonlySet<string>,
  { size = Infinity, held = false } = {},
) {
  const sent: Array<string> = [];
  const lookup =
    (hold: boolean): Looking["lookup"] =>
    (ids) => {
      const chunk = ids.slice(0, size);

      sent.push(...chunk);

      if (hold) instance.database.exec(HOLD_LIBRARY);

      return Promise.resolve({ kind: "looked", chunk, absent: chunk.filter((id) => gone.has(id)) });
    };

  startedCheckNow(instance, gone.size + 3, cursor);
  await answeredCheckNow(instance, lookup(held), 1);

  const whileHeld = dailyCheckCounts(instance, 2);

  instance.database.exec("delete from restores where id = 1");
  await answeredCheckNow(instance, lookup(false));

  return { sent, whileHeld, ...dailyCheckCounts(instance, 2) };
}

export async function splitLookup(instance: Instance) {
  const [quoted = ""] = dailyIds(1);
  const roots = dailyIds(99);
  const quoting = quotingItem(instance, roots.at(75) ?? "", [quoted]);
  const item = (query: string) => instance.database.count(query, quoting);

  textItems(instance, roots.toSpliced(75, 1));
  dailyIds(2).forEach((id) => {
    quotingItem(instance, id, [quoted]);
  });

  const { removed, refreshed } = await checkedNow(instance, null, new Set([quoted, ...roots]));

  return {
    removed,
    refreshed,
    absent: item("select count(*) as n from items where id = ? and x_note = 'x-post-absent'"),
    fetches: item("select count(*) as n from jobs where item_id = ? and kind = 'fetch'"),
  };
}

export async function checkNowRuns(instance: Instance) {
  const [before = "", root = "", quoting = "", after = ""] = dailyIds(4);

  textItem(instance, root);
  quotingItem(instance, quoting, [before, root, after]);

  const upgraded = await checkedNow(instance, before, new Set());
  const [floor = "", quoted = "", visible = "", chained = ""] = dailyIds(4);

  quotingItem(instance, visible, [quoted]);
  quotingItem(instance, chained, [visible]);

  const chain = await checkedNow(instance, floor, new Set([quoted]), { size: 1 });
  const [heldFloor = "", ...roots] = dailyIds(4);

  textItems(instance, roots);

  const held = await checkedNow(instance, heldFloor, new Set(roots.slice(0, 2)), { held: true });

  return {
    upgraded: { ...upgraded, expected: [root, quoting, after] },
    chain: { ...chain, expected: [visible, chained, quoted] },
    held: { ...held, expected: roots },
  };
}

export async function supersededPlans(instance: Instance) {
  const [floor = "", absent = "", edited = "", replying = "", answer = ""] = dailyIds(5);
  const items = [textItem(instance, absent), textItem(instance, edited)];
  const count = (query: string) => instance.database.count(query, ...items);

  repliedItem(instance, replying, answer);
  startedDailyCheck(instance, 4);

  const delayed = await plannedDailyStep(instance, [
    ...deleted([absent, answer]),
    { id: edited, action: "rehydrate" },
  ]);
  const manual = await checkedNow(instance, floor, new Set([absent, edited, answer]));

  await delayed();

  const daily = dailyCheckCounts(instance);

  return {
    removed: [manual.removed, daily.removed],
    refreshed: [manual.refreshed, daily.refreshed],
    fetches: count("select count(*) as n from jobs where kind = 'fetch' and item_id in (?, ?)"),
    absent: count(
      "select count(*) as n from items where id in (?, ?) and x_note = 'x-post-absent'",
    ),
  };
}

export async function plannedLookups(
  instance: Instance,
  counted: Awaited<ReturnType<typeof countedDatabaseCalls>>,
) {
  const posts = dailyIds(30);
  const budget = invocationBudget();

  dailyIds(WITHDRAWALS_PER_INVOCATION + 1).forEach((id) => {
    quotingItem(instance, id, posts);
  });

  const looked = async (rest: ReadonlyArray<string>): Promise<ReadonlyArray<number>> => {
    const before = budget.queries();
    const { value, calls } = await counted(() => nextLookup(instance.core.db, rest, budget));

    if (calls > before - budget.queries()) {
      throw new Error("a selection made more calls than it charged");
    }

    if (value.length === 0 || !budget.spend(LOOKUP_QUERIES)) return [calls];

    return [calls, ...(await looked(rest.slice(value.length)))];
  };
  const calls = await looked(posts);

  return {
    posts: posts.length,
    lookups: calls.length - 1,
    used: CHECK_QUERIES - budget.queries(),
    limit: CHECK_QUERIES,
  };
}
