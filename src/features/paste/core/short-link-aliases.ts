import { and, eq, exists, not, notExists, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { spellingOf } from "../../../core/contract/link-place.ts";
import { parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import type { AliasedItem } from "../../../core/kernel/link-naming.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { itemAliases, items } from "../../../core/schema/schema.ts";
import {
  holdsNoUnfetchedItem,
  itemPromoted,
  itemPromotedAndFetching,
} from "../../item/core/item-renamed.ts";
import type { UnfetchedItem } from "../../item/core/item-renamed.ts";
import { revisionRaisedAt } from "../../item/core/revision-write.ts";

const holder = alias(items, "holder");
const rival = alias(itemAliases, "rival");

export interface ShortLinkAlias {
  readonly shortLink: string;
  readonly stale: Readonly<AliasedItem> | undefined;
}

export function itemAddress({ address, normalizedUrl }: Readonly<AliasedItem>): string {
  return spellingOf({ normalizedUrl, originalUrl: address });
}

function isObserved(
  { address, itemId }: Readonly<Record<"address" | "itemId", Readonly<SQLWrapper>>>,
  stale: Readonly<AliasedItem> | undefined,
) {
  return stale === undefined
    ? sql`0`
    : sql`(${address} = ${stale.address} and ${itemId} = ${stale.id})`;
}

export function holdsAlias(db: Database, shortLink: string, known: Readonly<AliasedItem>) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(itemAliases)
      .innerJoin(items, eq(items.id, itemAliases.itemId))
      .where(
        and(
          eq(itemAliases.normalizedUrl, shortLink),
          isObserved(itemAliases, known),
          eq(items.normalizedUrl, known.normalizedUrl),
        ),
      ),
  );
}

export function holdsNoRival(
  db: Database,
  { shortLink, stale }: Readonly<ShortLinkAlias>,
  { normalizedUrl }: Readonly<Link>,
) {
  const holds = db
    .select({ one: sql`1` })
    .from(holder)
    .where(and(eq(holder.id, rival.itemId), eq(holder.normalizedUrl, normalizedUrl)));

  return notExists(
    db
      .select({ one: sql`1` })
      .from(rival)
      .where(
        and(eq(rival.normalizedUrl, shortLink), not(isObserved(rival, stale)), notExists(holds)),
      ),
  );
}

function unresolvedItemOf({ shortLink, stale }: Readonly<ShortLinkAlias>): UnfetchedItem {
  return stale === undefined
    ? { id: undefined, normalizedUrl: shortLink }
    : { id: stale.id, normalizedUrl: parseLink(stale.address).normalizedUrl };
}

export function holdsNoUnresolvedItem(db: Database, short: Readonly<ShortLinkAlias>) {
  return holdsNoUnfetchedItem(db, unresolvedItemOf(short));
}

export function promotionClosingJobs(
  db: Database,
  short: Readonly<ShortLinkAlias>,
  link: Readonly<Link>,
) {
  return itemPromoted(db, unresolvedItemOf(short), link);
}

export function promotionMovingFirstRead(
  db: Database,
  short: Readonly<ShortLinkAlias>,
  link: Readonly<Link>,
  opening: Parameters<typeof itemPromotedAndFetching>[3],
): Change<OpenedJobs> {
  return itemPromotedAndFetching(db, unresolvedItemOf(short), link, opening);
}

export function aliasRaised(
  db: Database,
  { shortLink, stale }: Readonly<ShortLinkAlias>,
  address: string,
  { normalizedUrl }: Readonly<Link>,
) {
  const named = db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.normalizedUrl, normalizedUrl));
  const rewritten = sql`${isObserved(itemAliases, stale)} and (${itemAliases.address}, ${itemAliases.itemId}) is not (${address}, (${named}))`;

  return revisionRaisedAt(
    db,
    normalizedUrl,
    holdsNoRow(
      db,
      itemAliases,
      sql`${itemAliases.normalizedUrl} = ${shortLink} and not (${rewritten})`,
    ),
  );
}

export function recordAlias(
  db: Database,
  { shortLink, stale }: Readonly<ShortLinkAlias>,
  address: string,
  { normalizedUrl }: Readonly<Link>,
) {
  return db
    .insert(itemAliases)
    .select(
      db
        .select({
          normalizedUrl: sql<string>`${shortLink}`.as("normalized_url"),
          address: sql<string>`${address}`.as("address"),
          itemId: items.id,
        })
        .from(items)
        .where(eq(items.normalizedUrl, normalizedUrl)),
    )
    .onConflictDoUpdate({
      target: itemAliases.normalizedUrl,
      set: { address: sql`excluded.address`, itemId: sql`excluded.item_id` },
      setWhere: isObserved(itemAliases, stale),
    });
}
