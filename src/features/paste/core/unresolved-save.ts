import { count, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Link } from "../../../core/contract/links.ts";
import { PAGE_LINK_BYTES } from "../../../core/contract/supplied-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow, unlessRefused } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { commit } from "../../../core/library-hold/change.ts";
import { itemAliases, items } from "../../../core/schema/schema.ts";
import { itemFound } from "../../item/core/item-selection.ts";
import { failedItemAgain, failedNewItem } from "../../item/core/pasted-item.ts";
import type { Concluded } from "../../source/core/details.ts";
import { foundItem, knownItem } from "./item-queue.ts";
import type { Existing, Paste, Saved } from "./item-queue.ts";

type FailedFetch = Exclude<Concluded, { status: "ok" }>;

interface Unresolved {
  readonly paste: Readonly<Pick<Paste, "address" | "addedByToken">>;
  readonly link: Readonly<Link>;
  readonly fetched: Readonly<FailedFetch>;
  readonly existing: Existing;
}

interface Failure {
  readonly address: string;
  readonly link: Readonly<Link>;
  readonly fetched: Readonly<FailedFetch>;
  readonly now: number;
  readonly addedByToken: Paste["addedByToken"];
}

async function insertedFailure(
  db: Database,
  noAlias: Readonly<SQLWrapper>,
  failure: Readonly<Failure>,
): Promise<Saved | null> {
  const { normalizedUrl } = failure.link;
  const inserted = await commit(
    db,
    { item: failedNewItem(db, failure) },
    sql`${noAlias} and ${holdsNoItem(db, normalizedUrl)}`,
  );

  if (inserted === null) return null;

  return { kind: "saved", item: foundItem(inserted.item, normalizedUrl), created: true };
}

async function refreshedFailure(
  db: Database,
  noAlias: Readonly<SQLWrapper>,
  { link: { normalizedUrl }, fetched, now }: Readonly<Failure>,
): Promise<Saved | null> {
  const known = await itemFound(db, { normalizedUrl });

  if (known === undefined) return null;

  const refreshed = await commit(
    db,
    { item: failedItemAgain(db, known.id, fetched, now) },
    noAlias,
  );

  return refreshed?.item === undefined
    ? null
    : { kind: "saved", item: refreshed.item, created: false };
}

export function saveUnresolved(
  ports: Ports,
  { paste: { address, addedByToken }, link, fetched, existing }: Readonly<Unresolved>,
): Promise<Saved | null> {
  const { db } = ports;
  const noAlias = holdsNoRow(db, itemAliases, eq(itemAliases.normalizedUrl, link.normalizedUrl));
  const failure = { address, link, fetched, now: Date.now(), addedByToken };

  return unlessRefused(
    async () =>
      (await insertedFailure(db, noAlias, failure)) ??
      (existing === "keep"
        ? knownItem(db, link.normalizedUrl)
        : refreshedFailure(db, noAlias, failure)),
  );
}

export function holdsNoItem(db: Database, normalizedUrl: string) {
  return holdsNoRow(db, items, eq(items.normalizedUrl, normalizedUrl));
}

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
    sql`${items.normalizedUrl} = ${normalizedUrl} and length(cast(${items.originalUrl} as blob)) > ${PAGE_LINK_BYTES}`,
  );
}
