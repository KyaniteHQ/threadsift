import { isNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Link } from "../../../core/contract/links.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { readingStopped } from "./item-reading.ts";

function renamedSteps(db: Database, where: SQL, { normalizedUrl, kind, source }: Readonly<Link>) {
  return {
    stopped: readingStopped(db, sql`(select ${items.id} from ${items} where ${where})`),
    renamed: db.update(items).set({ normalizedUrl, kind, source }).where(where),
  };
}

export function renamedItem(db: Database, where: SQL, link: Readonly<Link>) {
  const { stopped, renamed } = renamedSteps(db, where, link);

  return [...stopped, renamed] as const;
}

export function renamedAndFetching(
  db: Database,
  where: SQL,
  link: Readonly<Link>,
  { address, now }: Readonly<{ address: string; now: number }>,
): Change<OpenedJobs> {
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
