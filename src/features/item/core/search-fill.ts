import { sql } from "drizzle-orm";

import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import { libraryRead, showsLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { items, searchParts } from "../../../core/schema/schema.ts";
import { searchRebuilt } from "./search-rebuilt.ts";

export async function fillSearch(ports: Readonly<Pick<JobPorts, "db" | "files">>): Promise<void> {
  const { db } = ports;
  const [identity] = await libraryRead(db);
  const unfilled = holdsNoRow(
    db,
    searchParts,
    sql`${searchParts.itemId} = ${items.id} and ${searchParts.kind} = 'site'`,
  );
  const rebuilt = await searchRebuilt(ports, unfilled);

  if (rebuilt === null) return;

  const { writes, holds } = rebuilt;

  await whileOpen(() =>
    heldBatch(db, writes, sql`${showsLibrary(identity?.value ?? "")} and ${holds}`),
  );
}
