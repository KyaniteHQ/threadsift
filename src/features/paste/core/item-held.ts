import { count, eq, sql } from "drizzle-orm";

import { PAGE_LINK_BYTES } from "../../../core/contract/supplied-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { items } from "../../../core/schema/schema.ts";

export function holdsNoItems(db: Database, normalizedUrls: ReadonlyArray<string>) {
  return holdsNoRow(db, items, among(items.normalizedUrl, normalizedUrls));
}

export function holdsEveryItem(db: Database, normalizedUrls: ReadonlyArray<string>) {
  const held = db
    .select({ held: count() })
    .from(items)
    .where(among(items.normalizedUrl, normalizedUrls));

  return sql`${held} = ${new Set(normalizedUrls).size}`;
}

export function holdsShortAddress(db: Database, normalizedUrl: string) {
  return holdsNoRow(
    db,
    items,
    sql`${eq(items.normalizedUrl, normalizedUrl)} and length(cast(${items.originalUrl} as blob)) > ${PAGE_LINK_BYTES}`,
  );
}
