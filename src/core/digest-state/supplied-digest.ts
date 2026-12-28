import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { SuppliedDigestSchema } from "../contract/digest-schema.ts";
import type { SuppliedDigest } from "../contract/digest-schema.ts";
import type { Database } from "../kernel/database.ts";
import { parsedJson } from "../kernel/parsed-json.ts";
import { inArray } from "../kernel/sql-expressions.ts";
import { items, suppliedDigests } from "../schema/schema.ts";

export type SuppliedChange =
  | { readonly kind: "replace"; readonly digest: SuppliedDigest }
  | { readonly kind: "keep" }
  | { readonly kind: "drop" };

const KEEP_SUPPLIED: SuppliedChange = { kind: "keep" };

export const DROP_SUPPLIED: SuppliedChange = { kind: "drop" };

export function suppliedChangeOf(
  digest: Readonly<SuppliedDigest> | null | undefined,
): SuppliedChange {
  return digest === null || digest === undefined ? KEEP_SUPPLIED : { kind: "replace", digest };
}

export function readSuppliedDigest(stored: string): SuppliedDigest | null {
  return parsedJson(SuppliedDigestSchema, stored);
}

function suppliedOfItem(itemId: Readonly<SQLWrapper>): SQL {
  return sql`from ${suppliedDigests} where ${suppliedDigests.itemId} = ${itemId}`;
}

export function suppliedIdOf(itemId: Readonly<SQLWrapper> = items.id): SQL<number | null> {
  const held = sql`select ${suppliedDigests.id} ${suppliedOfItem(itemId)}`;

  return sql<number | null>`(${held})`;
}

export function holdsSupplied(itemId: Readonly<SQLWrapper> = items.id): SQL {
  return sql`exists (select 1 ${suppliedOfItem(itemId)})`;
}

export function suppliedRead(db: Database, itemId: number) {
  return db
    .select({
      id: suppliedDigests.id,
      title: suppliedDigests.title,
      topic: suppliedDigests.topic,
      tags: suppliedDigests.tags,
      summary: suppliedDigests.summary,
      keyPoints: suppliedDigests.keyPoints,
      keptComments: suppliedDigests.keptComments,
    })
    .from(suppliedDigests)
    .where(eq(suppliedDigests.itemId, itemId));
}

interface Supplied {
  readonly id: number;
  readonly digest: SuppliedDigest;
}

export function suppliedOf(
  rows: ReadonlyArray<Awaited<ReturnType<typeof suppliedRead>>[number]>,
): Supplied | null {
  const [row] = rows;

  if (row === undefined) return null;

  const { id, ...digest } = row;

  return { id, digest };
}

export async function suppliedDigestOf(db: Database, itemId: number): Promise<Supplied | null> {
  return suppliedOf(await suppliedRead(db, itemId));
}

export function suppliedDropped(db: Database, item: Readonly<SQLWrapper>) {
  return db.delete(suppliedDigests).where(
    inArray(
      suppliedDigests.itemId,
      db
        .select({ id: items.id })
        .from(items)
        .where(sql`${item}`),
    ),
  );
}

export function digestSupplied(
  db: Database,
  item: Readonly<SQLWrapper>,
  { title, topic, tags, summary, keyPoints, keptComments = [] }: Readonly<SuppliedDigest>,
) {
  return [
    suppliedDropped(db, item),
    db.insert(suppliedDigests).select(
      db
        .select({
          id: sql<null>`null`.as("id"),
          itemId: items.id,
          title: sql<string>`${title}`.as("title"),
          topic: sql<string>`${topic}`.as("topic"),
          tags: sql<string>`${JSON.stringify(tags)}`.as("tags"),
          summary: sql<string>`${summary}`.as("summary"),
          keyPoints: sql<string>`${JSON.stringify(keyPoints)}`.as("key_points"),
          keptComments: sql<string>`${JSON.stringify(keptComments)}`.as("kept_comments"),
        })
        .from(items)
        .where(sql`${item}`),
    ),
  ] as const;
}

export function suppliedChanged(
  db: Database,
  item: Readonly<SQLWrapper>,
  change: Readonly<SuppliedChange>,
) {
  switch (change.kind) {
    case "replace":
      return digestSupplied(db, item, change.digest);
    case "keep":
      return [];
    case "drop":
      return [suppliedDropped(db, item)];
    default:
      return change satisfies never;
  }
}
