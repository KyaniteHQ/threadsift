import { sql } from "drizzle-orm";

import { FirstKeptSchema } from "../../../core/contract/item-wire.ts";
import { projectText } from "../../../core/contract/text-projection.ts";
import { DIGEST_SOURCE_COLUMNS } from "../../../core/kernel/digest-stored.ts";
import { WAIT_VIEW_COLUMNS } from "../../../core/kernel/job-waiting.ts";
import { githubRepos, items, searchParts } from "../../../core/kernel/schema.ts";
import { IMAGE_VIEW_COLUMNS } from "../../media/core/media-reads.ts";
import { COMMENT_COUNT_COLUMNS, firstKeptExcerpt } from "../../thread/core/thread-store.ts";

const EXCERPT_CHARACTERS = 640;

const filedText = sql`(select ${searchParts.body} from ${searchParts} where ${searchParts.itemId} = ${items.id} and ${searchParts.kind} = 'post-text' order by ${searchParts.id} limit 1)`;

export const COVER_COLUMNS = {
  language: githubRepos.language,
  description: githubRepos.description,
  excerpt: sql<
    string | null
  >`substr(case when ${items.postTextKey} is null then ${items.postText} else ${filedText} end, 1, ${EXCERPT_CHARACTERS})`.mapWith(
    projectText,
  ),
  firstKept: sql<
    string | null
  >`case when ${items.source} = 'reddit' and nullif(trim(${items.postText}), '') is null and ${items.postTextKey} is null then ${firstKeptExcerpt(EXCERPT_CHARACTERS)} end`.mapWith(
    (value: string) => {
      const { author, text } = FirstKeptSchema.parse(JSON.parse(value));

      return { author, text: projectText(text) } as const;
    },
  ),
};

export const VIEW_INPUT_COLUMNS = {
  ...DIGEST_SOURCE_COLUMNS,
  ...WAIT_VIEW_COLUMNS,
  ...COMMENT_COUNT_COLUMNS,
  ...IMAGE_VIEW_COLUMNS,
};
