import { and, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { REDDIT_KINDS } from "../../../core/contract/item-contract.ts";
import { listed } from "../../../core/kernel/schema-checks.ts";
import { items, threadComments, threads } from "../../../core/kernel/schema.ts";
import { digestCoversThread, publishedGeneration, readGeneration } from "./thread-generation.ts";
import { commentReadable, keptByDigest, noThreadFor } from "./thread-store.ts";

const OF_READ_THREAD = sql`${threadComments.itemId} = ${items.id} and ${threadComments.generation} = (${readGeneration(items.id)}) and ${threadComments.kind} = 'comment'`;

export function firstKeptExcerpt(characters: number) {
  return sql`(select json_object('author', ${threadComments.author}, 'text', substr(${threadComments.body}, 1, ${characters}))
    from ${threadComments} where ${threadComments.itemId} = ${items.id} and ${threadComments.generation} = (${publishedGeneration(items.id)}) and ${threadComments.kind} = 'comment' and ${threadComments.kept} = 1 and ${threadComments.body} is not null
    order by ${threadComments.position} limit 1)`;
}

function countComments(condition?: SQL) {
  return sql<number>`(select count(*) from ${threadComments} where ${and(OF_READ_THREAD, condition)})`;
}

export const COMMENT_COUNT_COLUMNS = {
  commentsPublished: sql<boolean>`${digestCoversThread(items.id)}`
    .mapWith(Boolean)
    .as("comments_published"),
  commentsReceived: countComments().as("comments_received"),
  commentsShown: countComments(commentReadable()).as("comments_shown"),
  commentsKept: countComments(keptByDigest()).as("comments_kept"),
  commentsReported: sql<
    number | null
  >`(select ${threads.reported} from ${threads} where ${threads.itemId} = ${items.id} and ${threads.generation} = (${readGeneration(items.id)}))`.as(
    "comments_reported",
  ),
};

export const FILLABLE_COLUMNS = {
  fillable: sql<boolean>`(${items.kind} in (${listed(REDDIT_KINDS)}) and ${noThreadFor(items.id)})`
    .mapWith(Boolean)
    .as("fillable"),
};
