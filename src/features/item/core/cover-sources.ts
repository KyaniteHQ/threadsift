import { sql } from "drizzle-orm";

import {
  PART_SEPARATOR,
  QUOTE_MARK,
  QUOTES_NOT_SAVED_NOTE,
} from "../../../core/contract/x-quote-block.ts";
import { items, searchParts, threadComments, xPosts } from "../../../core/schema/schema.ts";
import { publishedGeneration } from "./thread-generation.ts";

const POST_TEXT_PART = sql`from ${searchParts} where ${searchParts.itemId} = ${items.id} and ${searchParts.kind} = 'post-text'`;

const HAS_POST_TEXT = sql<boolean>`exists (select 1 ${POST_TEXT_PART})`;

const POST_TEXT_HEAD = sql<
  string | null
>`coalesce(${items.postText}, (select ${searchParts.body} ${POST_TEXT_PART} order by ${searchParts.id} limit 1))`;

const QUOTES_NOT_SAVED = `${PART_SEPARATOR}${QUOTE_MARK} ${QUOTES_NOT_SAVED_NOTE}`;

const QUOTED_START = sql`(select min(${xPosts.start}) from ${xPosts} where ${xPosts.itemId} = ${items.id} and ${xPosts.role} = 'quoted')`;

const QUOTES_NOT_SAVED_START = sql`(select own.start + own.length from ${xPosts} as own where own.item_id = ${items.id} and own.role = 'post' and substr(${POST_TEXT_HEAD}, own.start + own.length + 1, ${QUOTES_NOT_SAVED.length}) = ${QUOTES_NOT_SAVED} and not exists (select 1 from ${xPosts} as part where part.item_id = own.item_id and part.start = own.start + own.length + ${PART_SEPARATOR.length}))`;

const QUOTE_CHAIN_START = sql<number | null>`coalesce(${QUOTED_START}, ${QUOTES_NOT_SAVED_START})`;

function firstKeptExcerpt(characters: number) {
  return sql`(select json_object('author', ${threadComments.author}, 'text', substr(${threadComments.body}, 1, ${characters}))
    from ${threadComments} where ${threadComments.itemId} = ${items.id} and ${threadComments.generation} = (${publishedGeneration(items.id)}) and ${threadComments.kind} = 'comment' and ${threadComments.kept} = 1 and ${threadComments.body} is not null
    order by ${threadComments.position} limit 1)`;
}

export function coverSources(characters: number) {
  return {
    postText: sql<
      string | null
    >`substr(${POST_TEXT_HEAD}, 1, min(${characters}, coalesce(${QUOTE_CHAIN_START}, ${characters})))`,
    firstKept: sql<
      string | null
    >`case when ${items.source} = 'reddit' and not ${HAS_POST_TEXT} then ${firstKeptExcerpt(characters)} end`,
  };
}
