import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import type { GuardedDeleteRequest } from "../src/core/contract/guarded-delete-contract.ts";
import { items } from "../src/core/schema/schema.ts";
import type { Instance } from "./instance.ts";
import { storedReading } from "./reading-fixtures.ts";

type Database = Instance["core"]["db"];

export const SOON_MS = 30_000;

const SignInSchema = z.object({ signIn: z.string().default("") });

const AnswerSchema = z.object({
  outcome: z.string().optional(),
  code: z.string().optional(),
  item: z.object({ id: z.number(), revision: z.number() }).optional(),
});

export async function signInOf(instance: Instance): Promise<string> {
  return (await instance.read("GET", "/api/session", SignInSchema)).signIn;
}

export interface Press extends Readonly<
  Partial<Pick<GuardedDeleteRequest, "itemRevision" | "signIn" | "notAfter">>
> {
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
