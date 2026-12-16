import { and, asc, between, eq, gt, isNull, sql } from "drizzle-orm";

import { SearchIndexing } from "../../../core/contract/search-indexing.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { searchParts } from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { CHUNK_TRIGGER_BYTES } from "./search-chunks.ts";
import { foldedHighlight } from "./search-highlights.ts";
import { chunkedPendingPart } from "./search.ts";

const SLICE_BYTES = 500_000;
const PARTS_PER_READ = 1000;
const SLICES_PER_SWEEP = 49;

interface PendingPart {
  readonly id: number;
  readonly kind: SearchPartKind;
  readonly bytes: number;
}

export function pendingRead(db: Database) {
  return db
    .select({
      pending: sql<number>`exists (select 1 from ${searchParts} where ${isNull(searchParts.folded)})`,
    })
    .from(sql`(select 1)`);
}

export async function searchPending(db: Database): Promise<boolean> {
  const [row] = await pendingRead(db);

  return row?.pending === 1;
}

export async function requireIndexed(db: Database, terms: ReadonlyArray<string>): Promise<void> {
  if (terms.length > 0 && (await searchPending(db))) throw new SearchIndexing();
}

function sliceWithin(sizes: ReadonlyArray<PendingPart>): ReadonlyArray<PendingPart> {
  let bytes = 0;
  const slice: Array<PendingPart> = [];

  for (const part of sizes) {
    if (slice.length > 0 && bytes + part.bytes > SLICE_BYTES) break;

    slice.push(part);
    bytes += part.bytes;
  }

  return slice;
}

async function chunkedPart(db: Database, id: number): Promise<void> {
  const [part] = await db
    .select({
      id: searchParts.id,
      itemId: searchParts.itemId,
      kind: searchParts.kind,
      body: searchParts.body,
    })
    .from(searchParts)
    .where(and(isNull(searchParts.folded), eq(searchParts.id, id)));

  const [first, ...rest] = part === undefined ? [] : chunkedPendingPart(db, part);

  if (first !== undefined) await db.batch([first, ...rest]);
}

async function foldedSlice(db: Database, after: number): Promise<number> {
  const sizes = await db
    .select({
      id: searchParts.id,
      kind: searchParts.kind,
      bytes: sql<number>`length(cast(${searchParts.body} as blob))`,
    })
    .from(searchParts)
    .where(and(isNull(searchParts.folded), gt(searchParts.id, after)))
    .orderBy(asc(searchParts.id))
    .limit(PARTS_PER_READ);

  const slice = sliceWithin(sizes);
  const first = slice.at(0);
  const last = slice.at(-1);

  if (first === undefined || last === undefined) return after;

  if (first.bytes > CHUNK_TRIGGER_BYTES && first.kind !== "highlight") {
    await chunkedPart(db, first.id);

    return first.id;
  }

  const rows = await db
    .select({ id: searchParts.id, kind: searchParts.kind, body: searchParts.body })
    .from(searchParts)
    .where(and(isNull(searchParts.folded), between(searchParts.id, first.id, last.id)));

  const folded = JSON.stringify(
    rows.map(({ id, kind, body }) => ({
      id,
      f: kind === "highlight" ? foldedHighlight(body) : searchText(body),
    })),
  );

  await db
    .update(searchParts)
    .set({ folded: sql`json_extract(pair.value, '$.f')` })
    .from(sql`json_each(${folded}) as pair`)
    .where(
      and(isNull(searchParts.folded), sql`${searchParts.id} = json_extract(pair.value, '$.id')`),
    );

  return last.id;
}

export async function indexInBackground(db: Database): Promise<void> {
  let after = 0;

  for (let slice = 0; slice < SLICES_PER_SWEEP; slice += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each slice starts after the last part of the slice before it.
    const next = await foldedSlice(db, after);

    if (next === after) return;

    after = next;
  }
}
