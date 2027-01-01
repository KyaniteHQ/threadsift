import { asc, desc, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import {
  TAG_IN_USE,
  TAG_USES,
  TOPIC_IN_USE,
  TOPIC_USES,
} from "../../../core/kernel/catalog-uses.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { tags, topics } from "../../../core/schema/schema.ts";
import { CATALOG_NAME_LIMIT } from "./catalog-budget.ts";

function topNames(
  db: Database,
  table: typeof topics | typeof tags,
  inUse: SQL,
  uses: Readonly<SQLWrapper>,
) {
  return db
    .select({ id: sql<number>`${table}.id`.as("id"), name: sql<string>`${table}.name`.as("name") })
    .from(sql`${table}`)
    .where(inUse)
    .orderBy(desc(sql`${uses}`), asc(sql`${table}.id`))
    .limit(CATALOG_NAME_LIMIT);
}

const topicNames = (db: Database) => topNames(db, topics, TOPIC_IN_USE, TOPIC_USES);

const tagNames = (db: Database) => topNames(db, tags, TAG_IN_USE, TAG_USES);

export function catalogReads(db: Database) {
  return [
    topicNames(db),
    tagNames(db),
    db.select({ version: catalogVersion(db) }).from(sql`(select 1)`),
  ] as const;
}

type NameRows = ReadonlyArray<Readonly<{ name: string }>>;

export function catalogOf([topicRows, tagRows, [read]]: readonly [
  topics: NameRows,
  tags: NameRows,
  versions: ReadonlyArray<Readonly<{ version: string }>>,
]) {
  return {
    version: read?.version ?? "",
    topics: topicRows.map(({ name }) => name),
    tags: tagRows.map(({ name }) => name),
  };
}

const idsOf = (names: Readonly<SQLWrapper>) =>
  sql`(select coalesce(group_concat(id), '') from (select id from ${names} order by id))`;

export function catalogVersion(db: Database): SQL<string> {
  return sql<string>`(${idsOf(topicNames(db))} || '|' || ${idsOf(tagNames(db))})`;
}
