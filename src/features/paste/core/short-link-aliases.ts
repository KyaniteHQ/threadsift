import { and, eq, exists, isNull, not, notExists, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { spellingOf } from "../../../core/contract/link-place.ts";
import { parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import type { AliasedItem } from "../../../core/kernel/link-naming.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { itemAliases, itemRevisions, items } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { readingStopped } from "../../item/core/item-reading.ts";
import { renamedItem } from "../../item/core/item-rows.ts";
import { revisionRaised } from "../../item/core/revision-write.ts";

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

function unresolvedItemAt({ shortLink, stale }: Readonly<ShortLinkAlias>) {
  const heldAt =
    stale === undefined
      ? eq(items.normalizedUrl, shortLink)
      : sql`${eq(items.id, stale.id)} and ${eq(items.normalizedUrl, parseLink(stale.address).normalizedUrl)}`;

  return sql`(${heldAt}) and ${isNull(items.fetchedAt)}`;
}

export function holdsNoUnresolvedItem(db: Database, short: Readonly<ShortLinkAlias>) {
  return holdsNoRow(db, items, unresolvedItemAt(short));
}

function promotableUnresolvedItem(
  db: Database,
  short: Readonly<ShortLinkAlias>,
  normalizedUrl: string,
) {
  const taken = db
    .select({ one: sql`1` })
    .from(holder)
    .where(eq(holder.normalizedUrl, normalizedUrl));

  return sql`${unresolvedItemAt(short)} and ${notExists(taken)}`;
}

function promotion(db: Database, short: Readonly<ShortLinkAlias>, link: Readonly<Link>) {
  const promotable = promotableUnresolvedItem(db, short, link.normalizedUrl);

  return {
    promotable,
    closing: readingStopped(db, sql`(select ${items.id} from ${items} where ${promotable})`),
    promoting: renamedItem(db, promotable, link),
  };
}

export function promotionClosingJobs(
  db: Database,
  short: Readonly<ShortLinkAlias>,
  link: Readonly<Link>,
) {
  const { closing, promoting } = promotion(db, short, link);

  return [...closing, promoting] as const;
}

export function promotionMovingFirstRead(
  db: Database,
  short: Readonly<ShortLinkAlias>,
  link: Readonly<Link>,
  { address, now }: Readonly<{ address: string; now: number }>,
): Change<OpenedJobs> {
  const { promotable, closing, promoting } = promotion(db, short, link);
  const changed = sql`(${items.source}, ${items.kind}) is not (${link.source}, ${link.kind})`;

  const opening = openingItemJob(db, {
    kind: "fetch",
    address,
    now,
    where: sql`${promotable} and ${isNull(items.fetch)}`,
  });

  return {
    before: [],
    writes: [
      ...STALE.itemChanged(db, sql`${promotable} and ${changed}`),
      ...closing,
      opening,
      promoting,
    ],
    read: (resultOf) => resultOf(opening),
  };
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
  const rewritten = sql`${isObserved(itemAliases, stale)} and (${itemAliases.address}, ${itemAliases.itemId}) is not (${address}, ${itemRevisions.itemId})`;

  return revisionRaised(
    db,
    sql`${itemRevisions.itemId} = (${named}) and ${holdsNoRow(db, itemAliases, sql`${itemAliases.normalizedUrl} = ${shortLink} and not (${rewritten})`)}`,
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
