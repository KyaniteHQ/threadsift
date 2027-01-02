import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { exactQuotes, mayHoldFormula } from "../../../core/contract/exact-quotes.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { highlights, items, threadComments } from "../../../core/schema/schema.ts";
import { readGeneration } from "./thread-generation.ts";

const TEXT_READ_BYTES = 200_000;

const NEWEST = sql`(select newest.id from ${highlights} as newest where newest.item_id = ${highlights.itemId} order by newest.created_at desc, newest.id desc limit 1)`;

const BODY = sql`iif(${highlights.commentId} is null, ${items.postText}, (select ${threadComments.body} from ${threadComments} where ${threadComments.itemId} = ${items.id} and ${threadComments.generation} = ${readGeneration(items.id)} and ${threadComments.id} = ${highlights.commentId}))`;

interface Candidate {
  readonly id: number;
  readonly text: string | null;
}

interface Asked {
  readonly highlights: ReadonlyArray<Candidate>;
  readonly newestOfItems: ReadonlyArray<Candidate>;
}

export interface Quote {
  readonly saved: string;
  readonly shown: string;
}

export interface ShownQuotes {
  readonly byHighlight: ReadonlyMap<number, Quote>;
  readonly newestOfItem: ReadonlyMap<number, string>;
}

function mayHold(candidates: ReadonlyArray<Candidate>): ReadonlyArray<number> {
  return candidates.flatMap(({ id, text }) => (text !== null && mayHoldFormula(text) ? [id] : []));
}

function quoteRows(db: Database, asked: SQL) {
  return db
    .select({
      id: highlights.id,
      itemId: highlights.itemId,
      commentId: highlights.commentId,
      exact: highlights.exact,
      start: highlights.start,
      source: items.source,
      isNewest: sql<boolean>`${highlights.id} = ${NEWEST}`.mapWith(Boolean),
    })
    .from(highlights)
    .innerJoin(items, eq(items.id, highlights.itemId))
    .where(asked);
}

function quotedTexts(db: Database, asked: SQL) {
  const sized = sql`select min(${highlights.id}) as id, octet_length(${BODY}) as bytes from ${highlights} join ${items} on ${items.id} = ${highlights.itemId} where ${asked} group by ${highlights.itemId}, ${highlights.commentId}`;
  const within = sql`select id from (select id, sum(bytes) over (order by bytes, id) as total from (${sized})) where total <= ${TEXT_READ_BYTES}`;

  return db
    .select({
      itemId: highlights.itemId,
      commentId: highlights.commentId,
      body: sql<string>`${BODY}`,
    })
    .from(highlights)
    .innerJoin(items, eq(items.id, highlights.itemId))
    .where(sql`${highlights.id} in (${within})`);
}

export async function shownQuotes(db: Database, asking: Asked): Promise<ShownQuotes> {
  const byHighlight = new Map<number, Quote>();
  const newestOfItem = new Map<number, string>();
  const highlightIds = mayHold(asking.highlights);
  const newestOfItems = mayHold(asking.newestOfItems);

  if (highlightIds.length + newestOfItems.length === 0) return { byHighlight, newestOfItem };

  const asked = sql`(${among(highlights.id, highlightIds)} or (${among(highlights.itemId, newestOfItems)} and ${highlights.id} = ${NEWEST})) and ${highlights.status} = 'attached' and instr(${BODY}, ${highlights.exact}) = 0 and (${highlights.commentId} is not null or ${items.source} <> 'x')`;
  const [quotes, texts] = await db.batch([quoteRows(db, asked), quotedTexts(db, asked)]);
  const textsOf = Map.groupBy(texts, ({ itemId }) => itemId);

  for (const [itemId, rows] of Map.groupBy(quotes, (quote) => quote.itemId)) {
    const [first] = rows;

    if (first === undefined) continue;

    const own = textsOf.get(itemId) ?? [];
    const exactQuote = exactQuotes({
      source: first.source,
      postText: own.find(({ commentId }) => commentId === null)?.body ?? null,
      comments: own.flatMap(({ commentId, body }) =>
        commentId === null ? [] : [{ kind: "comment", id: commentId, body }],
      ),
    });

    for (const { id, commentId, exact, start, isNewest } of rows) {
      const shown = exactQuote(commentId, exact, start);

      byHighlight.set(id, { saved: exact, shown });
      if (isNewest) newestOfItem.set(itemId, shown);
    }
  }

  return { byHighlight, newestOfItem };
}
