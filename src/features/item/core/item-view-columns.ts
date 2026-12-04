import { sql } from "drizzle-orm";

import { FirstKeptSchema, type ListItem } from "../../../core/contract/item-wire.ts";
import { DIGEST_SOURCE_COLUMNS } from "../../../core/kernel/digest-stored.ts";
import { WAIT_VIEW_COLUMNS } from "../../../core/kernel/job-waiting.ts";
import { githubRepos, items, searchParts } from "../../../core/kernel/schema.ts";
import { IMAGE_VIEW_COLUMNS } from "../../media/core/media-reads.ts";
import { COMMENT_COUNT_COLUMNS, firstKeptExcerpt } from "../../thread/core/thread-store.ts";
import { COVER_SOURCE_WINDOW, coverExcerpt } from "./cover-excerpt.ts";

const postPart = sql`from ${searchParts} where ${searchParts.itemId} = ${items.id} and ${searchParts.kind} = 'post-text'`;

export const COVER_COLUMNS = {
  language: githubRepos.language,
  description: githubRepos.description,
  excerpt: sql<
    string | null
  >`(select substr(${searchParts.body}, 1, ${COVER_SOURCE_WINDOW + 1}) ${postPart} order by ${searchParts.id} limit 1)`,
  firstKept: sql<
    string | null
  >`case when ${items.source} = 'reddit' and not exists (select 1 ${postPart}) then ${firstKeptExcerpt(COVER_SOURCE_WINDOW + 1)} end`.mapWith(
    (value: string): ListItem["firstKept"] => {
      const comment = FirstKeptSchema.parse(JSON.parse(value));
      const text = coverExcerpt(comment.text, false);
      return text === null ? null : { author: comment.author, text };
    },
  ),
};

export const VIEW_INPUT_COLUMNS = {
  ...DIGEST_SOURCE_COLUMNS,
  ...WAIT_VIEW_COLUMNS,
  ...COMMENT_COUNT_COLUMNS,
  ...IMAGE_VIEW_COLUMNS,
};
