import { and, eq, notExists, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Link } from "../../../core/contract/links.ts";
import { PAGE_LINK_BYTES } from "../../../core/contract/supplied-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow, unlessRefused } from "../../../core/kernel/guards.ts";
import { hasOpenJob } from "../../../core/kernel/job-rows.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { heldBatch } from "../../../core/kernel/restore-hold.ts";
import { itemAliases, items } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { foundItem, insertResults, itemInsert, knownItem } from "../../item/core/item-rows.ts";
import type { Existing, Paste, Saved } from "../../item/core/item-rows.ts";
import { itemRead, itemWhere } from "../../item/core/item-selection.ts";
import { settle } from "../../item/core/settle.ts";
import type { Concluded } from "../../media/core/details.ts";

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

const REFRESHED_ITEM = 2;

async function insertedFailure(
  db: Database,
  noAlias: Readonly<SQLWrapper>,
  { address, link, fetched, now, addedByToken }: Readonly<Failure>,
): Promise<Saved | null> {
  const { normalizedUrl } = link;
  const missing = holdsNoItem(db, normalizedUrl);
  const itemKey = eq(items.normalizedUrl, normalizedUrl);

  const insert = itemInsert(db, {
    link,
    originalUrl: address,
    savedAt: now,
    addedByToken,
    fetched: settle(fetched, null, now),
  });

  const inserted = await heldBatch(
    db,
    [...insert, itemRead(db, itemKey), ...STALE.itemChanged(db, itemKey)] as const,
    sql`${noAlias} and ${missing}`,
  );

  if (inserted === null) return null;

  const {
    rest: [[item]],
  } = insertResults(inserted);

  return { kind: "saved", item: foundItem(item, normalizedUrl), created: true };
}

async function refreshedFailure(
  db: Database,
  noAlias: Readonly<SQLWrapper>,
  { link: { normalizedUrl }, fetched, now }: Readonly<Failure>,
): Promise<Saved | null> {
  const known = await itemWhere(db, eq(items.normalizedUrl, normalizedUrl));

  if (known === undefined) return null;

  const refreshed = await heldBatch(
    db,
    [
      db
        .update(items)
        .set({ pendingDigest: null })
        .where(and(eq(items.id, known.id), notExists(hasOpenJob("digest")))),
      db
        .update(items)
        .set(settle(fetched, known.title, now))
        .where(and(eq(items.id, known.id), notExists(hasOpenJob()))),
      itemRead(db, eq(items.id, known.id)),
    ] as const,
    noAlias,
  );

  const [item] = refreshed?.[REFRESHED_ITEM] ?? [];

  return item === undefined ? null : { kind: "saved", item, created: false };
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

export function holdsShortAddress(db: Database, normalizedUrl: string) {
  return holdsNoRow(
    db,
    items,
    sql`${items.normalizedUrl} = ${normalizedUrl} and length(cast(${items.originalUrl} as blob)) > ${PAGE_LINK_BYTES}`,
  );
}
