import { sql } from "drizzle-orm";

import {
  FirstKeptSchema,
  type ListItem,
  TagNamesSchema,
} from "../../../core/contract/item-wire.ts";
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
import { COVER_SOURCE_WINDOW, coverExcerpt } from "./cover-excerpt.ts";

const postPart = sql`from ${searchParts} where ${searchParts.itemId} = ${items.id} and ${searchParts.kind} = 'post-text'`;

export const ITEM_TAG_ORDER = sql`${itemTags}.rowid`;

export const LIST_CARD_COLUMNS = {
  highlightLine: sql<
    string | null
  >`(select ${highlights.exact} from ${highlights} where ${highlights.itemId} = ${items.id} order by ${highlights.createdAt} desc, ${highlights.id} desc limit 1)`.mapWith(
    (quote: string) => quote.trim().split(/[\r\n\u2028\u2029]/u, 1)[0] ?? null,
  ),
  summary: sql<string | null>`${digests.digest}`.mapWith((stored: string) => {
    const read = readStoredDigest(stored);
    return isReadableDigest(read) ? read.digest.summary : null;
  }),
  tags: sql<string>`(select json_group_array(${tags.name} order by ${ITEM_TAG_ORDER}) from ${itemTags} join ${tags} on ${tags.id} = ${itemTags.tagId} where ${itemTags.itemId} = ${digests.itemId})`.mapWith(
    (value: string) => TagNamesSchema.parse(JSON.parse(value)),
  ),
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
