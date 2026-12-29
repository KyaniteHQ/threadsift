import { sql } from "drizzle-orm";

import { storedLook } from "../../../core/contract/look-contract.ts";
import type { LookValues } from "../../../core/contract/look-contract.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { instanceLook } from "../../../core/schema/schema.ts";

type LookRow = typeof instanceLook.$inferSelect;

function lookOf(rows: ReadonlyArray<LookRow>) {
  return storedLook(new Map(rows.map(({ key, value }) => [key, value])));
}

function rowsOf(values: Readonly<LookValues>) {
  return Object.entries(values).map(([key, value]) => ({ key, value }));
}

export async function readLook({ db }: Pick<Ports, "db">) {
  return lookOf(await db.select().from(instanceLook));
}

export async function initializedLook({ db }: Pick<Ports, "db">, values: Readonly<LookValues>) {
  const rows = rowsOf(values);
  if (rows.length === 0) return readLook({ db });
  const [, stored] = await db.batch([
    db.insert(instanceLook).values(rows).onConflictDoNothing(),
    db.select().from(instanceLook),
  ]);
  return lookOf(stored);
}

export async function writeLook({ db }: Pick<Ports, "db">, values: Readonly<LookValues>) {
  const rows = rowsOf(values);
  if (rows.length === 0) return;
  await evenIfOvertaken(
    db
      .insert(instanceLook)
      .values(rows)
      .onConflictDoUpdate({ target: instanceLook.key, set: { value: sql`excluded.value` } }),
  );
}
