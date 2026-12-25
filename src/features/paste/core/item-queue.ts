import { eq } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Digest } from "../../../core/contract/digest-schema.ts";
import type { Link } from "../../../core/contract/links.ts";
import { resultsOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { enqueueRows } from "../../../core/kernel/job-rows.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { heldBatch } from "../../../core/kernel/restore-hold.ts";
import { items } from "../../../core/kernel/schema.ts";
import { itemWhere } from "../../item/core/item-selection.ts";
import type { ListedItemRow } from "../../item/core/item-selection.ts";
import { queuedItem } from "../../item/core/pasted-item.ts";

type Statements = ReadonlyArray<BatchItem<"sqlite">>;

export type Existing = "refresh" | "keep";

export interface Saved {
  readonly kind: "saved";
  readonly item: ListedItemRow;
  readonly created: boolean;
}

export interface Paste {
  readonly originalUrl: string;
  readonly address: string;
  readonly digest: Digest | undefined;
  readonly addedByToken: number | null;
}

export function foundItem(item: ListedItemRow | undefined, normalizedUrl: string): ListedItemRow {
  if (item === undefined) {
    throw new Error(`Item ${normalizedUrl} was neither inserted nor found`);
  }

  return item;
}

export async function guardedItemWrite(
  db: Database,
  condition: Readonly<SQLWrapper> | undefined,
  { guarded, inserted }: ReturnType<typeof queuedItem>["insert"],
  rest: Statements,
) {
  const writes = [...guarded, ...rest];
  const written = await heldBatch(db, writes, condition);

  return written === null ? null : resultsOf(writes, written)(inserted);
}

export async function itemAt(db: Database, normalizedUrl: string): Promise<ListedItemRow> {
  return foundItem(await itemWhere(db, eq(items.normalizedUrl, normalizedUrl)), normalizedUrl);
}

export async function knownItem(db: Database, normalizedUrl: string): Promise<Saved | null> {
  const item = await itemWhere(db, eq(items.normalizedUrl, normalizedUrl));

  return item === undefined ? null : { kind: "saved", item, created: false };
}

export interface Around {
  readonly guard: Readonly<SQLWrapper>;
  readonly before?: Statements;
  readonly after: Statements;
}

export async function writeQueued(
  ports: Ports,
  paste: Readonly<Paste>,
  link: Readonly<Link>,
  { guard, before = [], after = [] }: Readonly<Partial<Around>> = {},
): Promise<Saved | null> {
  const { db } = ports;
  const { insert, opening, read, rest } = queuedItem(db, paste, link);
  const writes = [...before, ...insert.guarded, ...rest, ...after];
  const written = await heldBatch(db, writes, guard);

  if (written === null) return null;

  const resultOf = resultsOf(writes, written);
  const [item] = resultOf(read);

  await enqueueRows(ports, resultOf(opening));

  return {
    kind: "saved",
    item: foundItem(item, link.normalizedUrl),
    created: resultOf(insert.inserted).length > 0,
  };
}
