import { and, asc, count, eq, gt, sql } from "drizzle-orm";

import { AI_INPUT_BYTES } from "../../../core/contract/ai-contract.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { WEEKLY_TASK } from "../../../core/contract/proposal-contract.ts";
import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import { MAX_STALE_REQUEUES } from "../../../core/jobs/job-retry.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { aiTasks } from "../../../core/schema/schema.ts";
import { MERGE } from "./merge-kinds.ts";
import type { Sent, SentName } from "./proposal-sent.ts";

const NAME_PAGE = 1000;

type UsedName = SentName & { readonly items: number };

async function usedNames(db: Database, kind: MergeKind): Promise<ReadonlyArray<UsedName>> {
  const { table, itemLink } = MERGE[kind];
  const names: Array<UsedName> = [];
  let after: number | null = 0;

  while (after !== null) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each page starts after the last name of the one before it.
    const page = await db
      .select({ id: table.id, name: table.name, items: count(itemLink.item) })
      .from(table)
      .innerJoin(itemLink.entry.table, eq(itemLink.entry, table.id))
      .where(gt(table.id, after))
      .groupBy(table.id)
      .orderBy(asc(table.id))
      .limit(NAME_PAGE);

    names.push(...page);
    after = page.length < NAME_PAGE ? null : (page.at(-1)?.id ?? null);
  }

  return names;
}

async function newestCheckedId(db: Database, kind: MergeKind): Promise<number> {
  const [row] = await db
    .select({ id: sql<number | null>`max(json_extract(${aiTasks.result}, '$.newestId'))` })
    .from(aiTasks)
    .where(and(eq(aiTasks.kind, WEEKLY_TASK[kind]), eq(aiTasks.state, "done")));

  return row?.id ?? 0;
}

function packed(listed: string) {
  const sent: Array<SentName> = [];
  let bytes = utf8Length(JSON.stringify({ [listed]: sent }));

  const add = ({ id, name }: UsedName, limit = AI_INPUT_BYTES): boolean => {
    const more = utf8Length(JSON.stringify({ id, name })) + (sent.length === 0 ? 0 : 1);

    if (bytes + more > limit) return false;

    sent.push({ id, name });
    bytes += more;

    return true;
  };

  return { sent, add };
}

function proposalsInput(listed: string, used: ReadonlyArray<UsedName>, checkedId: number) {
  const fresh = used.filter(({ id }) => id > checkedId);

  if (used.length < 2 || fresh.length === 0) return null;

  const { sent: fitted, add } = packed(listed);

  for (const name of fresh) {
    if (!add(name, AI_INPUT_BYTES / 2)) break;
  }

  const added = new Set(fitted.map(({ id }) => id));

  for (const name of used
    .filter(({ id }) => !added.has(id))
    .toSorted((one, other) => other.items - one.items || one.id - other.id)) {
    add(name);
  }

  const chosen = new Set(fitted.map(({ id }) => id));
  const leftOut = fresh.find(({ id }) => !chosen.has(id));
  const checked = fresh.filter(({ id }) => leftOut === undefined || id < leftOut.id);
  const newestId = checked.at(-1)?.id ?? checkedId;

  const names = fitted.toSorted((first, second) => first.id - second.id);
  const sent: Sent = { newestId, names };

  return { input: JSON.stringify({ [listed]: names }), sent };
}

export async function readProposalNames(
  db: Database,
  kind: MergeKind,
  { staleRequeues }: Readonly<{ staleRequeues: number }>,
) {
  if (staleRequeues >= MAX_STALE_REQUEUES) return null;

  const [used, checkedId] = await Promise.all([usedNames(db, kind), newestCheckedId(db, kind)]);

  return proposalsInput(MERGE[kind].listed, used, checkedId);
}
