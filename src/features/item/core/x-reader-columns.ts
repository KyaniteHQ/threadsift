import { sql } from "drizzle-orm";

import { FILE_ROUTE } from "../../../core/contract/file-keys.ts";
import { XAttributionSchema } from "../../../core/contract/x-attribution.ts";
import { QuoteChainSchema } from "../../../core/contract/x-post-contract.ts";
import { items, media, xAuthors, xPosts } from "../../../core/schema/schema.ts";

export const X_READER_COLUMNS = {
  xAttribution: sql<
    string | null
  >`(select nullif(json_group_object(${xAuthors.handle}, json_object('displayName', ${xAuthors.displayName}, 'picture', case when ${media.outcome} = 'stored' then ${sql.raw(`'${FILE_ROUTE}'`)} || ${media.fileKey} end)), '{}') from ${xAuthors} left join ${media} on ${media.id} = ${xAuthors.pictureMediaId} and ${media.itemId} = ${xAuthors.itemId} and ${media.role} = 'author-picture' where ${xAuthors.itemId} = ${items.id} and (${xAuthors.displayName} is not null or ${media.outcome} = 'stored'))`
    .mapWith((value) => (value === null ? null : XAttributionSchema.parse(JSON.parse(value))))
    .as("x_attribution"),
  quoteChain:
    sql<string>`(select json_group_array(json_object('id', quoted.id, 'author', quoted.author, 'postedAt', quoted.posted_at, 'start', quoted.start)) from (select * from ${xPosts} where ${xPosts.itemId} = ${items.id} and ${xPosts.role} = 'quoted' order by ${xPosts.position}) as quoted)`
      .mapWith((value) => QuoteChainSchema.parse(JSON.parse(value)))
      .as("quote_chain"),
};
