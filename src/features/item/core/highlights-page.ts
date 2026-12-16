import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { unionAll } from "drizzle-orm/sqlite-core";

import { formatCursor } from "../../../core/contract/highlights-page-contract.ts";
import type {
  Entry,
  EntryKind,
  PageCursor,
} from "../../../core/contract/highlights-page-contract.ts";
import type { Source } from "../../../core/contract/item-contract.ts";
import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { digests, highlights, items, notes, searchParts } from "../../../core/kernel/schema.ts";
import { amongJson } from "../../../core/kernel/sql-expressions.ts";
import { facetCounts, facetQueries, itemConditions } from "./item-filters.ts";
import type { ItemFilters, ItemScope } from "./item-filters.ts";
import { partMatching, pendingRead, unlessPending } from "./search.ts";

export interface HighlightsRead {
  readonly entries: ReadonlyArray<Entry>;
  readonly next: string | null;
  readonly counts:
    | ({ readonly total: number; readonly highlights: number; readonly notes: number } & ReturnType<
        typeof facetCounts
      >)
    | null;
}

interface EntryMatches {
  readonly highlight: SQL | undefined;
  readonly note: SQL | undefined;
}

async function entryMatches(db: Database, terms: ReadonlyArray<string>): Promise<EntryMatches> {
  if (terms.length === 0) return { highlight: undefined, note: undefined };

  const [matches] = unlessPending(
    await db.batch([
      pendingRead(db),
      db
        .select({
          highlights: sql<string>`json_group_array(${searchParts.highlightId}) filter (where ${searchParts.highlightId} is not null)`,
          notes: sql<string>`json_group_array(${searchParts.itemId}) filter (where ${searchParts.kind} = 'note')`,
        })
        .from(searchParts)
        .where(partMatching(terms)),
    ]),
  );

  return {
    highlight: amongJson(highlights.id, matches?.highlights ?? "[]"),
    note: amongJson(notes.itemId, matches?.notes ?? "[]"),
  };
}

function entryUnit(matches: Readonly<EntryMatches>): SQL<number> {
  const ofHighlights = and(eq(highlights.itemId, items.id), matches.highlight);
  const ofNotes = and(eq(notes.itemId, items.id), isNotNull(notes.body), matches.note);

  return sql<number>`coalesce(sum((select count(*) from ${highlights} where ${ofHighlights}) + (select count(*) from ${notes} where ${ofNotes})), 0)`;
}

function entryTotals(db: Database) {
  return [
    db.select({ count: count() }).from(highlights),
    db.select({ count: count() }).from(notes).where(isNotNull(notes.body)),
  ] as const;
}

const ITEM_COLUMNS = {
  itemId: sql<number>`${items.id}`.as("item_id"),
  source: sql<Source>`${items.source}`.as("source"),
  title: itemTitle().as("title"),
  savedAt: sql<number>`${items.savedAt}`.as("saved_at"),
};

function highlightArm(db: Database, filters: Readonly<ItemScope & EntryMatches>) {
  return db
    .select({
      kind: sql<EntryKind>`'highlight'`.as("kind"),
      id: sql<number>`${highlights.id}`.as("id"),
      text: sql<string>`${highlights.exact}`.as("text"),
      found: sql<number>`(${highlights.status} = 'attached')`.as("found"),
      date: sql<number>`${highlights.createdAt}`.as("date"),
      ...ITEM_COLUMNS,
    })
    .from(highlights)
    .innerJoin(items, eq(items.id, highlights.itemId))
    .leftJoin(digests, eq(digests.itemId, items.id))
    .where(and(itemConditions(filters), filters.highlight));
}

function noteArm(db: Database, filters: Readonly<ItemScope & EntryMatches>) {
  return db
    .select({
      kind: sql<EntryKind>`'note'`.as("kind"),
      id: sql<number>`${notes.itemId}`.as("id"),
      text: sql<string>`${notes.body}`.as("text"),
      found: sql<number>`1`.as("found"),
      date: sql<number>`${notes.updatedAt}`.as("date"),
      ...ITEM_COLUMNS,
    })
    .from(notes)
    .innerJoin(items, eq(items.id, notes.itemId))
    .leftJoin(digests, eq(digests.itemId, items.id))
    .where(and(isNotNull(notes.body), itemConditions(filters), filters.note));
}

function pageQuery(
  db: Database,
  filters: Readonly<ItemScope & EntryMatches>,
  cursor: PageCursor | null,
) {
  const entries = unionAll(highlightArm(db, filters), noteArm(db, filters)).as("entries");

  const before =
    cursor === null
      ? undefined
      : sql`(${entries.date}, ${entries.kind}, ${entries.id}) < (${cursor.date}, ${cursor.kind}, ${cursor.id})`;

  return db
    .select()
    .from(entries)
    .where(before)
    .orderBy(desc(entries.date), desc(entries.kind), desc(entries.id))
    .limit(PAGE_SIZE + 1);
}

type Row = Awaited<ReturnType<typeof pageQuery>>[number];

function entryOf(row: Readonly<Row>): Entry {
  const item = { id: row.itemId, source: row.source, title: row.title, savedAt: row.savedAt };
  const shared = { id: row.id, text: row.text, date: row.date, item };

  return row.kind === "highlight"
    ? { kind: "highlight", ...shared, found: row.found === 1 }
    : { kind: "note", ...shared };
}

function pageOf(rows: ReadonlyArray<Row>) {
  const { items: entries, next } = pageTail(
    rows.map((row) => entryOf(row)),
    PAGE_SIZE,
    formatCursor,
  );

  return { entries, next };
}

export async function highlightsPage(
  db: Database,
  filters: Readonly<ItemFilters>,
  cursor: PageCursor | null,
): Promise<HighlightsRead> {
  const scope = { ...filters, match: undefined, ...(await entryMatches(db, filters.terms)) };
  if (cursor !== null) {
    return { ...pageOf(await pageQuery(db, scope, cursor)), counts: null };
  }

  const [rows, [highlightTotal], [noteTotal], ...counted] = await db.batch([
    pageQuery(db, scope, null),
    ...entryTotals(db),
    ...facetQueries(db, scope, () => entryUnit(scope)),
  ]);

  const highlightCount = highlightTotal?.count ?? 0;
  const noteCount = noteTotal?.count ?? 0;

  return {
    ...pageOf(rows),
    counts: {
      total: highlightCount + noteCount,
      highlights: highlightCount,
      notes: noteCount,
      ...facetCounts(counted),
    },
  };
}
