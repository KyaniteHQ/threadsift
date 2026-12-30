import { and, eq, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import type { Link } from "../../../core/contract/links.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import { itemAliases, items } from "../../../core/schema/schema.ts";
import { waitingLinksRemoved } from "../../../core/waiting-links/waiting-rows.ts";
import { revisionRaisedAt } from "../../item/core/revision-raised.ts";

const holder = alias(items, "holder");
const rival = alias(itemAliases, "rival");

export function holdsNoRival(db: Database, shortLink: string, { normalizedUrl }: Readonly<Link>) {
  const holds = db
    .select({ one: sql`1` })
    .from(holder)
    .where(and(eq(holder.id, rival.itemId), eq(holder.normalizedUrl, normalizedUrl)));

  return notExists(
    db
      .select({ one: sql`1` })
      .from(rival)
      .where(and(eq(rival.normalizedUrl, shortLink), notExists(holds))),
  );
}

export function aliasRaised(db: Database, shortLink: string, { normalizedUrl }: Readonly<Link>) {
  return revisionRaisedAt(
    db,
    normalizedUrl,
    holdsNoRow(db, itemAliases, eq(itemAliases.normalizedUrl, shortLink)),
  );
}

export function recordAlias(
  db: Database,
  shortLink: string,
  address: string,
  { normalizedUrl }: Readonly<Link>,
) {
  const recorded = db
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
    .onConflictDoNothing({ target: itemAliases.normalizedUrl });

  return [recorded, waitingLinksRemoved(db, [shortLink])] as const;
}
