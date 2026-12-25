import { sql } from "drizzle-orm";

import { COVER_CHARACTERS, FirstKeptSchema } from "../../../core/contract/item-wire.ts";
import type { Item } from "../../../core/contract/item-wire.ts";
import { DIGEST_SOURCE_COLUMNS, linkedTagNames } from "../../../core/digest-state/digest-stored.ts";
import { WAIT_VIEW_COLUMNS } from "../../../core/jobs/job-waiting.ts";
import { digests, githubRepos, highlights, items } from "../../../core/schema/schema.ts";
import { IMAGE_VIEW_COLUMNS } from "../../media/core/media-reads.ts";
import { coverSources } from "../../thread/core/cover-sources.ts";
import { COMMENT_COUNT_COLUMNS } from "../../thread/core/thread-view-columns.ts";
import {
  COVER_SOURCE_WINDOW,
  coverExcerpt,
  coverExcerptOfPair,
  firstHighlightLine,
} from "./cover-excerpt.ts";
import { HOLDS_CONTENT } from "./holds-content.ts";

const COVER = coverSources(COVER_SOURCE_WINDOW + 1);

export const COVER_COLUMNS = {
  description: githubRepos.description,
  excerpt: sql<string>`json_array(${items.kind}, ${COVER.postText})`.mapWith(coverExcerptOfPair),
  firstKept: COVER.firstKept.mapWith((value: string): Item["firstKept"] => {
    const comment = FirstKeptSchema.parse(JSON.parse(value));
    const text = coverExcerpt(comment.text, "reddit-comment");
    return text === null ? null : { author: comment.author, text };
  }),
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
