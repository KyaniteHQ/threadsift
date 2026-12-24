import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { asc } from "drizzle-orm";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import {
  OlderSwapResponseSchema,
  ShelfResponseSchema,
} from "../src/core/contract/shelf-contract.ts";
import { DAY_MS, startOfUtcDay } from "../src/core/contract/time-units.ts";
import { databaseIdentity, items } from "../src/core/kernel/schema.ts";
import { atBatch, beforeBatch } from "./batch-changes.ts";
import type { BatchChange } from "./batch-changes.ts";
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

export function shelfAnswer(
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

export interface Press {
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

const OLDER_WRITE = 'set "resurfaced_on"';

export function atOlderWrite<Result>(
  t: TestContext,
  db: Database,
  change: BatchChange,
  act: () => Promise<Result>,
): Promise<Result> {
  return atBatch(t, db, { holding: OLDER_WRITE, change }, act);
}

export function beforeOlderWrite<Result>(
  t: TestContext,
  db: Database,
  event: () => Promise<void>,
  act: () => Promise<Result>,
): Promise<Result> {
  return beforeBatch(t, db, { holding: OLDER_WRITE, event }, act);
}

export async function storedDays(db: Database, day: number) {
  const rows = await db
    .select({ id: items.id, on: items.resurfacedOn })
    .from(items)
    .orderBy(asc(items.id));

  return Object.fromEntries(
    rows.map(({ id, on }) => [id, on === null ? null : (on - day) / DAY_MS]),
  );
}

export async function emptyDay(db: Database): Promise<number | null> {
  const [row] = await db.select({ on: databaseIdentity.noOlderOn }).from(databaseIdentity);

  assert.ok(row);

  return row.on;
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

export const TODAY = startOfUtcDay(Date.now());

export const dayFromToday = (days: number) => TODAY + days * DAY_MS;
