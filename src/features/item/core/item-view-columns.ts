import { sql } from "drizzle-orm";

import { COVER_CHARACTERS, FirstKeptSchema } from "../../../core/contract/item-wire.ts";
import type { Item } from "../../../core/contract/item-wire.ts";
import { DIGEST_SOURCE_COLUMNS, linkedTagNames } from "../../../core/kernel/digest-stored.ts";
import { HOLDS_CONTENT } from "../../../core/kernel/holds-content.ts";
import { WAIT_VIEW_COLUMNS } from "../../../core/kernel/job-waiting.ts";
import { digests, githubRepos, highlights, items } from "../../../core/kernel/schema.ts";
import { IMAGE_VIEW_COLUMNS } from "../../media/core/media-reads.ts";
import { HAS_POST_TEXT, POST_TEXT_HEAD, QUOTE_CHAIN_START } from "../../thread/core/post-text.ts";
import { COMMENT_COUNT_COLUMNS, firstKeptExcerpt } from "../../thread/core/thread-view-columns.ts";
import {
  COVER_SOURCE_WINDOW,
  coverExcerpt,
  coverExcerptOfPair,
  firstHighlightLine,
} from "./cover-excerpt.ts";

export const COVER_COLUMNS = {
  description: githubRepos.description,
  excerpt:
    sql<string>`json_array(${items.kind}, substr(${POST_TEXT_HEAD}, 1, min(${COVER_SOURCE_WINDOW + 1}, coalesce(${QUOTE_CHAIN_START}, ${COVER_SOURCE_WINDOW + 1}))))`.mapWith(
      coverExcerptOfPair,
    ),
  firstKept: sql<
    string | null
  >`case when ${items.source} = 'reddit' and not ${HAS_POST_TEXT} then ${firstKeptExcerpt(COVER_SOURCE_WINDOW + 1)} end`.mapWith(
    (value: string): Item["firstKept"] => {
      const comment = FirstKeptSchema.parse(JSON.parse(value));
      const text = coverExcerpt(comment.text, "reddit-comment");
      return text === null ? null : { author: comment.author, text };
    },
  ),
};

export const LIST_CARD_COLUMNS = {
  highlightLine: sql<
    string | null
  >`(select substr(ltrim(${highlights.exact}, char(9,10,11,12,13,32)), 1, ${COVER_CHARACTERS}) from ${highlights} where ${highlights.itemId} = ${items.id} order by ${highlights.createdAt} desc, ${highlights.id} desc limit 1)`.mapWith(
    firstHighlightLine,
  ),
  summary: sql<string | null>`${digests.summary}`,
  tags: linkedTagNames(digests.itemId),
  articleWords: items.articleWords,
  language: githubRepos.language,
  ...COVER_COLUMNS,
};

export const VIEW_INPUT_COLUMNS = {
  linkOnly: sql<boolean>`not ${HOLDS_CONTENT}`.mapWith(Boolean).as("link_only"),
  ...DIGEST_SOURCE_COLUMNS,
  ...WAIT_VIEW_COLUMNS,
  ...COMMENT_COUNT_COLUMNS,
  ...IMAGE_VIEW_COLUMNS,
};
