import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { linkedTagIds } from "../../../core/digest-state/digest-stored.ts";
import { itemTagsMerged } from "../../../core/digest-state/item-tags.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { statementsOf, together, written } from "../../../core/library-hold/change.ts";
import { items, itemTags, tags as tagRows } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { itemTagsIndexed } from "../../item/core/search-tags.ts";
import type { TagParts } from "../../item/core/search-tags.ts";
import { relatedOfItemsDropped } from "../../related/core/related-links-dropped.ts";
import type { Side } from "./merge-unit.ts";

export const REWRITE_UNIT_ITEMS = 100;

interface RewriteUnit {
  readonly itemIds: ReadonlyArray<number>;
  readonly last: number;
  readonly moving: SQL;
  readonly writes: ReadonlyArray<BatchItem<"sqlite">>;
}

interface LinkedTag {
  readonly itemId: number;
  readonly tagId: number;
  readonly name: string;
}

function linkedTags(db: Database, tagId: number, after: number) {
  const linked = db
    .select({ itemId: itemTags.itemId })
    .from(itemTags)
    .where(and(eq(itemTags.tagId, tagId), gt(itemTags.itemId, after)))
    .orderBy(asc(itemTags.itemId))
    .limit(REWRITE_UNIT_ITEMS);

  return db
    .select({ itemId: itemTags.itemId, tagId: itemTags.tagId, name: tagRows.name })
    .from(itemTags)
    .innerJoin(tagRows, eq(tagRows.id, itemTags.tagId))
    .where(inArray(itemTags.itemId, linked))
    .orderBy(asc(itemTags.itemId), asc(itemTags.tagId));
}

function linksUnchanged(links: ReadonlyArray<Readonly<LinkedTag>>, itemIds: ReadonlyArray<number>) {
  const seen = itemIds.map((id) => ({
    id,
    tagIds: JSON.stringify(links.flatMap((link) => (link.itemId === id ? [link.tagId] : []))),
  }));
  const held = sql`select json_extract(seen.value, '$.id') from json_each(${JSON.stringify(seen)}) as seen where ${linkedTagIds(sql`json_extract(seen.value, '$.id')`)} = json_extract(seen.value, '$.tagIds')`;

  return (column: Readonly<SQLWrapper>) => sql`${column} in (${held})`;
}

function mergedTagNames(
  links: ReadonlyArray<Readonly<LinkedTag>>,
  { from, into }: Readonly<{ from: Side; into: Side }>,
): ReadonlyArray<TagParts> {
  const byItem = Map.groupBy(links, ({ itemId }) => itemId);

  return [...byItem].flatMap(([itemId, held]) =>
    held.some(({ tagId }) => tagId === from.id)
      ? [
          {
            itemId,
            names: [
              ...held
                .filter(({ tagId }) => tagId !== from.id && tagId !== into.id)
                .map(({ name }) => name),
              into.name,
            ],
          },
        ]
      : [],
  );
}

function tagMoves(
  db: Database,
  { loser, survivor }: Readonly<{ loser: number; survivor: number }>,
  within: (column: Readonly<SQLWrapper>) => SQL,
  parts: ReadonlyArray<TagParts>,
) {
  return [
    ...itemTagsIndexed(db, parts, within(items.id)),
    ...itemTagsMerged(db, { loser, survivor }, within),
  ];
}

export async function readRewrite(
  db: Database,
  { from, into, after }: Readonly<{ from: Side; into: Side; after: number }>,
): Promise<RewriteUnit> {
  const links = await linkedTags(db, from.id, after);
  const itemIds = [...new Set(links.map(({ itemId }) => itemId))];

  const unchanged = linksUnchanged(links, itemIds);
  const moving = sql`select ${itemTags.itemId} from ${itemTags} where ${itemTags.tagId} = ${from.id} and ${unchanged(itemTags.itemId)}`;

  return {
    itemIds,
    last: itemIds.at(-1) ?? 0,
    moving: sql`(select count(*) from (${moving}))`,
    writes: statementsOf(
      together({
        related: relatedOfItemsDropped(db, moving),
        moves: written([
          ...STALE.itemChanged(db, sql`${items.id} in (${moving})`),
          ...tagMoves(
            db,
            { loser: from.id, survivor: into.id },
            unchanged,
            mergedTagNames(links, { from, into }),
          ),
        ]),
      }),
    ),
  };
}
