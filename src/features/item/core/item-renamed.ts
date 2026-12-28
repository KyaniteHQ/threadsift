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

function unfetchedAt(shortLink: string): SQL {
  return sql`${eq(items.normalizedUrl, shortLink)} and ${isNull(items.fetchedAt)}`;
}

export function holdsNoUnfetchedItem(db: Database, shortLink: string) {
  return holdsNoRow(db, items, unfetchedAt(shortLink));
}

function promotable(db: Database, shortLink: string, normalizedUrl: string): SQL {
  const taken = db
    .select({ one: sql`1` })
    .from(holder)
    .where(eq(holder.normalizedUrl, normalizedUrl));

  return sql`${unfetchedAt(shortLink)} and ${notExists(taken)}`;
}

function renamedSteps(db: Database, where: SQL, { normalizedUrl, kind, source }: Readonly<Link>) {
  return {
    stopped: readingStopped(db, sql`(select ${items.id} from ${items} where ${where})`),
    renamed: db.update(items).set({ normalizedUrl, kind, source }).where(where),
  };
}

export function itemPromoted(db: Database, shortLink: string, link: Readonly<Link>) {
  const { stopped, renamed } = renamedSteps(
    db,
    promotable(db, shortLink, link.normalizedUrl),
    link,
  );

  return [...stopped, renamed] as const;
}

interface FetchOpening {
  readonly address: string;
  readonly now: number;
}

export function itemPromotedAndFetching(
  db: Database,
  shortLink: string,
  link: Readonly<Link>,
  { address, now }: FetchOpening,
): Change<OpenedJobs> {
  const where = promotable(db, shortLink, link.normalizedUrl);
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
