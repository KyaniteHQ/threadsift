import { sql } from "drizzle-orm";

import {
  COVER_CHARACTERS,
  FirstKeptSchema,
  TagNamesSchema,
} from "../../../core/contract/item-wire.ts";
import type { ListItem } from "../../../core/contract/item-wire.ts";
import { DIGEST_SOURCE_COLUMNS } from "../../../core/kernel/digest-stored.ts";
import { HOLDS_CONTENT } from "../../../core/kernel/holds-content.ts";
import { WAIT_VIEW_COLUMNS } from "../../../core/kernel/job-waiting.ts";
import {
  digests,
  githubRepos,
  highlights,
  items,
  itemTags,
  tags,
  xPosts,
} from "../../../core/kernel/schema.ts";
import { IMAGE_VIEW_COLUMNS } from "../../media/core/media-reads.ts";
import { HAS_POST_TEXT, POST_TEXT_HEAD } from "../../thread/core/post-text.ts";
import { COMMENT_COUNT_COLUMNS, firstKeptExcerpt } from "../../thread/core/thread-view-columns.ts";
import { COVER_SOURCE_WINDOW, coverExcerpt, firstHighlightLine } from "./cover-excerpt.ts";

export const ITEM_TAG_ORDER = sql`${itemTags}.rowid`;

export const LIST_CARD_COLUMNS = {
  highlightLine: sql<
    string | null
  >`(select substr(ltrim(${highlights.exact}, char(9,10,11,12,13,32)), 1, ${COVER_CHARACTERS}) from ${highlights} where ${highlights.itemId} = ${items.id} order by ${highlights.createdAt} desc, ${highlights.id} desc limit 1)`.mapWith(
    firstHighlightLine,
  ),
  summary: sql<string | null>`${digests.summary}`,
  tags: sql<string>`(select json_group_array(${tags.name} order by ${ITEM_TAG_ORDER}) from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${digests.itemId})`.mapWith(
    (value: string) => TagNamesSchema.parse(JSON.parse(value)),
  ),
  articleWords: items.articleWords,
  language: githubRepos.language,
  description: githubRepos.description,
  excerpt: sql<
    string | null
  >`substr(${POST_TEXT_HEAD}, 1, min(${COVER_SOURCE_WINDOW + 1}, coalesce((select min(${xPosts.start}) from ${xPosts} where ${xPosts.itemId} = ${items.id} and ${xPosts.role} = 'quoted'), ${COVER_SOURCE_WINDOW + 1})))`,
  firstKept: sql<
    string | null
  >`case when ${items.source} = 'reddit' and not ${HAS_POST_TEXT} then ${firstKeptExcerpt(COVER_SOURCE_WINDOW + 1)} end`.mapWith(
    (value: string): ListItem["firstKept"] => {
      const comment = FirstKeptSchema.parse(JSON.parse(value));
      const text = coverExcerpt(comment.text, "reddit-comment");
      return text === null ? null : { author: comment.author, text };
    },
  ),
};

export const VIEW_INPUT_COLUMNS = {
  linkOnly: sql<boolean>`not ${HOLDS_CONTENT}`.mapWith(Boolean).as("link_only"),
  ...DIGEST_SOURCE_COLUMNS,
  ...WAIT_VIEW_COLUMNS,
  ...COMMENT_COUNT_COLUMNS,
  ...IMAGE_VIEW_COLUMNS,
};
