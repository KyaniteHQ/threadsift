import { and, eq, sql } from "drizzle-orm";

import { communityOf } from "../../../core/contract/link-place.ts";
import type { LinkPlace } from "../../../core/contract/link-place.ts";
import { hostOf } from "../../../core/contract/links.ts";
import type { SearchPartKind } from "../../../core/contract/search-contract.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { items, searchParts } from "../../../core/schema/schema.ts";
import { jsonPartColumns, partJson } from "./search.ts";

type SavedLink = Readonly<Pick<LinkPlace, "source" | "normalizedUrl" | "originalUrl">>;

export function linkBodies(link: SavedLink & Readonly<Pick<LinkPlace, "community">>) {
  return { site: hostOf(link.normalizedUrl), community: communityOf(link) };
}

function linkParts(link: SavedLink): ReadonlyArray<string> {
  return Object.entries(linkBodies({ ...link, community: null })).flatMap(([kind, body]) =>
    body === null
      ? []
      : [partJson({ body, folded: searchText(body) }, { u: link.normalizedUrl, k: kind })],
  );
}

export function linkPartWrites(db: Database, links: ReadonlyArray<SavedLink>) {
  const kind = sql<SearchPartKind>`json_extract(part.value, '$.k')`;

  return jsonArrays(links.flatMap((link) => linkParts(link))).map((json) =>
    db.insert(searchParts).select(
      db
        .select(jsonPartColumns(kind))
        .from(sql`json_each(${json}) as part`)
        .crossJoin(items)
        .where(
          and(
            sql`${items.normalizedUrl} = json_extract(part.value, '$.u')`,
            holdsNoRow(db, searchParts, eq(searchParts.itemId, items.id)),
          ),
        ),
    ),
  );
}
