import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { eq, sql } from "drizzle-orm";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { itemRevisions, items, jobs } from "../src/core/kernel/schema.ts";
import type { Saved } from "../src/features/item/core/item-rows.ts";
import { beforeBatch } from "./batch-changes.ts";
import type { Instance } from "./instance.ts";
import { storedItem, storedReading } from "./reading-fixtures.ts";

type Database = Instance["core"]["db"];

export const SOON_MS = 30_000;

const HELD_MS = 3_600_000;

const SignInSchema = z.object({ signIn: z.string().default("") });

const AnswerSchema = z.object({
  outcome: z.string().optional(),
  code: z.string().optional(),
  item: z.object({ id: z.number(), revision: z.number() }).optional(),
});

export async function signInOf(instance: Instance): Promise<string> {
  return (await instance.read("GET", "/api/session", SignInSchema)).signIn;
}

export interface Press {
  readonly itemRevision?: number;
  readonly signIn?: string;
  readonly notAfter?: number;
  readonly library?: string;
}

export async function deletePress(
  instance: Instance,
  id: number,
  { itemRevision = 0, signIn, notAfter, library = instance.database.libraryName() }: Press = {},
) {
  const body = {
    itemRevision,
    signIn: signIn ?? (await signInOf(instance)),
    notAfter: notAfter ?? Date.now() + SOON_MS,
  };
  const answer = await instance.send("POST", `/api/items/${String(id)}/delete`, body, {
    [DATABASE_HEADER]: library,
  });

  return { status: answer.status, ...AnswerSchema.parse(JSON.parse(answer.body)) };
}

export async function deleteAnswer(instance: Instance, id: number, press: Press = {}) {
  const { status, outcome, code } = await deletePress(instance, id, press);

  return outcome ?? code ?? String(status);
}

export async function isStored(db: Database, id: number): Promise<boolean> {
  return (await db.$count(items, eq(items.id, id))) === 1;
}

export function beforeItemDelete<Result>(
  t: TestContext,
  db: Database,
  event: () => Promise<void>,
  act: () => Promise<Result>,
): Promise<Result> {
  return beforeBatch(t, db, { holding: 'delete from "items"', event }, act);
}

export async function everyRow(db: Database) {
  const tables = await db
    .select({ name: sql<string>`name` })
    .from(sql`sqlite_master`)
    .where(sql`type = 'table' and name not glob 'sqlite_*' and name not glob '_cf_*'`)
    .orderBy(sql`name`);

  assert.ok(tables.some(({ name }) => name === "items"));

  return Promise.all(
    tables.map(async ({ name }) => ({
      name,
      rows: await db.all(sql`select * from ${sql.identifier(name)}`),
    })),
  );
}

export async function keptByRevision(
  instance: Instance,
  id: number,
  what: string,
  change: () => Promise<void>,
) {
  const { db } = instance.core;
  const { revision: itemRevision } = await storedReading(db, id);

  await change();

  const { revision } = await storedReading(db, id);

  assert.deepEqual(
    await deletePress(instance, id, { itemRevision }),
    { status: 409, code: "item-changed", item: { id, revision } },
    what,
  );
  assert.notEqual(revision, itemRevision, what);
  assert.equal(await isStored(db, id), true, what);
}

export async function heldOpen({ core: { db } }: Instance, id: number, kind: "fetch" | "digest") {
  await db.insert(jobs).values({
    kind,
    itemId: id,
    state: "queued",
    address: kind === "fetch" ? "https://reading.invalid/held" : null,
    nextAttemptAt: Date.now() + HELD_MS,
  });

  return () => db.$count(jobs, sql`item_id = ${id} and kind = ${kind} and state = 'queued'`);
}

export async function raisedBy(
  { core: { db } }: Instance,
  id: number,
  save: () => Promise<Saved | null>,
): Promise<number> {
  const { revision: before } = await storedReading(db, id);
  const saved = await save();
  const { revision } = await storedReading(db, id);

  assert.ok(saved !== null && saved.item.id === id && !saved.created);
  assert.equal(saved.item.revision, revision, "the answer holds the stored revision");

  return revision - before;
}

export function revisionWhenQueued(t: TestContext, { core: { db, jobs: queue } }: Instance) {
  const enqueue = queue.enqueue.bind(queue);
  let stored: ReadonlyArray<typeof itemRevisions.$inferSelect> = [];

  t.mock.method(queue, "enqueue", async (jobIds: ReadonlyArray<number>, delayMs: number) => {
    if (stored.length === 0) stored = await db.select().from(itemRevisions);

    await enqueue(jobIds, delayMs);
  });

  return (id: number) => stored.find(({ itemId }) => itemId === id)?.revision;
}

export function storedLink(db: Database, address: string): Promise<number> {
  const { source, kind, normalizedUrl } = parseLink(address);

  return storedItem(db, { source, kind, normalizedUrl, originalUrl: address });
}
