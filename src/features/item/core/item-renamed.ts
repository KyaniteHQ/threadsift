import { eq, isNull, notExists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import type { Link } from "../../../core/contract/links.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { readingStopped } from "./item-reading.ts";

const holder = alias(items, "holder");

export interface UnfetchedItem {
  readonly id: number | undefined;
  readonly normalizedUrl: string;
}

function unfetchedAt({ id, normalizedUrl }: Readonly<UnfetchedItem>): SQL {
  const heldAt =
    id === undefined
      ? eq(items.normalizedUrl, normalizedUrl)
      : sql`${eq(items.id, id)} and ${eq(items.normalizedUrl, normalizedUrl)}`;

  return sql`(${heldAt}) and ${isNull(items.fetchedAt)}`;
}

export function holdsNoUnfetchedItem(db: Database, item: Readonly<UnfetchedItem>) {
  return holdsNoRow(db, items, unfetchedAt(item));
}

function promotable(db: Database, item: Readonly<UnfetchedItem>, normalizedUrl: string): SQL {
  const taken = db
    .select({ one: sql`1` })
    .from(holder)
    .where(eq(holder.normalizedUrl, normalizedUrl));

  return sql`${unfetchedAt(item)} and ${notExists(taken)}`;
}

function renamedSteps(db: Database, where: SQL, { normalizedUrl, kind, source }: Readonly<Link>) {
  return {
    stopped: readingStopped(db, sql`(select ${items.id} from ${items} where ${where})`),
    renamed: db.update(items).set({ normalizedUrl, kind, source }).where(where),
  };
}

export function itemPromoted(db: Database, item: Readonly<UnfetchedItem>, link: Readonly<Link>) {
  const { stopped, renamed } = renamedSteps(db, promotable(db, item, link.normalizedUrl), link);

  return [...stopped, renamed] as const;
}

export interface FetchOpening {
  readonly address: string;
  readonly now: number;
}

export function itemPromotedAndFetching(
  db: Database,
  item: Readonly<UnfetchedItem>,
  link: Readonly<Link>,
  { address, now }: FetchOpening,
): Change<OpenedJobs> {
  const where = promotable(db, item, link.normalizedUrl);
  const { stopped, renamed } = renamedSteps(db, where, link);
  const changed = sql`(${items.source}, ${items.kind}) is not (${link.source}, ${link.kind})`;
  const opening = openingItemJob(db, {
    kind: "fetch",
    address,
    now,
    where: sql`${where} and ${isNull(items.fetch)}`,
  });

  return {
    before: [],
    writes: [...STALE.itemChanged(db, sql`${where} and ${changed}`), ...stopped, opening, renamed],
    read: (resultOf) => resultOf(opening),
  };
}
