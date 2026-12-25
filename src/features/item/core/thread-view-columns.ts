import { and, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { REDDIT_KINDS } from "../../../core/contract/item-contract.ts";
import { listed } from "../../../core/schema/schema-checks.ts";
import { items, threadComments, threads } from "../../../core/schema/schema.ts";
import { digestCoversThread, noThreadFor, readGeneration } from "./thread-generation.ts";
import { HIGHLIGHTED_COMMENT } from "./thread-store.ts";

const OF_READ_THREAD = sql`${threadComments.itemId} = ${items.id} and ${threadComments.generation} = (${readGeneration(items.id)}) and ${threadComments.kind} = 'comment'`;

function countComments(condition?: SQL) {
  return sql<number>`(select count(*) from ${threadComments} where ${and(OF_READ_THREAD, condition)})`;
}

const COVERED = digestCoversThread(items.id);

const KEPT = sql`${threadComments.kept} = 1`;

const ELIGIBLE = sql`${threadComments.eligible} = 1`;

export const COMMENT_COUNT_COLUMNS = {
  commentsPublished: sql<boolean>`${COVERED}`.mapWith(Boolean).as("comments_published"),
  commentsReceived: countComments().as("comments_received"),
  commentsShown:
    sql<number>`case when ${COVERED} then ${countComments(or(KEPT, HIGHLIGHTED_COMMENT))} else ${countComments(or(ELIGIBLE, HIGHLIGHTED_COMMENT))} end`.as(
      "comments_shown",
    ),
  commentsKept: sql<number>`case when ${COVERED} then ${countComments(KEPT)} else 0 end`.as(
    "comments_kept",
  ),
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
