import { sql } from "drizzle-orm";

import { COVER_CHARACTERS } from "../../../core/contract/item-wire.ts";
import { DIGEST_SOURCE_COLUMNS, linkedTagNames } from "../../../core/digest-state/digest-stored.ts";
import { WAIT_VIEW_COLUMNS } from "../../../core/jobs/job-waiting.ts";
import { githubRepos, highlights, items } from "../../../core/schema/schema.ts";
import { COVER_SOURCE_WINDOW, coverExcerptOfPair, firstHighlightLine } from "./cover-excerpt.ts";
import { coverPostText } from "./cover-sources.ts";
import { HOLDS_CONTENT } from "./holds-content.ts";
import { IMAGE_VIEW_COLUMNS } from "./media-reads.ts";
import { COMMENT_COUNT_COLUMNS } from "./thread-view-columns.ts";

const COVER_POST_TEXT = coverPostText(COVER_SOURCE_WINDOW + 1);

export const LIST_CARD_COLUMNS = {
  highlightLine: sql<
    string | null
  >`(select substr(ltrim(${highlights.exact}, char(9,10,11,12,13,32)), 1, ${COVER_CHARACTERS}) from ${highlights} where ${highlights.itemId} = ${items.id} order by ${highlights.createdAt} desc, ${highlights.id} desc limit 1)`.mapWith(
    firstHighlightLine,
  ),
  tags: linkedTagNames(items.id),
  language: githubRepos.language,
  description: githubRepos.description,
  excerpt: sql<string>`json_array(${items.kind}, ${COVER_POST_TEXT})`.mapWith(coverExcerptOfPair),
};

export const VIEW_INPUT_COLUMNS = {
  lostHighlights:
    sql<number>`(select count(*) from ${highlights} where ${highlights.itemId} = ${items.id} and ${highlights.status} <> 'attached')`.as(
      "lost_highlights",
    ),
  linkOnly: sql<boolean>`not ${HOLDS_CONTENT}`.mapWith(Boolean).as("link_only"),
  ...DIGEST_SOURCE_COLUMNS,
  ...WAIT_VIEW_COLUMNS,
  ...COMMENT_COUNT_COLUMNS,
  ...IMAGE_VIEW_COLUMNS,
};
