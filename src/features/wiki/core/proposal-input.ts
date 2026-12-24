import { and, asc, count, eq, gt, sql } from "drizzle-orm";

import { AI_INPUT_BYTES } from "../../../core/contract/ai-contract.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { WEEKLY_TASK } from "../../../core/contract/proposal-contract.ts";
import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { aiTasks } from "../../../core/kernel/schema.ts";
import { MERGE } from "./merge-kinds.ts";
import type { Sent, SentName } from "./proposal-sent.ts";

const NAME_PAGE = 1000;

type UsedName = SentName & { readonly items: number };

async function usedNames(
  db: Database,
  kind: MergeKind,
  after = 0,
): Promise<ReadonlyArray<UsedName>> {
  const { table, itemLink } = MERGE[kind];

  const page = await db
    .select({ id: table.id, name: table.name, items: count(itemLink.item) })
    .from(table)
    .innerJoin(itemLink.entry.table, eq(itemLink.entry, table.id))
    .where(gt(table.id, after))
    .groupBy(table.id)
    .orderBy(asc(table.id))
    .limit(NAME_PAGE);

  const last = page.at(-1);

  if (last === undefined || page.length < NAME_PAGE) return page;

  return [...page, ...(await usedNames(db, kind, last.id))];
}

async function newestCheckedId(db: Database, kind: MergeKind): Promise<number> {
  const [row] = await db
    .select({ id: sql<number | null>`max(json_extract(${aiTasks.result}, '$.newestId'))` })
    .from(aiTasks)
    .where(and(eq(aiTasks.kind, WEEKLY_TASK[kind]), eq(aiTasks.state, "done")));

  return row?.id ?? 0;
}

function fitting(listed: string, ordered: ReadonlyArray<UsedName>): ReadonlyArray<SentName> {
  const sent: Array<SentName> = [];
  let bytes = utf8Length(JSON.stringify({ [listed]: sent }));

  for (const { id, name } of ordered) {
    const more = utf8Length(JSON.stringify({ id, name })) + (sent.length === 0 ? 0 : 1);

    if (bytes + more <= AI_INPUT_BYTES) {
      sent.push({ id, name });
      bytes += more;
    }
  }

  return sent;
}

function proposalsInput(listed: string, used: ReadonlyArray<UsedName>, checkedId: number) {
  const isNew = ({ id }: UsedName) => id > checkedId;

  if (used.length < 2 || !used.some((name) => isNew(name))) return null;

  const names = fitting(
    listed,
    used.toSorted(
      (first, second) =>
        Number(isNew(second)) - Number(isNew(first)) ||
        second.items - first.items ||
        first.id - second.id,
    ),
  ).toSorted((first, second) => first.id - second.id);

  const newestId = used.reduce((newest, { id }) => Math.max(newest, id), 0);
  const sent: Sent = { newestId, names };

  return { input: JSON.stringify({ [listed]: names }), sent };
}

export async function readProposalNames(db: Database, kind: MergeKind) {
  const [used, checkedId] = await Promise.all([usedNames(db, kind), newestCheckedId(db, kind)]);

  return proposalsInput(MERGE[kind].listed, used, checkedId);
}
