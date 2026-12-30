import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import { TITLE_PART_KINDS } from "../../../core/contract/search-contract.ts";
import type { SearchPartKind } from "../../../core/contract/search-contract.ts";
import { takesWholeWord } from "../../../core/contract/search-terms.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { inArray } from "../../../core/kernel/sql-expressions.ts";
import { items, searchParts } from "../../../core/schema/schema.ts";
import { LISTED_COLUMNS, selectItems } from "./item-selection.ts";
import { PART_FACTS } from "./search-part-facts.ts";

const PLACE_BODY_CHARACTERS = 50_000;

const WEIGHT = sql.raw(
  Object.entries(PART_FACTS)
    .map(([kind, { weight }]) => `when '${kind}' then ${String(weight)}`)
    .join(" "),
);

export interface Wanted {
  readonly words: ReadonlyArray<string>;
  readonly queries: ReadonlyArray<string>;
  readonly least: number;
}

export function wordQuery(term: string): string {
  return takesWholeWord(term) ? `"${term}"` : `"${term}"*`;
}

export function everyWord(terms: ReadonlyArray<string>): Wanted {
  return { words: terms, queries: terms.map((term) => wordQuery(term)), least: terms.length };
}

function wantedRows({ queries }: Wanted): SQL {
  return sql`json_each(${JSON.stringify(queries)}) as wanted join search_words on search_words match wanted.value join ${searchParts} on ${searchParts.id} = search_words.rowid`;
}

export function matching(wanted: Wanted): SQL {
  return sql`${items.id} in (select ${searchParts.itemId} from ${wantedRows(wanted)} group by ${searchParts.itemId} having count(distinct wanted.key) >= ${wanted.least})`;
}

export function partMatching(terms: ReadonlyArray<string>): SQL {
  const query = everyWord(terms).queries.join(" ");

  return sql`${searchParts.id} in (select rowid from search_words where search_words match ${query})`;
}

function ranked(db: Database, wanted: Wanted, scope: SQL | undefined): SQL {
  const scoped =
    scope === undefined
      ? sql`1`
      : inArray(searchParts.itemId, db.select({ id: items.id }).from(items).where(scope));

  return sql`(with hit as materialized (select wanted.key as word, ${searchParts.itemId} as item_id, ${searchParts.id} as part, ${searchParts.kind} as kind, bm25(search_words) * (case ${searchParts.kind} ${WEIGHT} end) as score from ${wantedRows(wanted)} where ${scoped}), word_best as (select item_id, part, kind, min(score) as score from hit group by item_id, word), counted as (select item_id, count(*) as matched, sum(score) as score from word_best group by item_id having count(*) >= ${wanted.least}), best as (select * from counted where matched = (select max(matched) from counted) order by score, item_id desc limit ${PAGE_SIZE}), place as (select hit.item_id, part, row_number() over (partition by hit.item_id order by count(*) desc, count(*) < best.matched and ${inArray(sql`kind`, TITLE_PART_KINDS)}, sum(hit.score)) as nth from hit join best on best.item_id = hit.item_id group by part) select best.item_id, best.score, ${searchParts.kind} as kind, iif(length(${searchParts.body}) <= ${PLACE_BODY_CHARACTERS}, ${searchParts.body}, null) as body from best join place on place.item_id = best.item_id and place.nth = 1 join ${searchParts} on ${searchParts.id} = place.part) as ranked`;
}

export function rankedItems(db: Database, wanted: Wanted, scope: SQL | undefined) {
  return selectItems(db, {
    ...LISTED_COLUMNS,
    ranked: {
      kind: sql<SearchPartKind>`ranked.kind`.as("ranked_kind"),
      body: sql<string | null>`ranked.body`.as("ranked_body"),
    },
  })
    .innerJoin(ranked(db, wanted, scope), sql`${items.id} = ranked.item_id`)
    .orderBy(sql`ranked.score, ranked.item_id desc`);
}
