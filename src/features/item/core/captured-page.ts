import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { utf8Length } from "../../../core/contract/encoding.ts";
import { HttpUrlSchema } from "../../../core/contract/item-wire.ts";
import { isRefusedLink, parseLink } from "../../../core/contract/links.ts";
import {
  PAGE_BYTES,
  PAGE_LINK_BYTES,
  SuppliedPageSchema,
  pageRefusal,
} from "../../../core/contract/supplied-page.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { items, pendingPages } from "../../../core/schema/schema.ts";

export function isStoredPage(stored: string): boolean {
  return utf8Length(stored) <= PAGE_BYTES && parsedJson(SuppliedPageSchema, stored) !== null;
}

export function takesPage(address: string): boolean {
  return (
    utf8Length(address) <= PAGE_LINK_BYTES &&
    HttpUrlSchema.safeParse(address).success &&
    !isRefusedLink(address) &&
    (pageRefusal(address) === null || parseLink(address).source === "reddit")
  );
}

export function capturesItem(address: string, key: string, original: string): boolean {
  if (
    !takesPage(address) ||
    !HttpUrlSchema.safeParse(key).success ||
    utf8Length(key) > PAGE_LINK_BYTES ||
    utf8Length(original) > PAGE_LINK_BYTES
  ) {
    return false;
  }

  const identity = parseLink(address).normalizedUrl;

  return identity === key || identity === parseLink(key).normalizedUrl;
}

function capturedColumn(
  itemId: Readonly<SQLWrapper>,
  column: typeof pendingPages.page | typeof pendingPages.address,
): SQL {
  return sql`(select ${column} from ${pendingPages} where ${pendingPages.itemId} = ${itemId})`;
}

export function capturedPageOf(itemId: Readonly<SQLWrapper>): SQL {
  return capturedColumn(itemId, pendingPages.page);
}

export function capturedAddressOf(itemId: Readonly<SQLWrapper>): SQL {
  return capturedColumn(itemId, pendingPages.address);
}

export function holdsCapturedPage(itemId: Readonly<SQLWrapper>): SQL {
  return sql`exists (select 1 from ${pendingPages} where ${pendingPages.itemId} = ${itemId})`;
}

export interface CapturedPage {
  readonly address: string;
  readonly page: SuppliedPage;
}

export async function capturedPage(db: Database, itemId: number): Promise<CapturedPage | null> {
  const [held] = await db
    .select({ address: pendingPages.address, page: pendingPages.page })
    .from(pendingPages)
    .where(eq(pendingPages.itemId, itemId));

  return held === undefined || pageRefusal(held.address) !== null
    ? null
    : { address: held.address, page: SuppliedPageSchema.parse(JSON.parse(held.page)) };
}

export function pageCaptured(
  db: Database,
  {
    normalizedUrl,
    address,
    page,
  }: Readonly<{ normalizedUrl: string; address: string; page: string }>,
) {
  return db.insert(pendingPages).select(
    db
      .select({
        itemId: items.id,
        address: sql<string>`${address}`.as("address"),
        page: sql<string>`${page}`.as("page"),
      })
      .from(items)
      .where(eq(items.normalizedUrl, normalizedUrl)),
  );
}

export function pageDiscarded(db: Database, itemId: Readonly<SQLWrapper>) {
  return db.delete(pendingPages).where(eq(pendingPages.itemId, sql`${itemId}`));
}

export function pagesRestored(
  db: Database,
  {
    from,
    id,
    key,
    address,
    page,
  }: Readonly<{ from: SQL; id: SQL; key: SQL; address: SQL; page: SQL }>,
) {
  return db
    .insert(pendingPages)
    .select(
      db
        .select({
          itemId: sql<number>`${id}`.as("item_id"),
          address: sql<string>`${address}`.as("address"),
          page: sql<string>`${page}`.as("page"),
        })
        .from(from)
        .where(
          sql`exists (select 1 from ${items} where ${items.id} = ${id} and ${items.normalizedUrl} = ${key})`,
        ),
    )
    .onConflictDoNothing();
}
