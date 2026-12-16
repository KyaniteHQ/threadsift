import { sql } from "drizzle-orm";

import {
  COVER_CHARACTERS,
  FirstKeptSchema,
  TagNamesSchema,
} from "../../../core/contract/item-wire.ts";
import type { ListItem } from "../../../core/contract/item-wire.ts";
import {
  DIGEST_SOURCE_COLUMNS,
  isReadableDigest,
  readStoredDigest,
} from "../../../core/kernel/digest-stored.ts";
import { WAIT_VIEW_COLUMNS } from "../../../core/kernel/job-waiting.ts";
import {
  digests,
  githubRepos,
  highlights,
  items,
  itemTags,
  searchParts,
  tags,
} from "../../../core/kernel/schema.ts";
import { IMAGE_VIEW_COLUMNS } from "../../media/core/media-reads.ts";
import { COMMENT_COUNT_COLUMNS, firstKeptExcerpt } from "../../thread/core/thread-store.ts";
import {
  COVER_PARTS,
  COVER_SOURCE_WINDOW,
  coverExcerpt,
  firstHighlightLine,
} from "./cover-excerpt.ts";

const postPart = sql`from ${searchParts} where ${searchParts.itemId} = ${items.id} and ${searchParts.kind} = 'post-text'`;

export const ITEM_TAG_ORDER = sql`${itemTags}.rowid`;

export const LIST_CARD_COLUMNS = {
  highlightLine: sql<
    string | null
  >`(select substr(ltrim(${highlights.exact}, char(9,10,11,12,13,32)), 1, ${COVER_CHARACTERS}) from ${highlights} where ${highlights.itemId} = ${items.id} order by ${highlights.createdAt} desc, ${highlights.id} desc limit 1)`.mapWith(
    firstHighlightLine,
  ),
  summary: sql<string | null>`${digests.digest}`.mapWith((stored: string) => {
    const read = readStoredDigest(stored);
    return isReadableDigest(read) ? read.digest.summary : null;
  }),
  tags: sql<string>`(select json_group_array(${tags.name} order by ${ITEM_TAG_ORDER}) from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${digests.itemId})`.mapWith(
    (value: string) => TagNamesSchema.parse(JSON.parse(value)),
  ),
  articleWords: items.articleWords,
  language: githubRepos.language,
  description: githubRepos.description,
  excerpt: sql<
    string | null
  >`(select substr(group_concat(piece, '' order by id), 1, ${COVER_SOURCE_WINDOW + 1}) from (select ${searchParts.id} as id, substr(${searchParts.body}, 1, ${COVER_SOURCE_WINDOW + 1}) as piece ${postPart} order by ${searchParts.id} limit ${COVER_PARTS}))`,
  firstKept: sql<
    string | null
  >`case when ${items.source} = 'reddit' and not exists (select 1 ${postPart}) then ${firstKeptExcerpt(COVER_SOURCE_WINDOW + 1)} end`.mapWith(
    (value: string): ListItem["firstKept"] => {
      const comment = FirstKeptSchema.parse(JSON.parse(value));
      const text = coverExcerpt(comment.text, "reddit-comment");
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
