import { sql } from "drizzle-orm";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import { itemsTagged } from "../../../core/digest-state/item-tags.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { tags, topics } from "../../../core/schema/schema.ts";
import { itemsPlaced } from "../../item/core/item-rows.ts";
import type { FiledWords } from "../../item/core/search-rebuilt.ts";

type NamedEntry = Readonly<{ key: string; name: string }>;

export function entriesOf(names: Iterable<string>): ReadonlyArray<NamedEntry> {
  const entries = new Map<string, NamedEntry>();

  for (const name of names) {
    const key = catalogKey(name);

    if (!entries.has(key)) entries.set(key, { key, name });
  }

  return [...entries.values()];
}

function namedRows(db: Database, names: ReadonlyArray<string>) {
  return db
    .select({
      id: sql<null>`null`.as("id"),
      key: sql<string>`json_extract(value, '$.key')`.as("key"),
      name: sql<string>`json_extract(value, '$.name')`.as("name"),
    })
    .from(sql`json_each(${JSON.stringify(entriesOf(names))})`)
    .where(sql`1`);
}

export function filingWrites(db: Database, rows: ReadonlyArray<Omit<FiledWords, "title">>) {
  const topicNames = rows.flatMap(({ topic }) => topic ?? []);
  const tagNames = rows.flatMap((row) => row.tags);
  const lists = jsonArrays(
    rows.map((row) =>
      JSON.stringify({
        id: row.id,
        topic: row.topic === null ? null : catalogKey(row.topic),
        tags: entriesOf(row.tags).map(({ key }) => key),
      }),
    ),
  );

  return [
    db.insert(topics).select(namedRows(db, topicNames)).onConflictDoNothing({ target: topics.key }),
    db.insert(tags).select(namedRows(db, tagNames)).onConflictDoNothing({ target: tags.key }),
    ...lists.map((list) => itemsPlaced(db, list)),
    ...lists.flatMap((list) => itemsTagged(db, list)),
  ];
}

export function spelledAsStored(table: typeof tags | typeof topics, names: ReadonlyArray<string>) {
  return sql`not exists (select 1 from json_each(${JSON.stringify(entriesOf(names))}) as wanted join ${table} on ${table.key} = json_extract(wanted.value, '$.key') where ${table.name} is not json_extract(wanted.value, '$.name'))`;
}
