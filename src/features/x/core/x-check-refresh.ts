import { and, eq, inArray, notExists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { enqueueRows, openedRows, opening } from "../../../core/kernel/job-rows.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { items, jobs } from "../../../core/kernel/schema.ts";
import { reopenedFetch } from "../../item/core/settle.ts";
import { runStillRunning } from "./x-check-state.ts";
import type { Fence } from "./x-check-state.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";

export type Step = Withdrawn | "superseded";

type Turn<Value> = (value: Value) => Promise<Step>;

const REFRESH_BATCH_ITEMS = 20;

export async function inTurn<Value>(
  values: ReadonlyArray<Value>,
  each: Turn<Value>,
): Promise<Step> {
  const [first, ...rest] = values;

  if (first === undefined) return "withdrawn";

  const step = await each(first);

  return step === "withdrawn" ? inTurn(rest, each) : step;
}

export function refreshTag({ run }: Readonly<Fence>): string {
  return `#daily-check=${run}`;
}

function taggedFetches(db: WithdrawPorts["db"], tag: string, ofItems: SQL) {
  return db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(ofItems, eq(jobs.kind, "fetch"), sql`instr(${jobs.address}, ${tag}) > 0`));
}

async function refreshedGroup(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  fence: Readonly<Fence>,
  now: number,
): Promise<Step> {
  const { db } = ports;
  const tag = refreshTag(fence);
  const writes = itemIds.flatMap((itemId) => [
    reopenedFetch(db, eq(items.id, itemId), null),
    opening(db, {
      kind: "fetch",
      address: sql`${items.originalUrl} || ${tag}`,
      now,
      where: eq(items.id, itemId),
    }),
  ]);
  const unopened = notExists(taggedFetches(db, tag, inArray(jobs.itemId, [...itemIds])));
  const results = await whileOpen(() =>
    heldBatch(db, writes, sql`${runStillRunning(db, fence)} and ${unopened}`),
  );

  if (results === null) return "superseded";

  if (isClosed(results)) return "held";

  await enqueueRows(
    ports,
    itemIds.flatMap((_itemId, index) => openedRows(results, index * 2 + 1, 1)),
  );

  return "withdrawn";
}

export async function refreshedItems(
  ports: Readonly<WithdrawPorts>,
  itemIds: ReadonlyArray<number>,
  fence: Readonly<Fence>,
  now: number,
): Promise<Step> {
  const { db } = ports;

  if (itemIds.length === 0) return "withdrawn";

  const rows = await db
    .select({ itemId: items.id })
    .from(items)
    .where(
      and(
        sql`${items.id} in (select value from json_each(${JSON.stringify(itemIds)}))`,
        notExists(taggedFetches(db, refreshTag(fence), eq(jobs.itemId, items.id))),
      ),
    );
  const unopened = rows.map(({ itemId }) => itemId);
  const groups = Array.from(
    { length: Math.ceil(unopened.length / REFRESH_BATCH_ITEMS) },
    (_, index) => unopened.slice(index * REFRESH_BATCH_ITEMS, (index + 1) * REFRESH_BATCH_ITEMS),
  );

  return inTurn(groups, (group) => refreshedGroup(ports, group, fence, now));
}
