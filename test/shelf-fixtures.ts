import assert from "node:assert/strict";

import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import {
  OlderSwapResponseSchema,
  ShelfResponseSchema,
} from "../src/core/contract/shelf-contract.ts";
import { DAY_MS, startOfUtcDay } from "../src/core/contract/time-units.ts";
import { databaseIdentity, items } from "../src/core/schema/schema.ts";
import type { Instance } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { storedItem } from "./reading-fixtures.ts";

type Database = Instance["core"]["db"];

const RefusedSchema = z.object({ code: z.string().optional() });

export interface Asked {
  readonly reading?: number;
  readonly without?: ReadonlyArray<number>;
  readonly library?: string;
}

function shelfAnswer(
  instance: Instance,
  { reading, without = [], library = instance.database.libraryName() }: Asked = {},
) {
  const query = new URLSearchParams({ without: without.join(",") });

  if (reading !== undefined) query.set("reading", String(reading));

  return instance.send("GET", `/api/shelf?${query.toString()}`, null, {
    [DATABASE_HEADER]: library,
  });
}

export async function shelf(instance: Instance, asked: Asked = {}) {
  const { status, body } = await shelfAnswer(instance, asked);

  assert.equal(status, 200, body);

  return ShelfResponseSchema.parse(JSON.parse(body));
}

export async function older(instance: Instance): Promise<number | null> {
  return (await shelf(instance)).older?.id ?? null;
}

interface Press {
  readonly replaces: number;
  readonly day: number;
  readonly library?: string;
}

export async function swap(
  instance: Instance,
  { library = instance.database.libraryName(), ...press }: Press,
): Promise<number | string> {
  const { status, body } = await instance.send(
    "POST",
    "/api/shelf/older",
    { ...press },
    {
      [DATABASE_HEADER]: library,
    },
  );

  if (status === 200) return OlderSwapResponseSchema.parse(JSON.parse(body)).older.id;

  return RefusedSchema.parse(JSON.parse(body)).code ?? String(status);
}

export async function filled(
  db: Database,
  day: number,
  columns: ReadonlyArray<Readonly<Partial<typeof items.$inferInsert>>>,
) {
  const ids: Array<number> = [];

  await db.delete(items);
  await db.update(databaseIdentity).set({ noOlderOn: null });
  await inOrder([...columns.entries()], async ([at, own]) => {
    ids.push(await storedItem(db, { savedAt: day - 3 * DAY_MS + at, ...own }));
  });

  return ids;
}

export async function onOneDay(run: (today: number) => Promise<void>): Promise<void> {
  const today = startOfUtcDay(Date.now());

  try {
    await run(today);
  } catch (error) {
    const now = startOfUtcDay(Date.now());

    if (now === today) throw error;

    await run(now);
  }
}
