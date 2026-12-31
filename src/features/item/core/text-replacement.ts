import { and, eq, sql } from "drizzle-orm";

import { REPLACING_TEXT } from "../../../core/contract/fetch-results.ts";
import { INTAKE_JOB_KINDS } from "../../../core/contract/job-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueRows, hasOpenJobOf, openingItemJob } from "../../../core/jobs/job-rows.ts";
import {
  LIBRARY_CHANGED,
  showsLibrary,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { items } from "../../../core/schema/schema.ts";
import { holdsCapturedPage } from "./captured-page.ts";
import { itemRead } from "./item-selection.ts";
import type { ListedItemRow } from "./item-selection.ts";

type Replacement =
  | { readonly kind: "item"; readonly item: ListedItemRow }
  | { readonly kind: "no-item" }
  | LibraryChanged
  | Closed;

async function opened(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  id: number,
  shown: ShownLibrary,
): Promise<Replacement> {
  const { db } = ports;
  const item = eq(items.id, id);
  const offered = and(
    item,
    eq(items.fetch, "shorter"),
    sql`not ${hasOpenJobOf(INTAKE_JOB_KINDS)}`,
    sql`not ${holdsCapturedPage(items.id)}`,
  );
  const written = await heldBatch(
    db,
    [
      openingItemJob(db, {
        kind: "fetch",
        address: sql`${items.originalUrl}`,
        now: Date.now(),
        where: sql`${offered}`,
      }),
      db
        .update(items)
        .set({ fetch: REPLACING_TEXT, reason: null })
        .where(and(item, sql`changes() > 0`)),
      itemRead(db, { id }),
    ] as const,
    showsLibrary(shown),
  );

  if (written === null) return LIBRARY_CHANGED;

  const [jobs, , [read]] = written;

  await enqueueRows(ports, jobs);

  return read === undefined ? { kind: "no-item" } : { kind: "item", item: read };
}

export async function replaceText(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  id: number,
  shown: ShownLibrary,
): Promise<Replacement> {
  return unlessChangedWhileHeld(ports.db, shown, await whileOpen(() => opened(ports, id, shown)));
}
