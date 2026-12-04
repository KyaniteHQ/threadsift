import { sql } from "drizzle-orm";

import { SHARED_LOOK } from "../../../core/contract/look-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { instanceLook } from "../../../core/kernel/schema.ts";

export async function readLook({ db }: Pick<Ports, "db">) {
  const values = new Map(
    (await db.select().from(instanceLook)).map(({ key, value }) => [key, value]),
  );
  return Object.fromEntries(
    SHARED_LOOK.flatMap((row) => {
      const stored = values.get(row.key);
      if (stored === undefined) return [];
      const value = row.options.find((option) => option.id === stored)?.id ?? row.default;
      return [[row.key, value] as const];
    }),
  );
}

export async function writeLook(
  { db }: Pick<Ports, "db">,
  values: Readonly<Record<string, string>>,
  initialize: boolean,
) {
  const rows = Object.entries(values).map(([key, value]) => ({ key, value }));
  if (rows.length === 0) return;
  const insert = db.insert(instanceLook).values(rows);
  await (initialize
    ? insert.onConflictDoNothing()
    : insert.onConflictDoUpdate({ target: instanceLook.key, set: { value: sql`excluded.value` } }));
}
