import { and, desc, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { TAG_USES, TOPIC_USES } from "../../../core/kernel/catalog-uses.ts";
import { selectById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  UninitializedDatabase,
  catalogVersion,
  tags,
  topics,
} from "../../../core/schema/schema.ts";
import { CATALOG_NAME_LIMIT } from "./catalog-budget.ts";

function catalogVersionRow(db: Database) {
  return selectById(db.select({ version: catalogVersion.version }), catalogVersion, 1);
}

export const CATALOG_VERSION = sql<number>`(select version from ${catalogVersion} where id = 1)`;

function versionOf(rows: ReadonlyArray<Readonly<{ version: number }>>): number {
  const [row] = rows;

  if (row === undefined) throw new UninitializedDatabase("catalog_version");

  return row.version;
}

function topNames(db: Database, table: Readonly<SQLWrapper>, uses: Readonly<SQLWrapper>) {
  return db
    .select({ name: sql<string>`${table}.name` })
    .from(sql`${table}`)
    .orderBy(desc(sql`${uses}`), sql`${table}.id`)
    .limit(CATALOG_NAME_LIMIT);
}

export function catalogReads(db: Database) {
  return [
    catalogVersionRow(db),
    topNames(db, topics, TOPIC_USES),
    topNames(db, tags, TAG_USES),
  ] as const;
}

type NameRows = ReadonlyArray<Readonly<{ name: string }>>;

export function catalogOf([version, topicNames, tagNames]: readonly [
  version: ReadonlyArray<Readonly<{ version: number }>>,
  topics: NameRows,
  tags: NameRows,
]) {
  return {
    version: versionOf(version),
    topics: topicNames.map(({ name }) => name),
    tags: tagNames.map(({ name }) => name),
  };
}

export type Catalog = ReturnType<typeof catalogOf>;

export async function readCatalog(db: Database): Promise<Catalog> {
  return catalogOf(await db.batch(catalogReads(db)));
}

export function bumpVersion(db: Database) {
  return db
    .update(catalogVersion)
    .set({ version: sql`${catalogVersion.version} + changes()` })
    .where(and(eq(catalogVersion.id, 1), sql`changes() > 0`));
}
