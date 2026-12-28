import { sql } from "drizzle-orm";

import { storedLook } from "../../../core/contract/look-contract.ts";
import type { LookValues } from "../../../core/contract/look-contract.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { instanceLook } from "../../../core/schema/schema.ts";

export async function readLook({ db }: Pick<Ports, "db">) {
  const values = new Map(
    (await db.select().from(instanceLook)).map(({ key, value }) => [key, value]),
  );
  return storedLook(values);
}

export async function writeLook(
  { db }: Pick<Ports, "db">,
  values: Readonly<LookValues>,
  initialize: boolean,
) {
  const rows = Object.entries(values).map(([key, value]) => ({ key, value }));
  if (rows.length === 0) return;
  const insert = db.insert(instanceLook).values(rows);
  await (initialize
    ? insert.onConflictDoNothing()
    : evenIfOvertaken(
        insert.onConflictDoUpdate({
          target: instanceLook.key,
          set: { value: sql`excluded.value` },
        }),
      ));
}
