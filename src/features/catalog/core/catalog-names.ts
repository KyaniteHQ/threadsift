import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { catalogKey, spellingsOf } from "../../../core/contract/catalog-key.ts";
import { itemsTagged } from "../../../core/digest-state/item-tags.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { itemTags, items, tags, topics } from "../../../core/schema/schema.ts";
import { itemsPlaced } from "../../item/core/item-rows.ts";
import type { FiledWords } from "../../item/core/search-rebuilt.ts";

interface NewSpelling {
  readonly from: string;
  readonly to: string;
}

export type Respelled = Readonly<Record<"topics" | "tags", ReadonlyMap<number, NewSpelling>>>;

type NamedEntry = Readonly<{ key: string; name: string }>;

export function entriesOf(names: Iterable<string>): ReadonlyArray<NamedEntry> {
  return Array.from(spellingsOf(names), ([key, name]) => ({ key, name }));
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

export function carriesRespelled({ topics: named, tags: tagged }: Respelled): SQL {
  const tagIds = [...tagged.keys()];

  return sql`(${among(items.topicId, [...named.keys()])} or ${items.id} in (select ${itemTags.itemId} from ${itemTags} where ${among(itemTags.tagId, tagIds)}))`;
}

export function respellingWrites(db: Database, respelled: Respelled) {
  const listed = (names: Respelled["topics"]) =>
    jsonArrays(Array.from(names, ([id, { to }]) => JSON.stringify([id, to])));
  const name = sql`json_extract(named.value, '$[1]')`;
  const id = sql`json_extract(named.value, '$[0]')`;

  return [
    ...listed(respelled.topics).map((list) =>
      db
        .update(topics)
        .set({ name })
        .from(sql`json_each(${list}) as named`)
        .where(eq(topics.id, id)),
    ),
    ...listed(respelled.tags).map((list) =>
      db
        .update(tags)
        .set({ name })
        .from(sql`json_each(${list}) as named`)
        .where(eq(tags.id, id)),
    ),
  ];
}

export function spelledAsStored(table: typeof tags | typeof topics, names: ReadonlyArray<string>) {
  return sql`not exists (select 1 from json_each(${JSON.stringify(entriesOf(names))}) as wanted join ${table} on ${table.key} = json_extract(wanted.value, '$.key') where ${table.name} is not json_extract(wanted.value, '$.name'))`;
}
